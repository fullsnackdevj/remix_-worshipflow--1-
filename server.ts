import * as dotenv from "dotenv";
dotenv.config();

import express from "express";
import compression from "compression";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import admin from "firebase-admin";
import { GoogleGenAI } from "@google/genai";
import multer from "multer";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

// Skip compression for SSE (text/event-stream) — gzip buffers events indefinitely
// and they NEVER arrive at the client. OBS browser source becomes permanently blank.
app.use(compression({
  filter: (req, res) => {
    if (res.getHeader("Content-Type")?.toString().includes("text/event-stream")) return false;
    return compression.filter(req, res);
  },
}));
app.use(express.json({ limit: "50mb" }));


// Text formatting helpers
const toTitleCase = (str: string) =>
  str.trim().replace(/\b\w/g, (char) => char.toUpperCase());

/** Validate/normalise the tablature array sent by the client (Songs → Tabs). */
function sanitizeSongTabs(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 10).map((t: any, i: number) => ({
    id: String(t?.id ?? "").slice(0, 40) || `tab_${i}`,
    label: String(t?.label ?? "").trim().slice(0, 40),
    instrument: ["guitar", "bass", "piano"].includes(t?.instrument) ? t.instrument : "guitar",
    tuning: Array.isArray(t?.tuning) ? t.tuning.slice(0, 12).map((x: any) => String(x).slice(0, 8)) : [],
    capo: Math.max(0, Math.min(12, Math.round(Number(t?.capo) || 0))),
    content: String(t?.content ?? "").slice(0, 20000),
  })).filter((t) => t.content.trim() && t.tuning.length >= 1);
}

/**
 * Normalize lyrics for comparison:
 *  - lowercase
 *  - strip section labels (Verse, Chorus, Bridge, etc.)
 *  - remove all non-alphanumeric characters
 */
function normalizeLyrics(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(verse|chorus|bridge|pre[-\s]?chorus|outro|intro|tag|refrain|hook|interlude)\b/gi, "")
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Returns true if two lyrics bodies are duplicates.
 * Strategy:
 *  1. Exact match after normalization.
 *  2. Jaccard similarity of significant words (>3 chars) ≥ 85%.
 */
function lyricsAreDuplicate(a: string, b: string): boolean {
  const na = normalizeLyrics(a);
  const nb = normalizeLyrics(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

  // Word-bag Jaccard similarity
  const wordsOf = (s: string) =>
    new Set(s.toLowerCase().split(/\s+/).filter(w => w.length > 3));
  const wa = wordsOf(a);
  const wb = wordsOf(b);
  const intersection = [...wa].filter(w => wb.has(w)).length;
  const union = new Set([...wa, ...wb]).size;
  return union > 0 && intersection / union >= 0.85;
}

// Firebase Initialization
let db: FirebaseFirestore.Firestore | null = null;

function getDb() {
  if (!db) {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

    if (!projectId || !clientEmail || !privateKey) {
      console.warn("Firebase environment variables are missing. CRUD operations will fail.");
      return null;
    }

    if (admin.apps.length === 0) {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId,
          clientEmail,
          privateKey,
        }),
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET, // server-side: no VITE_ prefix
      });
    }
    db = admin.firestore();
    // preferRest: true forces HTTPS/REST instead of gRPC.
    // gRPC uses persistent TCP which is often blocked by mobile carriers / NAT.
    // REST uses standard port 443 (HTTPS) which always works on any network.
    db.settings({ ignoreUndefinedProperties: true, preferRest: true });
  }
  return db;
}

// Global timeout middleware — 90s for AI OCR routes, 30s for standard API routes
app.use('/api', (req, res, next) => {
  const timeoutMs = req.path.startsWith('/ocr') ? 90000 : 30000;
  const timeout = setTimeout(() => {
    if (!res.headersSent) {
      console.error(`[TIMEOUT] ${req.method} ${req.path} timed out after ${timeoutMs / 1000}s`);
      res.status(503).json({ error: 'Service temporarily unavailable. Please try again.' });
    }
  }, timeoutMs);
  res.on('finish', () => clearTimeout(timeout));
  res.on('close', () => clearTimeout(timeout));
  next();
});

// ── Global crash guard ────────────────────────────────────────────────────────
// Prevents the server from crashing when a Firestore query completes AFTER the
// timeout middleware already sent a 503 response (ERR_HTTP_HEADERS_SENT).
// This is a known race condition when Firebase is slow (e.g. on a mobile hotspot).
process.on('uncaughtException', (err: any) => {
  if (err?.code === 'ERR_HTTP_HEADERS_SENT') {
    // Harmless — the timeout already responded, ignore the late Firestore reply
    console.warn('[WARN] Late Firestore response after timeout (harmless, suppressed)', err?.message);
    return;
  }
  // Any other uncaught exception IS serious — log it and exit
  console.error('[FATAL] Uncaught exception:', err);
  process.exit(1);
});
process.on('unhandledRejection', (reason: any) => {
  if (reason?.code === 'ERR_HTTP_HEADERS_SENT') {
    console.warn('[WARN] Late Firestore rejection after timeout (harmless, suppressed)', reason?.message);
    return;
  }
  console.error('[WARN] Unhandled rejection:', reason);
  // Do NOT exit — unhandled rejections are common with optional Firestore calls
});

// ── Notification helpers ────────────────────────────────────────────────────

// Send FCM push to relevant devices
async function sendPushNotification(firestore: admin.firestore.Firestore, payload: {
  title: string;
  body: string;
  actorUserId?: string;
  recipientUserId?: string;       // for "direct" audience — send only to this user
  targetAudience: "all" | "non_member" | "admin_only" | "direct";
  type?: string;
  resourceId?: string;
  resourceDate?: string;
}) {
  try {
    const tokensSnap = await firestore.collection("fcm_tokens").get();
    if (tokensSnap.empty) return;

    const tokens: string[] = [];
    tokensSnap.docs.forEach(doc => {
      const data = doc.data();
      const token: string = data.token;
      const role: string = data.role || "member";
      const tokenUserId: string = data.userId || "";
      if (!token) return;
      // Direct: only the specific recipient gets this push
      if (payload.targetAudience === "direct") {
        if (tokenUserId === payload.recipientUserId) tokens.push(token);
        return;
      }
      if (payload.actorUserId && tokenUserId === payload.actorUserId) return;
      if (payload.targetAudience === "admin_only" && role !== "admin") return;
      if (payload.targetAudience === "non_member" && role === "member") return;
      tokens.push(token);
    });

    if (tokens.length === 0) return;

    // Build deep-link URL for notification tap
    let deepLink = "/";
    if (payload.type === "new_song" && payload.resourceId) {
      deepLink = `/?notif=new_song&id=${payload.resourceId}`;
    } else if ((payload.type === "new_event" || payload.type === "updated_event") && payload.resourceId) {
      deepLink = `/?notif=${payload.type}&id=${payload.resourceId}${payload.resourceDate ? `&date=${payload.resourceDate}` : ""}`;
    } else if (payload.type === "access_request") {
      deepLink = "/?notif=access_request";
    }

    for (let i = 0; i < tokens.length; i += 500) {
      const batch = tokens.slice(i, i + 500);
      const response = await admin.messaging().sendEachForMulticast({
        tokens: batch,
        // Data payload — passed to service worker for deep linking
        data: {
          type: payload.type || "",
          resourceId: payload.resourceId || "",
          resourceDate: payload.resourceDate || "",
          deepLink,
        },
        notification: { title: payload.title, body: payload.body },
        webpush: {
          notification: {
            title: payload.title,
            body: payload.body,
            icon: "/icon-192x192.png",
            badge: "/favicon-32.png",
            vibrate: [200, 100, 200],
          },
          fcmOptions: { link: deepLink },
        },
      });
      response.responses.forEach((r, idx) => {
        if (!r.success && (r.error?.code === "messaging/invalid-registration-token" || r.error?.code === "messaging/registration-token-not-registered")) {
          firestore.collection("fcm_tokens").where("token", "==", batch[idx]).get()
            .then(snap => snap.docs.forEach(d => d.ref.delete()))
            .catch(() => { });
        }
      });
    }
  } catch (e) {
    console.error("Failed to send push notification:", e);
  }
}

// ── Planner notification anti-spam ─────────────────────────────────────────
// Layer 3: Actor rate limit — max 10 notification triggers per actor per 60s
const actorRateMap = new Map<string, { count: number; since: number }>();
function checkActorRateLimit(actorId: string): boolean {
  const now = Date.now();
  const entry = actorRateMap.get(actorId);
  if (!entry || now - entry.since > 60_000) {
    actorRateMap.set(actorId, { count: 1, since: now }); return true;
  }
  if (entry.count >= 10) return false;
  entry.count++; return true;
}

// Layer 2: Cooldown windows (ms) per notification type
const NOTIF_COOLDOWNS_MS: Record<string, number> = {
  planner_comment:  5  * 60 * 1000,   // 5 min — rapid comments on same card
  planner_assigned: 10 * 60 * 1000,   // 10 min — reassignment spam
  planner_mention:  2  * 60 * 1000,   // 2 min — urgent but still protected
  planner_moved:    10 * 60 * 1000,   // 10 min — card bouncing between lists
  planner_due:      24 * 60 * 60 * 1000, // 24h — once per day max
};
async function isPlannerCoolingDown(
  firestore: admin.firestore.Firestore,
  recipientId: string, cardId: string, type: string
): Promise<boolean> {
  const cooldownMs = NOTIF_COOLDOWNS_MS[type] ?? 5 * 60 * 1000;
  const since = admin.firestore.Timestamp.fromDate(new Date(Date.now() - cooldownMs));
  try {
    const snap = await firestore.collection("notifications")
      .where("recipientId", "==", recipientId)
      .where("resourceId", "==", cardId)
      .where("type", "==", type)
      .where("createdAt", ">=", since)
      .limit(1).get();
    return !snap.empty;
  } catch { return false; }
}
function plannerTypeVerb(type: string): string {
  switch (type) {
    case "planner_comment":  return "commented on";
    case "planner_assigned": return "assigned you to";
    case "planner_mention":  return "mentioned you in";
    case "planner_moved":    return "moved";
    default: return "updated";
  }
}

async function writeNotification(firestore: admin.firestore.Firestore, payload: {
  type: "new_event" | "updated_event" | "new_song" | "access_request" | "team_note" | "note_resolved" | "note_done" | "note_acknowledged" | "leave_requested" | "leave_status_updated" | "leave_reminder";
  message: string;
  subMessage: string;
  actorName: string;
  actorPhoto: string;
  actorUserId?: string;
  targetAudience?: "all" | "non_member" | "admin_only" | "direct";
  recipientId?: string;
  targetUserId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceDate?: string;
}) {
  try {
    // Write in-app notification to Firestore
    await firestore.collection("notifications").add({
      ...payload,
      readBy: [],
      deletedBy: [],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    // Fire push notification to devices (fire-and-forget)
    sendPushNotification(firestore, {
      title: payload.message,
      body: payload.subMessage,
      actorUserId: payload.actorUserId,
      targetAudience: payload.targetAudience || "all",
      recipientUserId: payload.targetUserId || payload.recipientId,
      type: payload.type,
      resourceId: payload.resourceId,
      resourceDate: payload.resourceDate,
    });
  } catch (e) {
    console.error("Failed to write notification:", e);
  }
}

// ── Live Stage SSE — real-time lyrics push to OBS Browser Source ─────────────
// No auth required — these endpoints are local-only (localhost:3000).
// The controller POSTs to /api/live-push; OBS subscribes to /api/live-sse.

let liveState: Record<string, unknown> = { visible: false, lines: [], songTitle: "", animStyle: "word-fade", updatedAt: 0 };
const sseClients = new Set<import("express").Response>();
// Fade screen image disk cache — declared here so injectLocalUrls() can reference them at startup
const FADE_IMAGE_DIR = path.join(__dirname, "live-bg-videos");
let fadeBgFilePath: string | null = null;
let fadeBgMime: string = "image/jpeg";
let fadeBgFirebaseUrl: string | null = null; // Firebase URL of the cached _fade_screen file

// ── liveState disk persistence ────────────────────────────────────────────────
// Saves liveState to a JSON file after every push so OBS backgrounds survive
// server restarts WITHOUT internet (Firestore unreachable at campsite).
// Priority on startup: Firestore (fresh) > disk file (stale-ok) > default.
// Stored in .wf-cache/ (hidden dir) so Vite's HMR watcher never picks it up
// and triggers infinite page reloads.
const CACHE_DIR      = path.join(__dirname, ".wf-cache");
const LIVE_STATE_FILE = path.join(CACHE_DIR, "liveState.json");
// Ensure the cache dir exists
try { if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true }); } catch { /* noop */ }

function saveLiveStateToDisk() {
  try {
    // Re-create cache dir on every write — guards against first-run and dir deletion
    if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(LIVE_STATE_FILE, JSON.stringify(liveState), "utf-8");
    console.log(`[LiveStage] liveState saved to disk (${Object.keys(liveState).length} keys)`);
  } catch (e) {
    console.warn("[LiveStage] Failed to save liveState to disk:", e);
  }
}
function loadLiveStateFromDisk(): Record<string, unknown> | null {
  try {
    if (!fs.existsSync(LIVE_STATE_FILE)) return null;
    const raw = fs.readFileSync(LIVE_STATE_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    // Only load if saved within 7 days (one week — covers camp scenarios)
    const age = Date.now() - ((parsed.updatedAt as number) ?? 0);
    if (age > 7 * 24 * 60 * 60 * 1000) { console.log("[LiveStage] Disk state too old (>7d), ignoring"); return null; }
    return parsed;
  } catch { return null; }
}

// ── Hydrate liveState from Firestore on startup ───────────────────────────────
// Without this, offline OBS (/live-display-local) always starts with an empty
// liveState and shows a black screen until the operator pushes a slide.
// With this, the last saved scene (bgVideo, bgIdx, fadeScreenBg, etc.) is
// pre-loaded as soon as the dev server starts — no operator action needed.

// Helper: inject localUrl into bgVideo AND fadeScreenBg so OBS can serve
// media from local disk in offline mode without hitting Firebase Storage.
function injectLocalUrls(state: Record<string, unknown>): Record<string, unknown> {
  let result = { ...state };

  // ── bgVideo injection ────────────────────────────────────────────────────────
  const bv = result.bgVideo as Record<string, unknown> | null | undefined;
  if (bv && (bv.type === "firebase" || bv.type === "local")) {
    const firebaseUrl = (bv.url as string) ?? "";
    let injected = false;
    // Always re-derive localUrl from .meta.json — never trust the client-sent value.
    // Stale/wrong localUrls from previous sessions (e.g. worship localUrl on praise bgVideo)
    // would survive undetected if we short-circuited on alreadyOk.
    // Returns /api/live-bg-video/<preset>?v=<mtime> — the mtime query param busts OBS browser cache
    // when the underlying file is replaced with a new video upload.
    const versionedLocalUrl = (preset: string, filePath: string) => {
      try { return `/api/live-bg-video/${preset}?v=${fs.statSync(filePath).mtimeMs}`; } catch { return `/api/live-bg-video/${preset}`; }
    };
    // ── Tier 1: exact Firebase URL match (reliable — set at upload time) ──
    for (const preset of Object.keys(liveBgMeta)) {
      const meta = liveBgMeta[preset];
      if (!meta || !fs.existsSync(meta.filePath)) continue;
      if (meta.firebaseUrl && meta.firebaseUrl === firebaseUrl) {
        result = { ...result, bgVideo: { ...bv, localUrl: versionedLocalUrl(preset, meta.filePath) } };
        injected = true;
        break;
      }
    }
    // ── Tier 2: song-keyed presets — match by songId in URL (reliable) ──
    if (!injected) {
      for (const preset of Object.keys(liveBgMeta)) {
        if (!preset.startsWith('song_')) continue;
        const meta2 = liveBgMeta[preset];
        if (!meta2 || !fs.existsSync(meta2.filePath)) continue;
        const presetSongId = preset.slice(5); // strip "song_"
        if (firebaseUrl.includes(presetSongId)) {
          result = { ...result, bgVideo: { ...bv, localUrl: versionedLocalUrl(preset, meta2.filePath) } };
          injected = true;
          break;
        }
      }
    }
    // ── Tier 3: name substring match (legacy fallback — unreliable for praise/worship) ──
    if (!injected) {
      for (const preset of Object.keys(liveBgMeta)) {
        if (preset === 'praise' || preset === 'worship') continue; // skip — too generic, causes wrong matches
        const meta = liveBgMeta[preset];
        if (!meta || !fs.existsSync(meta.filePath)) continue;
        if (firebaseUrl.toLowerCase().includes(preset.toLowerCase())) {
          result = { ...result, bgVideo: { ...bv, localUrl: versionedLocalUrl(preset, meta.filePath) } };
          injected = true;
          break;
        }
      }
    }
    if (!injected) {
      // Fallback: if only one non-song preset file exists, use it
      const presets = Object.keys(liveBgMeta).filter(p => !p.startsWith('song_') && liveBgMeta[p] && fs.existsSync(liveBgMeta[p]!.filePath));
      if (presets.length === 1) {
        result = { ...result, bgVideo: { ...bv, localUrl: versionedLocalUrl(presets[0], liveBgMeta[presets[0]]!.filePath) } };
      }
      // If still no match, strip any stale client-sent localUrl so OBS falls back to Firebase URL
      if (!injected && bv.localUrl && !(bv.localUrl as string).startsWith("blob:")) {
        const localPath = (bv.localUrl as string).replace("/api/live-bg-video/", "");
        const meta = liveBgMeta[localPath];
        if (!meta || !fs.existsSync(meta.filePath)) {
          result = { ...result, bgVideo: { ...bv, localUrl: undefined } };
        }
      }
    }
  }

  // ── fadeScreenBg injection — image AND video fade screens cached locally ─────
  // Inject localUrl only when fadeBgFirebaseUrl matches the incoming URL so we never
  // serve a stale disk file from a prior session.
  const fb = result.fadeScreenBg as Record<string, unknown> | null | undefined;
  if (fb && (fb.type === "image-firebase" || fb.type === "video-firebase")) {
    const fbIncomingUrl = (fb.url as string) ?? "";
    const urlMatch = fadeBgFirebaseUrl && fadeBgFirebaseUrl === fbIncomingUrl;
    if (urlMatch && fadeBgFilePath && fs.existsSync(fadeBgFilePath)) {
      result = { ...result, fadeScreenBg: { ...fb, localUrl: "/api/live-fade-image" } };
    } else {
      // URL mismatch or no disk file — let OBS fall back to Firebase URL
      result = { ...result, fadeScreenBg: { ...fb, localUrl: undefined } };
    }
  }

  return result;
}

(async () => {
  try {
    const firestore = getDb();
    if (!firestore) return;
    const doc = await firestore.collection("live_state").doc("current").get();
    if (doc.exists) {
      const saved = doc.data() as Record<string, unknown>;
      const STALE_MS = 24 * 60 * 60 * 1000;
      const age = Date.now() - ((saved.updatedAt as number) ?? 0);
      if (age < STALE_MS) {
        // If .meta.json is empty (Reset BG was pressed), strip bgVideo from the restored state
        // so a server restart after reset doesn't bring the old background back to OBS.
        const metaUrls = loadLiveBgMetaUrls();
        const hasAssignedBg = Object.keys(metaUrls).length > 0;
        liveState = { ...saved, visible: false, lines: [], _fadeOnly: false,
          ...(hasAssignedBg ? {} : { bgVideo: null }) };
        // Inject echo advanced defaults for fields missing from old state files
        liveState = {
          echoSacredScale: 1.75, echoContentScale: 1.30, echoFuncScale: 0.62,
          echoAnimDuration: 400, echoBounce: 2.8, echoMarquee: true,
          ...liveState,
        };
        liveState = injectLocalUrls(liveState);
        console.log("[LiveStage] liveState hydrated from Firestore (background pre-loaded for offline OBS)");
        // ── Auto-download fade screen image if not yet on disk ────────────────
        // This one-time backfill ensures the image is ready for offline use
        // the next time the dev server starts without internet.
        const fb = saved.fadeScreenBg as Record<string, unknown> | null | undefined;
        if (fb && (fb.type === "image-firebase" || fb.type === "video-firebase") && fb.url && !fadeBgFilePath) {
          const fbUrl = fb.url as string;
          try {
            const { default: https } = await import("https");
            const { default: http  } = await import("http");
            const protocol = fbUrl.startsWith("https") ? https : http;
            await new Promise<void>((resolve, reject) => {
              protocol.get(fbUrl, (res2) => {
                if (res2.statusCode !== 200) { reject(new Error(`HTTP ${res2.statusCode}`)); return; }
                const mime2 = res2.headers["content-type"] ?? "image/jpeg";
                const ext2  = mime2.includes("png") ? "png" : mime2.includes("webp") ? "webp" : "jpg";
                const chunks: Buffer[] = [];
                res2.on("data", (c: Buffer) => chunks.push(c));
                res2.on("end", () => {
                  const buf = Buffer.concat(chunks);
                  if (fadeBgFilePath) { try { fs.unlinkSync(fadeBgFilePath); } catch {} }
                  const fp  = path.join(FADE_IMAGE_DIR, `_fade_screen.${ext2}`);
                  fs.writeFileSync(fp, buf);
                  fadeBgFilePath = fp;
                  fadeBgMime     = mime2;
                  fadeBgFirebaseUrl = fbUrl;
                  saveFadeBgMeta();
                  // Re-inject so the already-hydrated liveState also gets localUrl
                  liveState = injectLocalUrls(liveState);
                  console.log(`[FadeBG] Auto-downloaded from Firebase → ${fp} (${(buf.length/1024).toFixed(0)} KB)`);
                  resolve();
                });
                res2.on("error", reject);
              }).on("error", reject);
            });
          } catch (dlErr: unknown) {
            const m = dlErr instanceof Error ? dlErr.message : String(dlErr);
            console.warn(`[FadeBG] Auto-download skipped (offline?): ${m.slice(0, 80)}`);
          }
        }
      }
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message.split("\n")[0] : String(e);
    console.warn(`[LiveStage] Firestore hydration skipped (offline?): ${msg.slice(0, 80)}`);
    // ✅ OFFLINE FALLBACK: load from disk file saved by previous session
    const diskState = loadLiveStateFromDisk();
    if (diskState) {
      const metaUrls = loadLiveBgMetaUrls();
      const hasAssignedBg = Object.keys(metaUrls).length > 0;
      liveState = { ...diskState, visible: false, lines: [], _fadeOnly: false,
        ...(hasAssignedBg ? {} : { bgVideo: null }) };
      // Inject echo advanced defaults for fields missing from old disk files
      liveState = {
        echoSacredScale: 1.75, echoContentScale: 1.30, echoFuncScale: 0.62,
        echoAnimDuration: 400, echoBounce: 2.8, echoMarquee: true,
        ...liveState,
      };
      liveState = injectLocalUrls(liveState);
      console.log("[LiveStage] liveState restored from disk (offline mode — campsite ready ✅)");
    }
  }
})();


// Monotonic push counter — guarantees every push gets a unique updatedAt key even
// when multiple pushes arrive in the same millisecond (rapid song switching offline).
// OBS uses updatedAt as a dedup key: same value = skip. Without this, rapid
// consecutive pushes (clear → Song B) could all land on the same ms and OBS would
// show the wrong song because subsequent pushes were silently skipped.
let _pushSeq = 0;
function uniqueNow(): number {
  const t = Date.now();
  // _pushSeq resets each new millisecond; within same ms, add sub-ms offset
  const seq = ++_pushSeq;
  return t * 1000 + (seq % 1000); // microsecond-precision unique key
}

// POST /api/live-push — controller writes the active slide
// Writes to Firestore (triggers onSnapshot in LiveDisplayPage) AND broadcasts SSE
app.post("/api/live-push", async (req, res) => {
  // _bgOnly flag: only background-related fields are being updated (e.g. Media Library assign).
  // Merge into existing state so song/lyrics/visible are NOT wiped out.
  // Normal slide/clear pushes do NOT set _bgOnly and fully replace state (old behaviour).
  const { _bgOnly, ...body } = req.body as Record<string, unknown>;
  if (_bgOnly) {
    liveState = injectLocalUrls({ ...liveState, ...body, updatedAt: uniqueNow() });
  } else {
    liveState = injectLocalUrls({ ...body, updatedAt: uniqueNow() });
  }
  // 1. Broadcast to SSE clients (instant local push — walkie-talkie mode)
  // liveState already has localUrls injected — Firestore, disk, and SSE all share the same state
  const payload = `data: ${JSON.stringify(liveState)}\n\n`;
  sseClients.forEach(client => {
    try {
      client.write(payload);
      // Force-flush so the event reaches OBS immediately (compression middleware buffers otherwise)
      if (typeof (client as any).flush === "function") (client as any).flush();
    } catch { sseClients.delete(client); }
  });
  // 2. Persist to disk immediately — guarantees OBS backgrounds survive server restart offline
  saveLiveStateToDisk();
  // 3. Write to Firestore — triggers onSnapshot in LiveDisplayPage (online mode)
  try {
    const firestore = getDb();
    if (firestore) {
      // liveState already has localUrls injected — Firestore gets same state as SSE
      await firestore.collection("live_state").doc("current").set(liveState);
    }
  } catch (e: unknown) {
    // Expected offline — OBS falls back to /api/live-state polling. Suppress stack trace.
    const msg = e instanceof Error ? e.message.split('\n')[0] : String(e);
    console.warn(`[live-push] Firestore offline (OBS using local poll): ${msg.slice(0, 80)}`);
  }
  res.json({ ok: true, clients: sseClients.size });
});

// POST /api/reset-live-bg — clears bgVideo from liveState, Firestore, disk, and .meta.json
// Used by the "Reset BG" button in Live Stage so stale cached backgrounds are fully wiped.
// Client (LiveStageView) also clears preset bgVideos from localStorage on the same click.
app.post("/api/reset-live-bg", async (req, res) => {
  // Clear in-memory liveState
  liveState = { ...liveState, bgVideo: null, updatedAt: uniqueNow() };
  // Clear firebaseUrl from liveBgMeta so injectLocalUrls can't re-match old URLs
  for (const preset of Object.keys(liveBgMeta)) {
    if (liveBgMeta[preset]) liveBgMeta[preset]!.firebaseUrl = undefined;
  }
  // Overwrite .meta.json to {} so server restart also starts fresh
  try { fs.writeFileSync(LIVE_BG_META_FILE, JSON.stringify({}), "utf-8"); } catch { /* ignore */ }
  // Broadcast cleared state to SSE clients (live-display-local)
  const payload = `data: ${JSON.stringify(liveState)}\n\n`;
  sseClients.forEach(client => {
    try {
      client.write(payload);
      if (typeof (client as any).flush === "function") (client as any).flush();
    } catch { sseClients.delete(client); }
  });
  saveLiveStateToDisk();
  // Push cleared state to Firestore (live-display online mode)
  try {
    const firestore = getDb();
    if (firestore) await firestore.collection("live_state").doc("current").set(liveState);
  } catch { /* offline — ok */ }
  res.json({ ok: true });
});

// GET /api/camp-status — Camp Readiness check (used by the ⛺ modal in LiveStageView)
// Returns whether each required offline resource exists on disk.
app.get("/api/camp-status", (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-cache");
  const diskStateExists = fs.existsSync(LIVE_STATE_FILE);
  const praiseFile  = liveBgMeta["praise"]?.filePath;
  const worshipFile = liveBgMeta["worship"]?.filePath;

  // Per-song backgrounds — collect all song_<id> keys from liveBgMeta
  const songBgs: Record<string, boolean> = {};
  for (const [key, meta] of Object.entries(liveBgMeta)) {
    if (!key.startsWith("song_")) continue;
    const songId = key.slice(5);
    songBgs[songId] = meta ? fs.existsSync(meta.filePath) : false;
  }
  // Also accept ?songIds=id1,id2 to check specific songs not yet on disk
  const qIds = typeof req.query.songIds === "string" ? req.query.songIds.split(",").filter(Boolean) : [];
  for (const id of qIds) {
    if (!(id in songBgs)) songBgs[id] = false;
  }

  res.json({
    diskState:  diskStateExists,
    praise:     praiseFile  ? fs.existsSync(praiseFile)  : false,
    worship:    worshipFile ? fs.existsSync(worshipFile) : false,
    fadeImage:  fadeBgFilePath ? fs.existsSync(fadeBgFilePath) : false,
    songBgs,
  });
});


// GET /api/live-sse — OBS Browser Source subscribes here
app.get("/api/live-sse", (req, res) => {
  res.setHeader("Content-Type",  "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection",    "keep-alive");
  res.setHeader("X-Accel-Buffering", "no"); // disable nginx buffering if behind reverse proxy
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.flushHeaders(); // send headers immediately before any data

  // Send current state immediately so OBS has something on connect
  const initState = injectLocalUrls(liveState);
  const initPayload = `data: ${JSON.stringify(initState)}\n\n`;
  res.write(initPayload);
  // Force-flush: compression middleware (and nginx) may buffer otherwise
  if (typeof (res as any).flush === "function") (res as any).flush();

  // Keep-alive ping every 25 s (prevents OBS from closing the connection)
  const ping = setInterval(() => {
    try {
      res.write(": ping\n\n");
      if (typeof (res as any).flush === "function") (res as any).flush();
    } catch { clearInterval(ping); }
  }, 25000);

  sseClients.add(res);
  req.on("close", () => { sseClients.delete(res); clearInterval(ping); });
});

// GET /api/live-state — simple polling fallback (more reliable in OBS CEF)
app.get("/api/live-state", (_req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-cache, no-store");
  res.json(injectLocalUrls(liveState));
});

// ── Live background video — per-preset DISK storage ─────────────────────────────
// Videos are saved to ./live-bg-videos/<preset>.<ext> on disk so they persist
// across server restarts. No more "upload again after npm run dev" hassle.
const LIVE_BG_DIR = path.join(__dirname, "live-bg-videos");
if (!fs.existsSync(LIVE_BG_DIR)) fs.mkdirSync(LIVE_BG_DIR, { recursive: true });

// Metadata: maps preset name → { filePath, mime, firebaseUrl? }
// firebaseUrl is persisted in .meta.json so injectLocalUrls can do exact URL matching
// instead of unreliable substring matching (e.g. a video named "worship_bg.mp4"
// assigned to the PRAISE preset would otherwise map to the wrong preset).
const liveBgMeta: Record<string, { filePath: string; mime: string; firebaseUrl?: string }> = {};
const LIVE_BG_META_FILE = path.join(LIVE_BG_DIR, ".meta.json");

function loadLiveBgMetaUrls(): Record<string, string> {
  try {
    if (!fs.existsSync(LIVE_BG_META_FILE)) return {};
    return JSON.parse(fs.readFileSync(LIVE_BG_META_FILE, "utf-8")) as Record<string, string>;
  } catch { return {}; }
}
function saveLiveBgMetaUrls() {
  const urls: Record<string, string> = {};
  for (const [preset, meta] of Object.entries(liveBgMeta)) {
    if (meta.firebaseUrl) urls[preset] = meta.firebaseUrl;
  }
  try { fs.writeFileSync(LIVE_BG_META_FILE, JSON.stringify(urls), "utf-8"); } catch { /* ignore */ }
}

// Load any existing videos/images from disk on startup
(() => {
  try {
    const savedUrls = loadLiveBgMetaUrls();
    const files = fs.readdirSync(LIVE_BG_DIR);
    for (const file of files) {
      // Accept video AND image extensions for bg presets
      const m = file.match(/^([a-zA-Z0-9_-]+)\.(mp4|webm|mov|mkv|jpg|jpeg|png|webp|gif)$/i);
      if (!m) continue;
      if (file.startsWith('_fade_screen')) continue; // handled by fadeBgFilePath separately
      const preset = m[1];
      const ext = m[2].toLowerCase();
      const mime = ext === "webm" ? "video/webm"
        : ext === "mov" ? "video/quicktime"
        : ext === "png"  ? "image/png"
        : ext === "webp" ? "image/webp"
        : ext === "gif"  ? "image/gif"
        : ext === "jpg" || ext === "jpeg" ? "image/jpeg"
        : "video/mp4";
      liveBgMeta[preset] = { filePath: path.join(LIVE_BG_DIR, file), mime, firebaseUrl: savedUrls[preset] };
      console.log(`[LiveBG] Loaded from disk: ${preset} (${file})`);
    }
  } catch { /* ignore */ }
})();

// POST /api/live-bg-video/:preset — accepts videos AND images (for image-firebase bg presets)
app.post("/api/live-bg-video/:preset", multer({ storage: multer.memoryStorage(), limits: { fileSize: 500 * 1024 * 1024 } }).single("video"), (req, res) => {
  const preset = req.params.preset;
  if (!req.file) return res.status(400).json({ error: "No file" });
  const mime = req.file.mimetype || "video/mp4";
  // Derive extension — support both video and image MIME types
  let ext: string;
  if (mime.includes("webm")) ext = "webm";
  else if (mime.includes("quicktime") || mime.includes("mov")) ext = "mov";
  else if (mime.includes("png")) ext = "png";
  else if (mime.includes("webp")) ext = "webp";
  else if (mime.includes("gif")) ext = "gif";
  else if (mime.includes("jpeg") || mime.includes("jpg")) ext = "jpg";
  else if (mime.includes("video")) ext = "mp4";
  else ext = "jpg"; // fallback for unknown image types
  // Remove old file for this preset if it exists
  if (liveBgMeta[preset]) {
    try { fs.unlinkSync(liveBgMeta[preset].filePath); } catch { /* ignore */ }
  }
  const filePath = path.join(LIVE_BG_DIR, `${preset}.${ext}`);
  fs.writeFileSync(filePath, req.file.buffer);
  const uploadedFirebaseUrl = typeof req.body?.firebaseUrl === "string" ? req.body.firebaseUrl : undefined;
  liveBgMeta[preset] = { filePath, mime, ...(uploadedFirebaseUrl ? { firebaseUrl: uploadedFirebaseUrl } : {}) };
  saveLiveBgMetaUrls();
  console.log(`[LiveBG:${preset}] Saved to disk: ${req.file.originalname} (${(req.file.size / 1024 / 1024).toFixed(1)} MB) → ${filePath}`);
  res.json({ ok: true, url: `/api/live-bg-video/${preset}` });
});

// GET /api/live-bg-video/:preset
app.get("/api/live-bg-video/:preset", (req, res) => {
  const entry = liveBgMeta[req.params.preset];
  if (!entry || !fs.existsSync(entry.filePath)) {
    return res.status(404).json({ error: "No video for this preset. Upload via the Live Stage settings." });
  }
  const stat = fs.statSync(entry.filePath);
  const etag = `"${stat.mtimeMs}-${stat.size}"`;
  res.setHeader("Content-Type", entry.mime);
  res.setHeader("Content-Length", stat.size);
  // Cache with ETag revalidation — 1-day max-age but must revalidate when ?v= param changes
  res.setHeader("Cache-Control", "public, max-age=86400, must-revalidate");
  res.setHeader("ETag", etag);
  res.setHeader("Last-Modified", stat.mtime.toUTCString());
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.headers["if-none-match"] === etag) { return res.status(304).end(); }
  fs.createReadStream(entry.filePath).pipe(res);
});

// DELETE /api/live-bg-video/:preset
app.delete("/api/live-bg-video/:preset", (req, res) => {
  const entry = liveBgMeta[req.params.preset];
  if (entry) {
    try { fs.unlinkSync(entry.filePath); } catch { /* ignore */ }
    delete liveBgMeta[req.params.preset];
  }
  res.json({ ok: true });
});

// Legacy single-slot endpoints (kept for backward compat — do nothing)
app.post("/api/live-bg-video", (_req, res) => res.status(410).json({ error: "Use /api/live-bg-video/:preset" }));
app.get("/api/live-bg-video",  (_req, res) => res.status(410).json({ error: "Use /api/live-bg-video/:preset" }));
app.delete("/api/live-bg-video", (_req, res) => res.json({ ok: true }));

// ── Fade Screen image — local disk storage ────────────────────────────────────
// Saves the fade screen image to disk so OBS can load it offline.
// POST /api/live-fade-image — controller uploads the blob; server saves to disk
// GET  /api/live-fade-image — OBS/live-display-local reads it offline
// DELETE /api/live-fade-image — clears the cached image
// (FADE_IMAGE_DIR, fadeBgFilePath, fadeBgMime are declared above near liveState so injectLocalUrls can use them)
const FADE_BG_META_FILE = path.join(FADE_IMAGE_DIR, "_fade_screen.meta.json");

function saveFadeBgMeta() {
  try { fs.writeFileSync(FADE_BG_META_FILE, JSON.stringify({ url: fadeBgFirebaseUrl ?? "" }), "utf-8"); } catch { /* ignore */ }
}
function loadFadeBgMeta(): string | null {
  try { const d = JSON.parse(fs.readFileSync(FADE_BG_META_FILE, "utf-8")); return d.url || null; } catch { return null; }
}

// Load any existing fade bg (image or video) on startup
(() => {
  try {
    fadeBgFirebaseUrl = loadFadeBgMeta();
    const files = fs.readdirSync(FADE_IMAGE_DIR);
    for (const file of files) {
      const m = file.match(/^_fade_screen\.(jpg|jpeg|png|webp|gif|mp4|webm)$/i);
      if (!m) continue;
      fadeBgFilePath = path.join(FADE_IMAGE_DIR, file);
      const ext = m[1].toLowerCase();
      fadeBgMime = ext === "mp4" ? "video/mp4" : ext === "webm" ? "video/webm"
                 : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : "image/jpeg";
      // If meta was cleared or missing, recover Firebase URL from liveState.json
      if (!fadeBgFirebaseUrl) {
        try {
          const saved = JSON.parse(fs.readFileSync(LIVE_STATE_FILE, "utf-8"));
          const savedFb = saved?.fadeScreenBg as { type?: string; url?: string } | null;
          if (savedFb?.url && (savedFb.type === "image-firebase" || savedFb.type === "video-firebase")) {
            fadeBgFirebaseUrl = savedFb.url;
            saveFadeBgMeta();
            console.log(`[FadeBG] Recovered Firebase URL from liveState cache: ${fadeBgFirebaseUrl.slice(0, 60)}...`);
          }
        } catch { /* liveState.json missing */ }
      }
      console.log(`[FadeBG] Loaded from disk: ${file} (cached url: ${fadeBgFirebaseUrl ?? "none"})`);
      break;
    }
  } catch { /* ignore */ }
})();

// Accepts both images AND videos — field name "image" is kept for backward compat
app.post("/api/live-fade-image", multer({ storage: multer.memoryStorage(), limits: { fileSize: 200 * 1024 * 1024 } }).single("image"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file" });
  const mime = req.file.mimetype || "image/jpeg";
  const isVideo = mime.startsWith("video/");
  const ext = isVideo
    ? (mime.includes("webm") ? "webm" : "mp4")
    : (mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : mime.includes("gif") ? "gif" : "jpg");
  if (fadeBgFilePath) { try { fs.unlinkSync(fadeBgFilePath); } catch { /* ignore */ } }
  const filePath = path.join(FADE_IMAGE_DIR, `_fade_screen.${ext}`);
  fs.writeFileSync(filePath, req.file.buffer);
  fadeBgFilePath = filePath;
  fadeBgMime     = mime;
  const firebaseUrl = (req.body as Record<string, string>)?.firebaseUrl ?? null;
  fadeBgFirebaseUrl = firebaseUrl;
  saveFadeBgMeta();
  console.log(`[FadeBG] Saved to disk: ${req.file.originalname} (${(req.file.size / 1024).toFixed(0)} KB) → ${filePath} (url: ${firebaseUrl ?? "none"})`);
  res.json({ ok: true, url: "/api/live-fade-image" });
});

app.get("/api/live-fade-image", (req, res) => {
  if (!fadeBgFilePath || !fs.existsSync(fadeBgFilePath)) {
    return res.status(404).json({ error: "No fade screen image cached on disk" });
  }
  const stat = fs.statSync(fadeBgFilePath);
  const etag = `"${stat.mtimeMs}-${stat.size}"`;
  res.setHeader("Content-Type", fadeBgMime);
  res.setHeader("Content-Length", stat.size);
  res.setHeader("Cache-Control", "public, max-age=86400, must-revalidate");
  res.setHeader("ETag", etag);
  res.setHeader("Last-Modified", stat.mtime.toUTCString());
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.headers["if-none-match"] === etag) { return res.status(304).end(); }
  fs.createReadStream(fadeBgFilePath).pipe(res);
});

app.delete("/api/live-fade-image", (_req, res) => {
  if (fadeBgFilePath) { try { fs.unlinkSync(fadeBgFilePath); } catch { /* ignore */ } fadeBgFilePath = null; }
  fadeBgFirebaseUrl = null;
  saveFadeBgMeta();
  res.json({ ok: true });
});

// GET /api/playlist-manifest/:slug — dynamic PWA manifest for public playlist pages
// iOS Safari rejects blob: URLs for manifests; this real endpoint returns a manifest
// with start_url and scope set to /p/:slug so "Add to Home Screen" opens the right page.
app.get("/api/playlist-manifest/:slug", (req, res) => {
  const { slug } = req.params;
  const pageUrl = `/p/${slug}`;
  const manifest = {
    name: "WorshipFlow",
    short_name: "WorshipFlow",
    description: "Worship team scheduling, song & member management",
    start_url: pageUrl,
    scope: pageUrl,
    display: "standalone",
    background_color: "#0f172a",
    theme_color: "#6366f1",
    orientation: "portrait-primary",
    icons: [
      { src: "/icon-192x192.png", sizes: "192x192", type: "image/png", purpose: "any maskable" },
      { src: "/icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
    ],
  };
  res.setHeader("Content-Type", "application/manifest+json");
  res.setHeader("Cache-Control", "no-store");
  res.json(manifest);
});

// POST /api/fcm-token — store FCM device token for a user

app.post("/api/fcm-token", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json({ success: true });
  const { userId, role, token, email } = req.body;
  if (!userId || !token) return res.status(400).json({ error: "userId and token required" });
  try {
    const docId = `${userId}_${token.slice(-20)}`;
    await firestore.collection("fcm_tokens").doc(docId).set({
      userId, email: (email || "").toLowerCase(), role: role || "member", token,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to store token" }); }
});

// ─── BIRTHDAY WISH ────────────────────────────────────────────────────────────

// GET /api/birthday-wish?memberId=&date= — fetch existing wishes for a celebrant
app.get("/api/birthday-wish", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json({ wishes: [], wishers: [] });
  const memberId = (req.query.memberId as string) || "";
  const date = (req.query.date as string) || "";
  if (!memberId || !date) return res.status(400).json({ error: "memberId and date required" });
  try {
    const docId = `${memberId}_${date}`;
    const snap = await firestore.collection("birthday_reactions").doc(docId).get();
    if (!snap.exists) return res.json({ wishes: [], wishers: [] });
    const data = snap.data()!;
    return res.json({ wishes: data.wishes ?? [], wishers: data.wishers ?? [] });
  } catch (e) {
    return res.json({ wishes: [], wishers: [] });
  }
});

// POST /api/birthday-wish — send a birthday wish
app.post("/api/birthday-wish", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { memberId, memberName, memberEmail, date, senderUserId, senderName, senderPhoto, message } = req.body;
  if (!memberId || !date || !senderUserId || !senderName)
    return res.status(400).json({ error: "Missing required fields" });
  try {
    const docId = `${memberId}_${date}`;
    const ref = firestore.collection("birthday_reactions").doc(docId);
    const snap = await ref.get();
    const MAX_WISHES = 1;
    if (snap.exists) {
      const existingWishes: any[] = snap.data()?.wishes ?? [];
      const senderCount = existingWishes.filter((w: any) => w.userId === senderUserId).length;
      if (senderCount >= MAX_WISHES) return res.status(429).json({ error: `Wish limit reached (max ${MAX_WISHES} per day)` });
    }
    const wish = {
      userId: senderUserId,
      name: senderName,
      photo: senderPhoto || "",
      message: message?.trim() || "",
      sentAt: new Date().toISOString(),
    };
    if (!snap.exists) {
      await ref.set({ memberId, date, reactions: {}, wishers: [senderUserId], wisherNames: [senderName], wishes: [wish] });
    } else {
      await ref.update({
        wishers: admin.firestore.FieldValue.arrayUnion(senderUserId),
        wisherNames: admin.firestore.FieldValue.arrayUnion(senderName),
        wishes: admin.firestore.FieldValue.arrayUnion(wish),
      });
    }
    return res.json({ success: true });
  } catch (e) {
    console.error("birthday-wish POST failed:", e);
    return res.status(500).json({ error: "Failed to save wish" });
  }
});

// DELETE /api/birthday-wish — remove sender's own wish
app.delete("/api/birthday-wish", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { memberId, date, senderUserId } = req.body;
  if (!memberId || !date || !senderUserId)
    return res.status(400).json({ error: "memberId, date, senderUserId required" });
  try {
    const docId = `${memberId}_${date}`;
    const ref = firestore.collection("birthday_reactions").doc(docId);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "No wishes found" });
    const data = snap.data()!;
    const wishes: any[] = data.wishes ?? [];
    const toRemove = wishes.find((w: any) => w.userId === senderUserId);
    if (!toRemove) return res.status(404).json({ error: "Wish not found" });
    await ref.update({
      wishes: admin.firestore.FieldValue.arrayRemove(toRemove),
      wishers: admin.firestore.FieldValue.arrayRemove(senderUserId),
      wisherNames: admin.firestore.FieldValue.arrayRemove(toRemove.name ?? ""),
    });
    return res.json({ success: true });
  } catch (e) {
    console.error("birthday-wish DELETE failed:", e);
    return res.status(500).json({ error: "Failed to delete wish" });
  }
});


// ── Team Chat ─────────────────────────────────────────────────────────────────

// GET /api/chat/messages?channelId=xxx — fetch last 50 messages
app.get("/api/chat/messages", async (req, res) => {
  if (res.headersSent) return;
  const firestore = getDb();
  if (!firestore) return res.json([]);
  const channelId = req.query.channelId as string;
  if (!channelId) return res.status(400).json({ error: "channelId required" });
  try {
    const snap = await firestore
      .collection("chat_channels")
      .doc(channelId)
      .collection("messages")
      .orderBy("createdAt", "asc")
      .limitToLast(50)
      .get();
    const messages = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...data,
        // Serialize Firestore Timestamp → ISO string for JSON
        createdAt: data.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
      };
    });
    res.json(messages);
  } catch (e) {
    console.error("chat GET failed:", e);
    res.status(500).json({ error: "Failed to fetch messages" });
  }
});

// POST /api/chat/message — send a message
app.post("/api/chat/message", async (req, res) => {
  if (res.headersSent) return;
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { channelId, userId, userName, userPhoto, text, replyTo, imageUrl } = req.body;
  if (!channelId || (!text?.trim() && !imageUrl) || !userId) {
    return res.status(400).json({ error: "Missing required fields" });
  }
  try {
    const mentions = (text?.match(/@(\S+)/g) ?? []).map((m: string) => m.slice(1));
    const ref = await firestore
      .collection("chat_channels")
      .doc(channelId)
      .collection("messages")
      .add({
        userId,
        userName: userName || "",
        userPhoto: userPhoto || "",
        text: text?.trim() || "",
        mentions,
        ...(replyTo   ? { replyTo }   : {}),
        ...(imageUrl  ? { imageUrl }  : {}),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    res.json({ id: ref.id });
  } catch (e) {
    console.error("chat POST failed:", e);
    res.status(500).json({ error: "Failed to send message" });
  }
});

// POST /api/chat/reaction — toggle emoji reaction on a message
app.post("/api/chat/reaction", async (req, res) => {
  if (res.headersSent) return;
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { channelId, messageId, emoji, userId, action } = req.body;
  if (!channelId || !messageId || !emoji || !userId || !action) {
    return res.status(400).json({ error: "Missing required fields" });
  }
  try {
    await firestore
      .collection("chat_channels").doc(channelId)
      .collection("messages").doc(messageId)
      .update({
        [`reactions.${emoji}`]: action === "remove"
          ? admin.firestore.FieldValue.arrayRemove(userId)
          : admin.firestore.FieldValue.arrayUnion(userId),
      });
    res.json({ ok: true });
  } catch (e) {
    console.error("reaction toggle failed:", e);
    res.status(500).json({ error: "Failed to toggle reaction" });
  }
});

// POST /api/chat/pin — toggle pin on a message
app.post("/api/chat/pin", async (req, res) => {
  if (res.headersSent) return;
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { channelId, messageId, pinned } = req.body;
  if (!channelId || !messageId) return res.status(400).json({ error: "Missing fields" });
  try {
    await firestore
      .collection("chat_channels").doc(channelId)
      .collection("messages").doc(messageId)
      .update({ pinned: !!pinned });
    res.json({ ok: true });
  } catch (e) {
    console.error("pin toggle failed:", e);
    res.status(500).json({ error: "Failed to toggle pin" });
  }
});

// DELETE /api/chat/message/:id — delete a message
app.delete("/api/chat/message/:id", async (req, res) => {
  if (res.headersSent) return;
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { id } = req.params;
  const { channelId } = req.body;
  if (!id || !channelId) return res.status(400).json({ error: "Missing id or channelId" });
  try {
    await firestore
      .collection("chat_channels")
      .doc(channelId)
      .collection("messages")
      .doc(id)
      .delete();
    res.json({ ok: true });
  } catch (e) {
    console.error("chat DELETE failed:", e);
    res.status(500).json({ error: "Failed to delete message" });
  }
});

// PATCH /api/chat/message/:id — edit a message
app.patch("/api/chat/message/:id", async (req, res) => {
  if (res.headersSent) return;
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { id } = req.params;
  const { channelId, text, userId } = req.body;
  if (!id || !channelId || !text?.trim() || !userId) {
    return res.status(400).json({ error: "Missing required fields" });
  }
  try {
    const msgRef = firestore
      .collection("chat_channels").doc(channelId)
      .collection("messages").doc(id);
    const snap = await msgRef.get();
    if (!snap.exists) return res.status(404).json({ error: "Message not found" });
    if (snap.data()?.userId !== userId) return res.status(403).json({ error: "Cannot edit another user's message" });
    await msgRef.update({
      text: text.trim(),
      editedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.json({ ok: true });
  } catch (e) {
    console.error("chat PATCH failed:", e);
    res.status(500).json({ error: "Failed to edit message" });
  }
});

// ── Help KB read tracking ─────────────────────────────────────────────────────

// POST /api/help/read — mark an article as read for a user
app.post("/api/help/read", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json({ ok: true });
  const { userId, userName, userEmail, userPhoto, articleId, articleTitle } = req.body;
  if (!userId || !articleId) return res.status(400).json({ error: "Missing fields" });
  try {
    const docId = `${userId}_${articleId}`;
    await firestore.collection("help_reads").doc(docId).set({
      userId,
      userName: userName || "",
      userEmail: (userEmail || "").toLowerCase(),
      userPhoto: userPhoto || "",
      articleId,
      articleTitle: articleTitle || "",
      readAt: new Date().toISOString(),
    }, { merge: true });
    return res.json({ ok: true });
  } catch (e) {
    return res.json({ ok: true }); // silent — never block the UI
  }
});

// GET /api/help/reads — get all reads (admin only)
app.get("/api/help/reads", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json([]);
  try {
    const snap = await firestore.collection("help_reads").get();
    return res.json(snap.docs.map(d => d.data()));
  } catch (e) {
    return res.json([]);
  }
});

// GET /api/help/suggestions — get all guide suggestions
app.get("/api/help/suggestions", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json([]);
  try {
    const snap = await firestore.collection("help_suggestions")
      .orderBy("createdAt", "desc")
      .limit(100)
      .get();
    return res.json(snap.docs.map(d => ({ id: d.id, ...d.data() })));
  } catch (e) {
    return res.json([]);
  }
});

// POST /api/help/suggestion — submit a new guide suggestion
app.post("/api/help/suggestion", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { userId, userName, userPhoto, text } = req.body;
  if (!userId || !text?.trim()) return res.status(400).json({ error: "Missing fields" });
  try {
    const ref = await firestore.collection("help_suggestions").add({
      userId,
      userName: userName || "",
      userPhoto: userPhoto || "",
      text: text.trim(),
      createdAt: new Date().toISOString(),
      status: "pending",
    });
    return res.json({ id: ref.id, ok: true });
  } catch (e) {
    return res.status(500).json({ error: "Failed to submit suggestion" });
  }
});

// PATCH /api/help/suggestion/:id — update status OR text
app.patch("/api/help/suggestion/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { id } = req.params;
  const { status, text } = req.body;
  const update: Record<string, string> = {};
  if (status !== undefined) {
    if (!["pending", "noted", "done"].includes(status)) return res.status(400).json({ error: "Invalid status" });
    update.status = status;
  }
  if (text !== undefined) {
    if (!text.trim()) return res.status(400).json({ error: "Text cannot be empty" });
    update.text = text.trim();
    update.editedAt = new Date().toISOString();
  }
  if (Object.keys(update).length === 0) return res.status(400).json({ error: "Nothing to update" });
  try {
    await firestore.collection("help_suggestions").doc(id).update(update);
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: "Failed to update suggestion" });
  }
});

// DELETE /api/help/suggestion/:id — remove a suggestion
app.delete("/api/help/suggestion/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { id } = req.params;
  try {
    await firestore.collection("help_suggestions").doc(id).delete();
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: "Failed to delete suggestion" });
  }
});



// GET /api/user-flags?userId=xxx — get per-user boolean flags (cross-device)
app.get("/api/user-flags", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json({});
  const userId = (req.query.userId as string) || "";
  if (!userId) return res.json({});
  try {
    const doc = await firestore.collection("user_flags").doc(userId).get();
    return res.json(doc.exists ? doc.data() : {});
  } catch (e) { res.json({}); }
});

// POST /api/user-flags — set a flag for a user
app.post("/api/user-flags", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json({ success: true });
  const { userId, ...flags } = req.body;
  if (!userId) return res.status(400).json({ error: "userId required" });
  try {
    await firestore.collection("user_flags").doc(userId).set(flags, { merge: true });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to set flag" }); }
});

// ── Sign-in check ──────────────────────────────────────────────────────────
// The email proven by the Google sign-in token the app sends, whether or not it is on the team
async function signedInEmail(req: express.Request): Promise<string | null> {
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (!getDb() || !token) return null;
  try { return (await admin.auth().verifyIdToken(token)).email ?? null; }
  catch (e) { console.error("sign-in check failed:", e); return null; }
}

// Who is asking. Null if not signed in or not on the team.
async function caller(req: express.Request): Promise<{ email: string; isAdmin: boolean } | null> {
  const firestore = getDb();
  if (!firestore) return null;
  try {
    const email = await signedInEmail(req);
    if (!email) return null;
    if (email === ADMIN_EMAIL) return { email, isAdmin: true };
    const doc = await firestore.collection("approved_users").doc(email).get();
    if (!doc.exists) return null;
    return { email, isAdmin: doc.data()?.role === "admin" };
  } catch (e) { console.error("sign-in check failed:", e); return null; }
}

// ── Broadcast / App Announcement endpoints ────────────────────────────────

// GET /api/broadcasts — check if there's an active broadcast for this user
app.get("/api/broadcasts", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json(null);
  const who = await caller(req);
  if (!who) return res.status(401).json(null);
  const email = who.email;
  try {
    // No composite index needed — filter active only, sort in memory
    const snap = await firestore.collection("broadcasts")
      .where("active", "==", true).get();
    const now = Date.now();
    const docs = snap.docs
      .map(d => ({ id: d.id, ...d.data() } as any))
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    for (const data of docs) {
      // ── Schedule window check ──────────────────────────────────────
      if (data.scheduledStart && new Date(data.scheduledStart).getTime() > now) continue; // not yet started
      if (data.scheduledEnd   && new Date(data.scheduledEnd).getTime()   < now) continue; // already expired
      // ── Audience check ────────────────────────────────────────────
      const targets: string[] = data.targetEmails || [];
      const isAll = targets.includes("__all__");
      const isTargeted = targets.includes(email);
      if (!isAll && !isTargeted) continue;
      if (data.type === "whats_new") {
        const dismissed: string[] = data.dismissedBy || [];
        if (dismissed.includes(email)) continue;
      }
      return res.json(data);
    }
    return res.json(null);
  } catch (e) { console.error("broadcasts fetch error:", e); res.status(500).json(null); }
});

// GET /api/broadcasts/all — admin list all broadcasts
app.get("/api/broadcasts/all", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json([]);
  const who = await caller(req);
  if (!who) return res.status(401).json([]);
  try {
    // No composite index — fetch all, sort in memory
    const snap = await firestore.collection("broadcasts").get();
    const sorted = snap.docs
      .map(d => ({ id: d.id, ...d.data() } as any))
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    if (who.isAdmin) return res.json(sorted);
    // Members see only what is live and meant for them, without anyone's email
    const now = Date.now();
    return res.json(sorted
      .filter(b => b.active !== false
        && !(b.scheduledStart && new Date(b.scheduledStart).getTime() > now)
        && !(b.scheduledEnd && new Date(b.scheduledEnd).getTime() < now)
        && ((b.targetEmails || []).includes("__all__") || (b.targetEmails || []).includes(who.email)))
      .map(({ targetEmails, dismissedBy, ...rest }) => rest));
  } catch (e) { res.status(500).json([]); }
});

// GET /api/release-notes — generate What's New from recent GitHub commits via Gemini AI
// Falls back to clean commit parsing if Gemini quota is exceeded
app.get("/api/release-notes", async (req, res) => {
  if (!(await caller(req))?.isAdmin) return res.status(403).json({ error: "Admins only. Please reload and sign in again." });
  const REPO = "fullsnackdevj/remix_-worshipflow--1-";

  // 1. Fetch the 10 most recent commits from GitHub
  let recentCommits: string[] = [];
  let githubStatus = 0;
  try {
    const ghRes = await fetch(
      `https://api.github.com/repos/${REPO}/commits?per_page=20`,
      { headers: { "Accept": "application/vnd.github.v3+json", "User-Agent": "WorshipFlow/1.0" } }
    );
    githubStatus = ghRes.status;
    if (ghRes.ok) {
      const commits: any[] = await ghRes.json();
      const skipPatterns = /^(merge pull|merged|bump version)/i;
      recentCommits = commits
        .map((c: any) => c.commit.message.split("\n")[0].trim())
        .filter((msg: string) => msg.length > 5 && !skipPatterns.test(msg))
        .slice(0, 10);
    } else {
      console.error(`[release-notes] GitHub returned ${ghRes.status}`);
    }
  } catch (ghErr) {
    console.error("[release-notes] GitHub fetch failed:", ghErr);
  }

  if (recentCommits.length === 0) {
    return res.status(503).json({ error: `GitHub API unavailable (status ${githubStatus}). Please wait a moment and try again.` });
  }

  // Helper: clean a commit message into a readable bullet
  const cleanCommit = (msg: string): string => {
    return msg
      .replace(/^(feat|fix|chore|refactor|style|docs|test|perf|ci|build|hotfix)(\([^)]+\))?:\s*/i, "")
      .replace(/^checkpoint:\s*/i, "")
      .replace(/ -- .+$/, "")
      .trim()
      .replace(/^(.)/, (c) => c.toUpperCase());
  };

  // 2. Try Gemini AI — use gemini-1.5-flash (separate quota from gemini-2.0-flash)
  try {
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    const prompt = `You are writing a "What's New" broadcast for WorshipFlow — a church worship team management web app used by worship team members.

THESE ARE THE ONLY RECENT CHANGES. Write ONLY about these (listed newest first):
${recentCommits.map((m, i) => `${i + 1}. ${m}`).join("\n")}

Do NOT invent features. Do NOT write about anything not in this list.
Translate these developer commit messages into plain language a non-technical church volunteer will understand.
Skip any that are purely internal fixes, refactors, or typo corrections.

Output ONLY in this exact format:
TITLE: [Short exciting headline, 5-8 words, about the most significant update]
MESSAGE: [One friendly sentence introducing what's new]
BULLET: [What the user can now do — under 18 words, start with a verb]
BULLET: [Next update — under 18 words]
BULLET: [Next update — under 18 words]
BULLET: [optional 4th — under 18 words]
BULLET: [optional 5th — under 18 words]

Rules:
- Write 3 to 5 bullets ONLY from the commits listed above
- Start each bullet with an action verb (Play, Tag, Filter, View, Use, Switch, Browse, Manage, etc.)
- No emojis, no markdown, no asterisks
- Write for a non-technical worship team member`;

    const aiRes = await ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents: [{ role: "user", parts: [{ text: prompt }] }],
    });

    let raw = "";
    try {
      raw = aiRes.candidates?.[0]?.content?.parts
        ?.filter((p: any) => typeof p.text === "string")
        ?.map((p: any) => p.text as string)
        ?.join("") ?? "";
      if (!raw) raw = (aiRes as any).text ?? "";
    } catch { raw = (aiRes as any).text ?? ""; }

    const titleMatch   = raw.match(/^TITLE:\s*(.+)$/m);
    const messageMatch = raw.match(/^MESSAGE:\s*(.+)$/m);
    const bullets      = [...raw.matchAll(/^BULLET:\s*(.+)$/gm)].map((m: any) => m[1].trim());

    if (bullets.length > 0) {
      const today = new Date().toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric" });
      return res.json({
        title:        titleMatch?.[1]?.trim()   ?? `What's New — ${today}`,
        message:      messageMatch?.[1]?.trim() ?? "Here's what's been updated for your team:",
        bulletPoints: bullets,
      });
    }
    // AI returned empty/malformed — fall through to commit parsing
  } catch (aiErr: any) {
    console.warn("[release-notes] Gemini unavailable, falling back to commit parsing:", aiErr?.message);
  }

  // 3. Fallback: clean commit parsing — always use the 5 most recent regardless of prefix
  const fallbackBullets = recentCommits
    .slice(0, 5)
    .map(cleanCommit)
    .filter(b => b.length > 5);

  const today = new Date().toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric" });
  return res.json({
    title:        `What's New — ${today}`,
    message:      "Here's what's been updated for your team:",
    bulletPoints: fallbackBullets.length > 0 ? fallbackBullets : ["New updates and improvements have been applied."],
  });
});



// POST /api/broadcasts — create a new broadcast (admin only)
app.post("/api/broadcasts", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  if (!(await caller(req))?.isAdmin) return res.status(403).json({ error: "Admins only" });
  const { type, title, message, bulletPoints, targetEmails, scheduledStart, scheduledEnd } = req.body;
  if (!type || !title || !targetEmails) return res.status(400).json({ error: "Missing fields" });
  try {
    const ref = await firestore.collection("broadcasts").add({
      type, title, message: message || "", bulletPoints: bulletPoints || [],
      targetEmails, active: true, dismissedBy: [],
      ...(scheduledStart ? { scheduledStart } : {}),
      ...(scheduledEnd   ? { scheduledEnd }   : {}),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.json({ id: ref.id });
  } catch (e) { res.status(500).json({ error: "Failed to create" }); }
});

// PATCH /api/broadcasts/:id — activate or deactivate
app.patch("/api/broadcasts/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  if (!(await caller(req))?.isAdmin) return res.status(403).json({ error: "Admins only" });
  const { id } = req.params;
  const { active } = req.body;
  try {
    await firestore.collection("broadcasts").doc(id).update({ active });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to update" }); }
});

// DELETE /api/broadcasts/:id — delete a broadcast
app.delete("/api/broadcasts/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  if (!(await caller(req))?.isAdmin) return res.status(403).json({ error: "Admins only" });
  try {
    await firestore.collection("broadcasts").doc(req.params.id).delete();
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to delete" }); }
});

// PUT /api/broadcasts/:id — edit an existing broadcast (title, message, bullets, targets)
app.put("/api/broadcasts/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  if (!(await caller(req))?.isAdmin) return res.status(403).json({ error: "Admins only" });
  const { title, message, bulletPoints, targetEmails, type, scheduledStart, scheduledEnd } = req.body;
  if (!title?.trim()) return res.status(400).json({ error: "Title is required" });
  try {
    const update: Record<string, any> = {
      title: title.trim(), message: message || "", bulletPoints: bulletPoints || [],
      targetEmails: targetEmails || ["__all__"], type: type,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    // Persist schedule fields — use FieldValue.delete() to clear if not provided
    update.scheduledStart = scheduledStart || admin.firestore.FieldValue.delete();
    update.scheduledEnd   = scheduledEnd   || admin.firestore.FieldValue.delete();
    await firestore.collection("broadcasts").doc(req.params.id).update(update);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to update broadcast" }); }
});

// POST /api/broadcasts/:id/dismiss — user dismissed "What's New"
app.post("/api/broadcasts/:id/dismiss", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const email = (await caller(req))?.email;
  if (!email) return res.status(401).json({ error: "Please sign in" });
  try {
    await firestore.collection("broadcasts").doc(req.params.id).update({
      dismissedBy: admin.firestore.FieldValue.arrayUnion(email),
    });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to dismiss" }); }
});

// GET /api/notifications

app.get("/api/notifications", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json([]);
  const role = (req.query.role as string) || "member";
  const userId = (req.query.userId as string) || "";
  try {
    const snap = await firestore.collection("notifications")
      .orderBy("createdAt", "desc").limit(50).get();
    const all = snap.docs.map(d => {
      const data = d.data() as Record<string, any>;
      const readBy: string[] = data.readBy || [];
      const deletedBy: string[] = data.deletedBy || [];
      return { id: d.id, ...data, isRead: readBy.includes(userId), createdAt: data.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(), _deletedBy: deletedBy } as Record<string, any>;
    });
    const filtered = all.filter(n => {
      // Soft-deleted for this user
      if (n["_deletedBy"].includes(userId)) return false;
      
      // Personal / targeted notification — only visible to the specific user
      if (n["targetUserId"]) return n["targetUserId"] === userId;
      // Direct (Planner): only the specific recipient sees this
      if (n["targetAudience"] === "direct") return n["recipientId"] === userId;

      // Self-exclusion: actor should not see their own broadcast notification
      if (userId && n["actorUserId"] === userId) return false;

      // Audience filter
      if (n["targetAudience"] === "all") return true;
      if (n["targetAudience"] === "admin_only") return role === "admin";
      if (n["targetAudience"] === "non_member") return role !== "member";
      return false;
    });
    if (res.headersSent) return; // timeout already responded
    res.json(filtered);
  } catch (e) { if (!res.headersSent) res.json([]); }
});

// PATCH /api/notifications/read — mark one or all as read
app.patch("/api/notifications/read", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json({ success: true });
  const { userId, notifId } = req.body;
  if (!userId) return res.status(400).json({ error: "userId required" });
  try {
    if (notifId) {
      await firestore.collection("notifications").doc(notifId).update({ readBy: admin.firestore.FieldValue.arrayUnion(userId) });
    } else {
      const snap = await firestore.collection("notifications").get();
      const batch = firestore.batch();
      snap.docs.forEach(d => batch.update(d.ref, { readBy: admin.firestore.FieldValue.arrayUnion(userId) }));
      await batch.commit();
    }
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to mark read" }); }
});

// PATCH /api/notifications/unread — mark one as unread
app.patch("/api/notifications/unread", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json({ success: true });
  const { userId, notifId } = req.body;
  if (!userId || !notifId) return res.status(400).json({ error: "userId and notifId required" });
  try {
    await firestore.collection("notifications").doc(notifId).update({ readBy: admin.firestore.FieldValue.arrayRemove(userId) });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to mark unread" }); }
});

// DELETE /api/notifications/:id — soft-delete for this user
app.delete("/api/notifications/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json({ success: true });
  const { id } = req.params;
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: "userId required" });
  try {
    await firestore.collection("notifications").doc(id).update({ deletedBy: admin.firestore.FieldValue.arrayUnion(userId) });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to delete" }); }
});

// POST /api/planner/notify — batch anti-spam directed notifications for Planner events
// Accepts recipientIds (array) or recipientId (string, backward compat).
// Loops per-recipient server-side so the frontend only sends 1 request for N members.
app.post("/api/planner/notify", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json({ ok: true, skipped: true, reason: "no-db" });

  const { actorId, actorName, actorPhoto,
          recipientId, recipientIds,           // accept both forms
          type, cardId, cardTitle, boardName } = req.body as Record<string, any>;

  if (!actorId || !type || !cardId)
    return res.status(400).json({ error: "Missing required fields" });

  // Normalise to array — support single recipientId for backward compat
  const targets: string[] = Array.isArray(recipientIds)
    ? recipientIds
    : recipientId ? [recipientId] : [];

  if (!targets.length)
    return res.status(400).json({ error: "No recipients specified" });

  // ── Layer 3: Actor rate limit (once per batch, not per recipient) ──────────
  if (!checkActorRateLimit(actorId))
    return res.json({ ok: true, skipped: true, reason: "rate-limit" });

  const verb  = plannerTypeVerb(type);
  const title = `${actorName} ${verb} "${cardTitle || "a card"}"`.slice(0, 100);
  const body  = boardName || "Planner";

  const results = await Promise.allSettled(targets.map(async (recipientId) => {
    // ── Layer 1: Self-suppression ────────────────────────────────────────────
    if (actorId === recipientId) return { skipped: true, reason: "self" };

    // ── Layer 2: Per-recipient cooldown check ────────────────────────────────
    if (await isPlannerCoolingDown(firestore, recipientId, cardId, type))
      return { skipped: true, reason: "cooldown" };

    // ✅ Write notification for this recipient
    await firestore.collection("notifications").add({
      type,
      message: title,
      subMessage: body,
      actorName:     actorName     || "Someone",
      actorPhoto:    actorPhoto    || "",
      actorUserId:   actorId,
      recipientId,
      targetAudience: "direct",
      resourceId:    cardId,
      resourceDate:  "",
      readBy:    [],
      deletedBy: [],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Push to this recipient's devices (fire-and-forget)
    sendPushNotification(firestore, {
      title, body,
      targetAudience: "direct",
      recipientUserId: recipientId,
      type,
      resourceId: cardId,
    });

    return { skipped: false };
  }));

  const sent    = results.filter(r => r.status === "fulfilled" && !(r.value as any).skipped).length;
  const skipped = results.length - sent;
  res.json({ ok: true, sent, skipped });
});

// DELETE /api/notifications — soft-delete all visible for this user
app.delete("/api/notifications", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json({ success: true });
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: "userId required" });
  try {
    const snap = await firestore.collection("notifications").get();
    const batch = firestore.batch();
    snap.docs.forEach(d => batch.update(d.ref, { deletedBy: admin.firestore.FieldValue.arrayUnion(userId) }));
    await batch.commit();
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to clear" }); }
});

// API Routes
app.get("/api/songs", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });

  const search = req.query.search as string;
  const tagId = req.query.tagId as string;
  const sortBy = req.query.sortBy as string; // 'title', 'newest', 'joyful', 'solemn', 'english', 'tagalog'

  try {
    let query = firestore.collection("songs") as admin.firestore.Query;

    const snapshot = await query.get();
    let songs = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        created_at: data.created_at?.toDate?.()?.toISOString() || data.created_at,
        updated_at: data.updated_at?.toDate?.()?.toISOString() || data.updated_at
      } as any;
    });

    // Populate tags for filtering/sorting
    const tagsSnapshot = await firestore.collection("tags").get();
    const allTags = tagsSnapshot.docs.reduce((acc, doc) => {
      acc[doc.id] = { id: doc.id, ...doc.data() };
      return acc;
    }, {} as any);

    // Auto-expire 'Future Line-Up' status if song is >= 7 days (1 week) old
    const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
    const now = Date.now();

    songs = songs.map(song => {
      let isFuture = song.isFutureLineup === true;
      if (isFuture) {
        const createdTime = song.created_at ? new Date(song.created_at).getTime() : 0;
        if (!createdTime || isNaN(createdTime) || (now - createdTime >= SEVEN_DAYS_MS)) {
          isFuture = false;
          // Asynchronously untag in Firestore permanently
          firestore.collection("songs").doc(song.id).update({ isFutureLineup: false }).catch(() => {});
        }
      }
      return {
        ...song,
        isFutureLineup: isFuture,
        tags: (song.tagIds || []).map((id: string) => allTags[id]).filter(Boolean)
      };
    });

    // Client-side filtering
    if (search) {
      const s = search.toLowerCase();
      songs = songs.filter(song =>
        song.title?.toLowerCase().includes(s) ||
        song.artist?.toLowerCase().includes(s) ||
        song.lyrics?.toLowerCase().includes(s) ||
        song.chords?.toLowerCase().includes(s) ||
        song.tags?.some((t: any) => t.name?.toLowerCase().includes(s))
      );
    }

    if (tagId) {
      songs = songs.filter(song => song.tagIds?.includes(tagId));
    }

    // Sorting logic
    // Default: Sort by title
    songs.sort((a, b) => (a.title || "").localeCompare(b.title || ""));

    res.json(songs);
  } catch (error) {
    // Return 503 so the client knows this is a transient/offline error and can
    // fall back to its localStorage cache instead of overwriting with empty results.
    console.warn("[GET /api/songs] Firestore unavailable (offline?):", (error as Error).message);
    res.status(503).json({ error: "Firestore unavailable — offline?", offline: true });
  }
});


app.get("/api/songs/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });

  const { id } = req.params;
  try {
    const doc = await firestore.collection("songs").doc(id).get();
    if (!doc.exists) {
      return res.status(404).json({ error: "Song not found" });
    }

    const song = doc.data();
    const songWithId = {
      id: doc.id,
      ...song,
      created_at: song.created_at?.toDate?.()?.toISOString() || song.created_at,
      updated_at: song.updated_at?.toDate?.()?.toISOString() || song.updated_at
    } as any;

    // Populate tags
    const tagsSnapshot = await firestore.collection("tags").get();
    const allTags = tagsSnapshot.docs.reduce((acc, doc) => {
      acc[doc.id] = { id: doc.id, ...doc.data() };
      return acc;
    }, {} as any);

    res.json({
      ...songWithId,
      tags: (songWithId.tagIds || []).map((id: string) => allTags[id]).filter(Boolean)
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to fetch song" });
  }
});

app.post("/api/songs", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });

  const { title, artist, lyrics, chords, tags, video_url, isFutureLineup, tabs } = req.body;

  // Required field validation
  const missingFields: string[] = [];
  if (!title?.trim()) missingFields.push("Title");
  if (!artist?.trim()) missingFields.push("Artist");
  if (!lyrics?.trim()) missingFields.push("Lyrics");
  if (!tags || tags.length === 0) missingFields.push("Tags (at least one)");
  if (missingFields.length > 0) {
    return res.status(400).json({
      error: `The following required fields are missing: ${missingFields.join(", ")}.`,
    });
  }

  try {
    // Duplicate check: same title+artist OR highly similar lyrics
    const existing = await firestore.collection("songs").get();
    const normalizedTitle = title.trim().toLowerCase();
    const normalizedArtist = artist.trim().toLowerCase();
    const incomingLyrics = lyrics.trim();

    const duplicate = existing.docs.find((doc) => {
      const d = doc.data();
      const sameTA =
        (d.title || "").trim().toLowerCase() === normalizedTitle &&
        (d.artist || "").trim().toLowerCase() === normalizedArtist;
      const sameLyrics = lyricsAreDuplicate(incomingLyrics, d.lyrics || "");
      return sameTA || sameLyrics;
    });

    if (duplicate) {
      const d = duplicate.data();
      const matchedTitle = d.title || title;
      const matchedArtist = d.artist || artist;
      return res.status(409).json({
        error: `Duplicate song detected! This appears to be the same song as "${matchedTitle}" by "${matchedArtist}" already in the database. Please check the existing entry before adding.`,
      });
    }

    const docRef = await firestore.collection("songs").add({
      title: toTitleCase(title),
      artist: toTitleCase(artist),
      lyrics: lyrics.trim().toUpperCase(),
      chords: chords || "",
      tabs: sanitizeSongTabs(tabs),
      tagIds: tags,
      video_url: video_url || "",
      isFutureLineup: isFutureLineup === true,
      created_at: admin.firestore.FieldValue.serverTimestamp(),
      updated_at: admin.firestore.FieldValue.serverTimestamp()
    });

    // Fire-and-forget notification
    const { actorName = "Someone", actorPhoto = "", actorUserId = "" } = req.body;
    writeNotification(firestore, {
      type: "new_song",
      message: `${actorName} added a new song`,
      subMessage: `🎵 "${toTitleCase(title)}" by ${toTitleCase(artist)}`,
      actorName, actorPhoto, actorUserId,
      targetAudience: "non_member",
      resourceId: docRef.id,
      resourceType: "song",
    });

    res.status(201).json({ id: docRef.id });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to create song" });
  }
});

app.put("/api/songs/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });

  const { id } = req.params;
  const { title, artist, lyrics, chords, tags, video_url, isFutureLineup, tabs } = req.body;

  // Required field validation
  const missingFields: string[] = [];
  if (!title?.trim()) missingFields.push("Title");
  if (!artist?.trim()) missingFields.push("Artist");
  if (!lyrics?.trim()) missingFields.push("Lyrics");
  if (!tags || tags.length === 0) missingFields.push("Tags (at least one)");
  if (missingFields.length > 0) {
    return res.status(400).json({
      error: `The following required fields are missing: ${missingFields.join(", ")}.`,
    });
  }

  try {
    // Duplicate check: same title+artist OR highly similar lyrics (excluding self)
    const existing = await firestore.collection("songs").get();
    const normalizedTitle = title.trim().toLowerCase();
    const normalizedArtist = artist.trim().toLowerCase();
    const incomingLyrics = lyrics.trim();

    const duplicate = existing.docs.find((doc) => {
      if (doc.id === id) return false; // skip self
      const d = doc.data();
      const sameTA =
        (d.title || "").trim().toLowerCase() === normalizedTitle &&
        (d.artist || "").trim().toLowerCase() === normalizedArtist;
      const sameLyrics = lyricsAreDuplicate(incomingLyrics, d.lyrics || "");
      return sameTA || sameLyrics;
    });

    if (duplicate) {
      const d = duplicate.data();
      const matchedTitle = d.title || title;
      const matchedArtist = d.artist || artist;
      return res.status(409).json({
        error: `Duplicate song detected! This appears to be the same song as "${matchedTitle}" by "${matchedArtist}" already in the database. Please check the existing entry before adding.`,
      });
    }

    await firestore.collection("songs").doc(id).update({
      title: toTitleCase(title),
      artist: toTitleCase(artist),
      lyrics: lyrics.trim().toUpperCase(),
      chords: chords || "",
      // Only touch tabs when the client actually sent them (older clients keep existing tabs)
      ...(Array.isArray(tabs) ? { tabs: sanitizeSongTabs(tabs) } : {}),
      tagIds: tags,
      video_url: video_url || "",
      isFutureLineup: isFutureLineup === true,
      updated_at: admin.firestore.FieldValue.serverTimestamp()
    });

    res.json({ success: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to update song" });
  }
});

// PATCH /api/songs/:id — partial update (e.g. lyrics-only from the Edit Lyrics modal)
// Only updates the fields present in the request body; ignores missing ones.
app.patch("/api/songs/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });

  const { id } = req.params;
  const updates: Record<string, unknown> = {};

  if (req.body.lyrics       !== undefined) updates.lyrics        = req.body.lyrics.trim().toUpperCase();
  if (req.body.title        !== undefined) updates.title         = toTitleCase(req.body.title);
  if (req.body.artist       !== undefined) updates.artist        = toTitleCase(req.body.artist);
  if (req.body.chords       !== undefined) updates.chords        = req.body.chords;
  if (Array.isArray(req.body.tabs))        updates.tabs          = sanitizeSongTabs(req.body.tabs);
  if (req.body.tags         !== undefined) updates.tagIds        = req.body.tags;
  if (req.body.video_url    !== undefined) updates.video_url     = req.body.video_url;
  if (typeof req.body.isFutureLineup === "boolean") updates.isFutureLineup = req.body.isFutureLineup;

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: "No fields to update." });
  }

  updates.updated_at = admin.firestore.FieldValue.serverTimestamp();

  try {
    await firestore.collection("songs").doc(id).update(updates);
    res.json({ success: true });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    // Firestore unreachable offline — return optimistic success so the UI can update.
    // The write will sync automatically when internet reconnects.
    const isOffline = msg.includes("UNAVAILABLE") || msg.includes("fetch") ||
                      msg.includes("network") || msg.includes("getaddrinfo") ||
                      msg.includes("socket") || msg.includes("ENOTFOUND") ||
                      msg.includes("ECONNREFUSED") || msg.includes("request to https");
    if (isOffline) {
      console.warn(`[PATCH /api/songs/${id}] Firestore offline — returning optimistic success. Will sync when online.`);
      return res.json({ success: true, offline: true });
    }
    console.error("[PATCH /api/songs/:id]", msg);
    res.status(500).json({ error: "Failed to update song" });
  }
});



app.delete("/api/songs/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });


  const { id } = req.params;
  try {
    await firestore.collection("songs").doc(id).delete();
    res.json({ success: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to delete song" });
  }
});

app.get("/api/tags", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });

  try {
    const snapshot = await firestore.collection("tags").orderBy("name").get();
    let tags = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));

    // Ensure default tags exist and remove duplicates
    const defaultTags = [
      { name: "English, Solemn", color: "bg-violet-100 text-violet-700" },
      { name: "English, Joyful", color: "bg-emerald-100 text-emerald-700" },
      { name: "Tagalog, Solemn", color: "bg-rose-100 text-rose-700" },
      { name: "Tagalog, Joyful", color: "bg-amber-100 text-amber-700" },
    ];

    let changed = false;

    // Check for duplicates and remove them
    const seenNames = new Set();
    const uniqueTags = [];
    for (const tag of tags) {
      if (seenNames.has(tag.name)) {
        await firestore.collection("tags").doc(tag.id).delete();
        changed = true;
      } else {
        seenNames.add(tag.name);
        uniqueTags.push(tag);
      }
    }
    tags = uniqueTags;

    for (const defTag of defaultTags) {
      if (!tags.some((t: any) => t.name === defTag.name)) {
        const docRef = await firestore.collection("tags").add(defTag);
        tags.push({ id: docRef.id, ...defTag });
        changed = true;
      }
    }

    if (changed) {
      tags.sort((a: any, b: any) => a.name.localeCompare(b.name));
    }

    res.json(tags);
  } catch (error) {
    console.warn("[GET /api/tags] Firestore unavailable (offline?):", (error as Error).message);
    res.status(503).json({ error: "Firestore unavailable — offline?", offline: true });
  }
});


app.post("/api/tags", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });

  const { name, color } = req.body;
  try {
    const docRef = await firestore.collection("tags").add({
      name,
      color: color || "bg-gray-100 text-gray-800"
    });
    res.status(201).json({ id: docRef.id, name, color });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to create tag" });
  }
});

app.delete("/api/tags/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });

  const { id } = req.params;
  try {
    await firestore.collection("tags").doc(id).delete();
    res.json({ success: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to delete tag" });
  }
});

// ─── Members API ────────────────────────────────────────────────────────────

app.get("/api/members", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });

  try {
    const snapshot = await firestore.collection("members").orderBy("name").get();
    const members = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        created_at: data.created_at?.toDate?.()?.toISOString() || data.created_at,
        updated_at: data.updated_at?.toDate?.()?.toISOString() || data.updated_at,
      };
    });
    if (!res.headersSent) res.json(members);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.status(500).json({ error: "Failed to fetch members" });
  }
});

app.post("/api/members", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });

  const { name, phone, email, photo, roles, status, notes } = req.body;

  const missingFields: string[] = [];
  if (!name?.trim()) missingFields.push("Name");
  if (!phone?.trim()) missingFields.push("Phone");
  if (missingFields.length > 0) {
    return res.status(400).json({ error: `Missing required fields: ${missingFields.join(", ")}.` });
  }

  try {
    const savedName = toTitleCase(name);
    const docRef = await firestore.collection("members").add({
      name: savedName,
      phone: phone.trim(),
      email: (email || "").trim().toLowerCase(),
      photo: photo || "",
      roles: roles || [],
      status: status || "active",
      notes: notes || "",
      created_at: admin.firestore.FieldValue.serverTimestamp(),
      updated_at: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.status(201).json({
      id: docRef.id,
      name: savedName,
      phone: phone.trim(),
      email: (email || "").trim().toLowerCase(),
      photo: photo || "",
      roles: roles || [],
      status: status || "active",
      notes: notes || "",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to create member" });
  }
});

app.put("/api/members/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });

  const { id } = req.params;
  const { name, phone, email, photo, roles, status, notes } = req.body;

  const missingFields: string[] = [];
  if (!name?.trim()) missingFields.push("Name");
  if (!phone?.trim()) missingFields.push("Phone");
  if (missingFields.length > 0) {
    return res.status(400).json({ error: `Missing required fields: ${missingFields.join(", ")}.` });
  }

  try {
    await firestore.collection("members").doc(id).update({
      name: toTitleCase(name),
      phone: phone.trim(),
      email: (email || "").trim().toLowerCase(),
      photo: photo || "",
      roles: roles || [],
      status: status || "active",
      notes: notes || "",
      updated_at: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.json({ success: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to update member" });
  }
});

app.delete("/api/members/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });

  const { id } = req.params;
  try {
    await firestore.collection("members").doc(id).delete();
    res.json({ success: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to delete member" });
  }
});

// PATCH /api/members/:id/planner-access ── toggle the Plan Lead tag ─────────
app.patch("/api/members/:id/planner-access", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  const { id } = req.params;
  const { plannerAccess } = req.body;
  if (typeof plannerAccess !== "boolean")
    return res.status(400).json({ error: "plannerAccess must be a boolean" });
  try {
    await firestore.collection("members").doc(id).update({
      plannerAccess,
      updated_at: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.json({ success: true });
  } catch (e) {
    console.error("planner-access PATCH:", e);
    res.status(500).json({ error: "Failed to update planner access" });
  }
});

// PATCH /api/members/:id/events-access ── toggle the Event Lead tag ──────────
app.patch("/api/members/:id/events-access", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  const { id } = req.params;
  const { eventsAccess } = req.body;
  if (typeof eventsAccess !== "boolean")
    return res.status(400).json({ error: "eventsAccess must be a boolean" });
  try {
    await firestore.collection("members").doc(id).update({
      eventsAccess,
      updated_at: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.json({ success: true });
  } catch (e) {
    console.error("events-access PATCH:", e);
    res.status(500).json({ error: "Failed to update events access" });
  }
});

// ─── Scheduling ──────────────────────────────────────────────────────────────

app.get("/api/schedules", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  try {
    const snap = await firestore.collection("schedules").orderBy("date", "asc").get();
    const schedules = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    res.json(schedules);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to fetch schedules" });
  }
});

// Strip base64 photo from schedule member objects before writing to Firestore
// (photos are stored in the members collection; re-hydrated on client via memberId)
function stripPhoto(member: any) {
  if (!member) return null;
  const { photo, ...rest } = member;
  return rest;
}

app.post("/api/schedules", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  const { date, serviceType, worshipLeader, backupSingers, musicians, songLineup, notes, eventName, customTeamMembers, assignments } = req.body;
  if (!date) return res.status(400).json({ error: "Date is required." });
  try {
    const docRef = await firestore.collection("schedules").add({
      date,
      serviceType: serviceType || "sunday",
      eventName: eventName || "",
      customTeamMembers: (customTeamMembers || []).map(stripPhoto),
      assignments: (assignments || []).map((a: any) => ({ role: a.role, members: (a.members || []).map(stripPhoto) })),
      worshipLeader: stripPhoto(worshipLeader),
      backupSingers: (backupSingers || []).map(stripPhoto),
      musicians: (musicians || []).map(stripPhoto),
      songLineup: songLineup || { joyful: "", solemn: "" },
      notes: notes || "",
      created_at: admin.firestore.FieldValue.serverTimestamp(),
      updated_at: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Fire-and-forget notification
    const { actorName: aN1 = "Someone", actorPhoto: aP1 = "", actorUserId: aU1 = "" } = req.body;
    const dateLabel1 = new Date(date + "T00:00:00").toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    writeNotification(firestore, {
      type: "new_event",
      message: `${aN1} created a new event`,
      subMessage: `📅 ${eventName || "Event"} — ${dateLabel1}`,
      actorName: aN1, actorPhoto: aP1, actorUserId: aU1,
      targetAudience: "all",
      resourceId: docRef.id,
      resourceType: "event",
      resourceDate: date,
    });

    res.status(201).json({ id: docRef.id, date, serviceType: serviceType || "sunday", eventName: eventName || "", assignments: assignments || [], worshipLeader: worshipLeader || null, backupSingers: backupSingers || [], musicians: musicians || [], songLineup: songLineup || { joyful: "", solemn: "" }, notes: notes || "" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to create schedule" });
  }
});

app.put("/api/schedules/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  const { id } = req.params;
  const { date, serviceType, worshipLeader, backupSingers, musicians, songLineup, notes, eventName, customTeamMembers, assignments } = req.body;
  if (!date) return res.status(400).json({ error: "Date is required." });
  try {
    await firestore.collection("schedules").doc(id).update({
      date,
      serviceType: serviceType || "sunday",
      eventName: eventName || "",
      customTeamMembers: (customTeamMembers || []).map(stripPhoto),
      assignments: (assignments || []).map((a: any) => ({ role: a.role || "", members: (a.members || []).map((m: any) => stripPhoto(m)).filter(Boolean) })),
      worshipLeader: stripPhoto(worshipLeader),
      backupSingers: (backupSingers || []).map(stripPhoto),
      musicians: (musicians || []).map(stripPhoto),
      songLineup: songLineup || { joyful: "", solemn: "" },
      notes: notes || "",
      updated_at: admin.firestore.FieldValue.serverTimestamp(),
    });

    // ── Update is SILENT — no bell, no push. Author sees toast on frontend only.
    // Notifications only fire on create and the manual "Notify Team" button.
    res.json({ success: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to update schedule" });
  }
});

// POST /api/schedules/:id/notify — "Notify Team" manual email (local dev)
app.post("/api/schedules/:id/notify", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  const { id } = req.params;
  try {
    const docSnap = await firestore.collection("schedules").doc(id).get();
    if (!docSnap.exists) return res.status(404).json({ error: "Schedule not found" });
    const ev = docSnap.data() as any;

    // 24-hour cooldown guard
    const lastNotified = ev.lastNotifiedAt?.toDate?.() as Date | undefined;
    if (lastNotified) {
      const hoursSince = (Date.now() - lastNotified.getTime()) / 3_600_000;
      if (hoursSince < 24) {
        const at = lastNotified.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit", hour12: true });
        return res.status(429).json({ error: `Team was already notified today at ${at}. Please wait 24 hours before notifying again.` });
      }
    }

    // Record timestamp to enforce cooldown
    await firestore.collection("schedules").doc(id).update({
      lastNotifiedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Note: actual email sending happens via Netlify in production.
    // In local dev we skip SMTP but still update cooldown + write notification.
    const { actorName = "Someone" } = req.body;
    const dateLabel = new Date((ev.date as string) + "T00:00:00").toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    writeNotification(firestore, {
      type: "updated_event",
      message: `${actorName} notified the team`,
      subMessage: `📅 ${ev.eventName || "Event"} — ${dateLabel}`,
      actorName, actorPhoto: "", actorUserId: "",
      targetAudience: "all",
      resourceId: id,
      resourceType: "event",
      resourceDate: ev.date,
    });

    res.json({ success: true });
  } catch (error) {
    console.error("[notify]", error);
    res.status(500).json({ error: "Failed to send notification" });
  }
});

app.delete("/api/schedules/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  const { id } = req.params;
  try {
    await firestore.collection("schedules").doc(id).delete();
    res.json({ success: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to delete schedule" });
  }
});


// ─── Auth API ────────────────────────────────────────────────────────────────
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "jayfullsnackdev@gmail.com";

// Managing the team is for admins only
app.use(["/api/auth/approve", "/api/auth/pending", "/api/auth/users", "/api/auth/revoke", "/api/auth/revoke-pending", "/api/auth/update-role", "/api/welcome-blast"], async (req, res, next) => {
  if ((await caller(req))?.isAdmin) return next();
  return res.status(403).json(req.method === "GET" ? [] : { error: "Admins only. Please reload and sign in again." });
});

app.get("/api/auth/check", async (req, res) => {
  const email = req.query.email as string;
  if (!email) return res.status(400).json({ error: "Missing email" });
  if (email === ADMIN_EMAIL) return res.json({ approved: true, role: "admin" });
  const firestore = getDb();
  if (!firestore) return res.json({ approved: false });
  try {
    const doc = await firestore.collection("approved_users").doc(email).get();
    if (doc.exists) return res.json({ approved: true, role: doc.data()?.role ?? "member" });
    return res.json({ approved: false });
  } catch { return res.json({ approved: false }); }
});

app.post("/api/auth/approve", async (req, res) => {
  const { email, role = "member" } = req.body;
  if (!email) return res.status(400).json({ error: "Missing email" });
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  await firestore.collection("approved_users").doc(email).set({ email, role, approvedAt: new Date().toISOString() });
  await firestore.collection("pending_users").doc(email).delete().catch(() => { });
  return res.json({ success: true });
});

app.post("/api/auth/request", async (req, res) => {
  const { name = "", photo = "" } = req.body;
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  // Only for the account that is signed in, never an address typed into the request
  const email = await signedInEmail(req);
  if (!email) return res.status(401).json({ error: "Please sign in" });

  // Already approved — skip everything
  const existing = await firestore.collection("approved_users").doc(email).get();
  if (existing.exists) return res.json({ skipped: true });

  // Already pending — silently update (name/photo may have changed) but DON'T
  // fire another notification. This stops spam when the user taps sign-in
  // multiple times or refreshes the login page.
  const pendingDoc = await firestore.collection("pending_users").doc(email).get();
  const alreadyPending = pendingDoc.exists;

  await firestore.collection("pending_users").doc(email).set({
    email, name, photo, requestedAt: new Date().toISOString(),
  });

  if (!alreadyPending) {
    // Only notify admin on the FIRST request from this email
    writeNotification(firestore, {
      type: "access_request",
      message: "New access request",
      subMessage: `${name || email} is requesting access to WorshipFlow`,
      actorName: name || email,
      actorPhoto: photo,
      targetAudience: "admin_only",
    });
  }

  return res.json({ success: true });
});

app.get("/api/auth/pending", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json([]);
  const snap = await firestore.collection("pending_users").orderBy("requestedAt", "desc").get();
  return res.json(snap.docs.map(d => d.data()));
});

app.get("/api/auth/users", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json([]);
  const snap = await firestore.collection("approved_users").get();
  return res.json(snap.docs.map(d => d.data()));
});

app.delete("/api/auth/revoke", async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "Missing email" });
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  await firestore.collection("approved_users").doc(email).delete();
  return res.json({ success: true });
});

app.delete("/api/auth/revoke-pending", async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "Missing email" });
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  await firestore.collection("pending_users").doc(email).delete();
  return res.json({ success: true });
});

// NEW: Change the role of an already-approved user
app.put("/api/auth/update-role", async (req, res) => {
  const { email, role } = req.body;
  if (!email || !role) return res.status(400).json({ error: "Missing email or role" });
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  try {
    await firestore.collection("approved_users").doc(email).update({ role });
    return res.json({ success: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Failed to update role" });
  }
});


// ── TEAM NOTES ───────────────────────────────────────────────────────────────

// GET /api/notes — fetch all notes ordered by newest first
app.get("/api/notes", async (_req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json([]);
  try {
    const snap = await firestore.collection("team_notes").orderBy("createdAt", "desc").get();
    if (res.headersSent) return; // timeout already responded
    const notes = snap.docs.map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(), updatedAt: d.data().updatedAt?.toDate?.()?.toISOString() ?? null }));
    res.json(notes);
  } catch (e) { if (!res.headersSent) res.status(500).json({ error: "Failed to fetch notes" }); }
});

// POST /api/notes — create a new note
app.post("/api/notes", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { authorId, authorName, authorPhoto, type, content, imageData, videoData } = req.body;
  if (!authorId || !content?.trim()) return res.status(400).json({ error: "Missing required fields" });
  try {
    const ref = await firestore.collection("team_notes").add({
      authorId, authorName: authorName || "Unknown", authorPhoto: authorPhoto || "",
      type: type || "general", content: content.trim(),
      imageData: imageData || null,
      videoData: videoData || null,
      reactions: {},
      resolved: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      // updatedAt intentionally NOT set on create — only set on actual edits
      // so the NoteCard '(edited)' label is accurate
      updatedAt: null,
      deletedAt: null,
    });

    // Notify all team members that a new note was posted
    const typeLabel = type === "bug" ? "🐞 Bug" : type === "feature" ? "💡 Feature" : "📝 Note";
    writeNotification(firestore, {
      type: "team_note",
      message: `${authorName || "Someone"} posted a ${typeLabel}`,
      subMessage: content.trim().slice(0, 80) + (content.trim().length > 80 ? "…" : ""),
      actorName: authorName || "Unknown",
      actorPhoto: authorPhoto || "",
      actorUserId: authorId,
      targetAudience: "all",
    });

    res.status(201).json({ id: ref.id });
  } catch (e) { res.status(500).json({ error: "Failed to create note" }); }
});


// PUT /api/notes/:id — edit note (author only)
app.put("/api/notes/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { authorId, content, type, imageData } = req.body;
  if (!authorId || !content?.trim()) return res.status(400).json({ error: "Missing required fields" });
  try {
    const doc = await firestore.collection("team_notes").doc(req.params.id).get();
    if (!doc.exists) return res.status(404).json({ error: "Note not found" });
    if (doc.data()?.authorId !== authorId) return res.status(403).json({ error: "Not your note" });
    await firestore.collection("team_notes").doc(req.params.id).update({
      content: content.trim(), type: type || "general",
      imageData: imageData ?? doc.data()?.imageData ?? null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to update note" }); }
});

// DELETE /api/notes/:id — delete note (author only)
app.delete("/api/notes/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { authorId } = req.body;
  if (!authorId) return res.status(400).json({ error: "Missing authorId" });
  try {
    const doc = await firestore.collection("team_notes").doc(req.params.id).get();
    if (!doc.exists) return res.status(404).json({ error: "Note not found" });
    if (doc.data()?.authorId !== authorId) return res.status(403).json({ error: "Not your note" });
    await firestore.collection("team_notes").doc(req.params.id).delete();
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to delete note" }); }
});

// PATCH /api/notes/:id/react — toggle an emoji reaction
app.patch("/api/notes/:id/react", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { userId, emoji } = req.body;
  if (!userId || !emoji) return res.status(400).json({ error: "Missing userId or emoji" });
  try {
    const ref = firestore.collection("team_notes").doc(req.params.id);
    const doc = await ref.get();
    if (!doc.exists) return res.status(404).json({ error: "Note not found" });
    const reactions = doc.data()?.reactions || {};
    const users: string[] = reactions[emoji] || [];
    const already = users.includes(userId);
    reactions[emoji] = already ? users.filter((u: string) => u !== userId) : [...users, userId];
    await ref.update({ reactions });
    res.json({ success: true, reactions });
  } catch (e) { res.status(500).json({ error: "Failed to react" }); }
});

// PATCH /api/notes/:id/resolve — mark/unmark resolved (author or admin)
app.patch("/api/notes/:id/resolve", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { userId, resolved } = req.body;
  if (!userId) return res.status(400).json({ error: "Missing userId" });
  try {
    const ref = firestore.collection("team_notes").doc(req.params.id);
    const doc = await ref.get();
    if (!doc.exists) return res.status(404).json({ error: "Note not found" });
    // Allow author or admin-role users (role check is frontend-enforced for now)
    await ref.update({ resolved: !!resolved, resolvedBy: resolved ? userId : null });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to resolve" }); }
});

// PATCH /api/notes/:id/retype — admin/leader/qa can reclassify note type
app.patch("/api/notes/:id/retype", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { userRole, newType } = req.body;
  const isPrivileged = userRole === "admin" || userRole === "leader" || userRole === "qa_specialist";
  if (!isPrivileged) return res.status(403).json({ error: "Only admins can reclassify notes" });
  if (!["bug", "feature", "general"].includes(newType)) return res.status(400).json({ error: "Invalid note type" });
  try {
    const ref = firestore.collection("team_notes").doc(req.params.id);
    const doc = await ref.get();
    if (!doc.exists) return res.status(404).json({ error: "Note not found" });
    await ref.update({ type: newType });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to reclassify note" }); }
});

// Stored in users/{userId}/personalNotes subcollection — structurally private.

// GET /api/personal-notes?userId=...
app.get("/api/personal-notes", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const userId = req.query.userId as string;
  if (!userId) return res.status(400).json({ error: "userId required" });
  try {
    const snap = await firestore.collection("users").doc(userId)
      .collection("personalNotes").orderBy("createdAt", "desc").limit(200).get();
    const notes = snap.docs.filter(d => !d.data().deletedAt).map(d => ({ id: d.id, ...d.data() }));
    res.json(notes);
  } catch (e) { res.status(500).json({ error: "Failed to fetch personal notes" }); }
});

// POST /api/personal-notes
app.post("/api/personal-notes", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { userId, title, body: noteBody, category } = req.body;
  if (!userId || !title || !noteBody) return res.status(400).json({ error: "Missing fields" });
  try {
    const ref = await firestore.collection("users").doc(userId)
      .collection("personalNotes").add({
        title, body: noteBody,
        category: category || "personal",
        pinned: false,
        createdAt: new Date().toISOString(),
      });
    res.status(200).json({ id: ref.id });
  } catch (e) { res.status(500).json({ error: "Failed to create personal note" }); }
});

// PUT /api/personal-notes/:id
app.put("/api/personal-notes/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { userId, title, body: noteBody, category } = req.body;
  if (!userId || !title || !noteBody) return res.status(400).json({ error: "Missing fields" });
  try {
    await firestore.collection("users").doc(userId)
      .collection("personalNotes").doc(req.params.id)
      .update({ title, body: noteBody, category: category || "personal", updatedAt: new Date().toISOString() });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to update personal note" }); }
});

// DELETE /api/personal-notes/:id
app.delete("/api/personal-notes/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: "userId required" });
  try {
    await firestore.collection("users").doc(userId)
      .collection("personalNotes").doc(req.params.id).delete();
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to delete personal note" }); }
});

// PATCH /api/personal-notes/:id/pin
app.patch("/api/personal-notes/:id/pin", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { userId, pinned } = req.body;
  if (!userId) return res.status(400).json({ error: "userId required" });
  try {
    await firestore.collection("users").doc(userId)
      .collection("personalNotes").doc(req.params.id)
      .update({ pinned: !!pinned });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to pin/unpin personal note" }); }
});

// ── TEAM NOTES (meeting recaps) ───────────────────────────────────────────────

// GET /api/team-notes
app.get("/api/team-notes", async (_req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    const snap = await firestore.collection("teamNotes").orderBy("createdAt", "desc").limit(100).get();
    const notes = snap.docs.filter(d => !d.data().deletedAt).map(d => ({ id: d.id, ...d.data() }));
    res.json(notes);
  } catch (e) { res.status(500).json({ error: "Failed to fetch team notes" }); }
});

// POST /api/team-notes
app.post("/api/team-notes", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { authorId, authorName, authorPhoto, title, body: noteBody, category } = req.body;
  if (!authorId || !title || !noteBody) return res.status(400).json({ error: "Missing fields" });
  try {
    const ref = await firestore.collection("teamNotes").add({
      authorId, authorName: authorName || "Unknown", authorPhoto: authorPhoto || "",
      title, body: noteBody, category: category || "general",
      pinned: false, createdAt: new Date().toISOString(),
    });
    res.status(200).json({ id: ref.id });
  } catch (e) { res.status(500).json({ error: "Failed to create team note" }); }
});

// PUT /api/team-notes/:id
app.put("/api/team-notes/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { title, body: noteBody, category } = req.body;
  if (!title || !noteBody) return res.status(400).json({ error: "Missing fields" });
  try {
    await firestore.collection("teamNotes").doc(req.params.id)
      .update({ title, body: noteBody, category: category || "general", updatedAt: new Date().toISOString() });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to update team note" }); }
});

// DELETE /api/team-notes/:id
app.delete("/api/team-notes/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    await firestore.collection("teamNotes").doc(req.params.id).delete();
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to delete team note" }); }
});

// PATCH /api/team-notes/:id/pin
app.patch("/api/team-notes/:id/pin", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { pinned } = req.body;
  try {
    await firestore.collection("teamNotes").doc(req.params.id).update({ pinned: !!pinned });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to pin/unpin team note" }); }
});

// PATCH /api/team-notes/:id/like
app.patch("/api/team-notes/:id/like", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { userId, liked } = req.body;
  if (!userId) return res.status(400).json({ error: "userId required" });
  try {
    const admin = await import("firebase-admin");
    const update = liked
      ? { likes: admin.firestore.FieldValue.arrayUnion(userId) }
      : { likes: admin.firestore.FieldValue.arrayRemove(userId) };
    await firestore.collection("teamNotes").doc(req.params.id).update(update);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to update like" }); }
});

app.post("/api/ocr", async (req, res) => {
  try {
    const { base64Data, mimeType, type } = req.body;
    if (!base64Data || !mimeType || !type) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    if (!process.env.GEMINI_API_KEY) {
      console.error("OCR Error: GEMINI_API_KEY is not configured");
      return res.status(500).json({ error: "OCR service is not configured (missing API key)" });
    }

    // Validate base64 size — Gemini inline data limit is ~20MB decoded.
    // base64 is ~4/3 of original, so 15MB base64 ≈ 11MB image (safe limit).
    const base64SizeMB = (base64Data.length * 3) / 4 / 1024 / 1024;
    if (base64SizeMB > 15) {
      return res.status(413).json({ error: "Image is too large. Please use a smaller or more compressed image (max ~11 MB)." });
    }

    // Use the correct prompt depending on content type
    const preachingPrompt = `You are a precise sermon document transcriber. Extract ALL visible text from this image EXACTLY as it appears, preserving:\n- Every section heading (e.g. "Introduction:", "Key Points:", "Conclusion:")\n- Every scripture reference and Bible verse\n- Every bullet point, note, or outline item\n- Every annotation, emphasis, or formatting cue\n- Empty lines between sections for spacing\n\nRules:\n- Do NOT skip any visible text.\n- Do NOT add, invent, or summarize anything.\n- Do NOT use Markdown formatting (no **, no ##, no bullets unless they appear in the original).\n- Output ONLY the plain text transcription, nothing else.`;

    const musicPrompt = `You are a precise music document transcriber. Transcribe ALL visible text from this image EXACTLY as it appears, preserving:\n- Every section label (e.g. "Verse:", "Chorus:", "Bridge:", "Pre Chorus:", etc.)\n- Every tag or annotation (e.g. "//JOYFUL", "(3x)", "(Jesus...)")\n- Every song title or header at the top\n- Every chord or lyric line, in the correct order\n- Empty lines between sections for spacing\n\nRules:\n- Do NOT skip any line of text you can see.\n- Do NOT add, invent, or summarize anything.\n- Do NOT use Markdown formatting (no **, no ##, no bullets).\n- Output ONLY the plain text transcription, nothing else.`;

    const schedulePrompt = `You are a precise church ministry schedule analyzer. Analyze this image showing a church ministry roster or wall schedule (either a Sunday Ministry Schedule table, a Mid-week Ministry Schedule table, or a Worship Leaders & Backup Singers schedule).

Extract EVERY scheduled cell/entry across ALL dates and ALL ministry rows visible in the image.

Allowed "category" values:
- "worship_leader" (Worship Leaders & Backup Singers)
- "preacher" (PREACHER row)
- "reminder" (REMINDER row)
- "ushers" (USHERS row — multiple names)
- "childrens_teachers" (CHILDREN'S MINISTRY TEACHERS row — multiple names)
- "childrens_food_prep" (CHILDREN'S MINISTRY FOOD PREP row — multiple names)
- "youth_facilitator" (YOUTH FELLOWSHIP FACILITATOR row)
- "discipleship_teacher" (DISCIPLESHIP TEACHER row)
- "prayer_leader" (PRAYER LEADER row — Mid-week)
- "cleaners" (CLEANERS row — group name like Mothers, Fathers, Gentlemen, Young Gentlemen, Young Ladies, Ladies)
- "dishwashers" (DISHWASHERS row — group name like Ladies, Mothers, Fathers, Gentlemen, Young Gentlemen, Young Ladies)

Rules:
1. Detect whether the schedule is "sunday" or "midweek" from the title ("SUNDAY" vs "MID-WEEK") or day of week, and set "preacherServiceType" to "sunday" or "midweek".
2. All dates without an explicit year on the chart (e.g. NOV / DEC) MUST use year 2026. Formulate ISO date "YYYY-MM-DD" (e.g. "2026-11-01").
3. For single-person or fellowship-group rows, set "worshipLeader" to the properly capitalized name/group. Whenever you see "Mheljun", "Meljun", "Meljhun", or "Mhel jun", always output "Jay".
4. For multi-person rows (ushers, childrens_teachers, childrens_food_prep), put all names in "assignedMembers" (e.g. ["Joy", "Anthony", "Verlie", "Bernie", "Mila"]) and omit "worshipLeader".
5. For worship_leader rows, put the leader in "worshipLeader" and backups in "backupSingers".
6. Keep JSON compact: omit "month", and omit "assignedMembers" or "backupSingers" when empty.

Return ONLY a valid JSON array with NO markdown fences, NO backticks, NO extra text:
[
  {"date":"2026-11-01","category":"preacher","preacherServiceType":"sunday","worshipLeader":"Pastor"},
  {"date":"2026-11-01","category":"ushers","preacherServiceType":"sunday","assignedMembers":["Joy","Anthony","Verlie","Bernie","Mila"]}
]`;

    let prompt = musicPrompt;
    if (type === "preaching") prompt = preachingPrompt;
    if (type === "worship_leader_schedule") prompt = schedulePrompt;

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const modelsToTry = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.8-flash"];
    let response: any = null;
    let lastErr: any = null;

    for (const modelName of modelsToTry) {
      try {
        response = await ai.models.generateContent({
          model: modelName,
          ...(type === "worship_leader_schedule"
            ? { config: { responseMimeType: "application/json" } }
            : {}),
          contents: [
            {
              role: "user",
              parts: [
                { inlineData: { data: base64Data, mimeType } },
                { text: prompt },
              ],
            },
          ],
        });
        break;
      } catch (err: any) {
        lastErr = err;
        const msg = String(err?.message || err);
        const isTransient =
          msg.includes("503") ||
          msg.includes("UNAVAILABLE") ||
          msg.includes("high demand") ||
          msg.includes("429") ||
          msg.includes("404") ||
          msg.includes("NOT_FOUND");
        console.warn(`[OCR] Model ${modelName} failed (${isTransient ? "retrying fallback" : "fatal"}):`, msg.slice(0, 120));
        if (!isTransient) throw err;
      }
    }
    if (!response) throw lastErr || new Error("All AI OCR models are currently busy. Please try again.");

    // In @google/genai v1.x, response.text throws when candidates are empty or
    // content is safety-filtered. Safely extract from candidates with a fallback.
    let rawText = "";
    try {
      rawText =
        response.candidates?.[0]?.content?.parts
          ?.filter((p: any) => typeof p.text === "string")
          ?.map((p: any) => p.text as string)
          ?.join("") ?? "";
      // Fallback: try the convenience accessor
      if (!rawText) {
        try { rawText = (response as any).text ?? ""; } catch { /* safety-filtered */ }
      }
    } catch {
      // response.text threw — no usable text in this response
    }

    // If Gemini returned nothing at all, surface a helpful error
    if (!rawText.trim()) {
      const finishReason = response.candidates?.[0]?.finishReason ?? "UNKNOWN";
      if (finishReason === "SAFETY") {
        return res.status(422).json({ error: "Image was blocked by safety filters. Please use a different image." });
      }
      return res.status(422).json({ error: "No text could be extracted from this image. Try a clearer or higher-resolution photo." });
    }

    const cleanText = rawText.replace(/\*\*/g, "");
    res.json({ text: cleanText });
  } catch (error: any) {
    console.error("OCR Error:", error?.message ?? error);
    const msg: string = error?.message ?? "";
    if (msg.includes("quota") || msg.includes("RESOURCE_EXHAUSTED")) {
      return res.status(429).json({ error: "AI quota exceeded. Please try again later." });
    }
    if (msg.includes("PERMISSION_DENIED") || msg.includes("ACCESS_DENIED") || msg.includes("403")) {
      return res.status(403).json({
        error: "Gemini API key permission denied (403). Please update GEMINI_API_KEY in your .env file with an active Google AI Studio key.",
      });
    }
    if (msg.includes("API key") || msg.includes("INVALID_ARGUMENT")) {
      return res.status(500).json({ error: "OCR service configuration error. Contact the administrator." });
    }
    res.status(500).json({ error: msg || "Failed to extract text from image" });
  }
});

// ── PLAYGROUND TRELLO ───────────────────────────────────────────────────────

// POST /api/planner/upload  — supports base64 JSON or multipart form-data
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
app.post("/api/planner/upload", upload.single("file"), async (req, res) => {
  try {
    getDb();
    if (admin.apps.length === 0) return res.status(503).json({ error: "Storage unavailable" });
    const bucket = admin.storage().bucket();
    const { v4: uuidv4 } = await import("uuid") as any;
    const id = uuidv4 ? uuidv4() : Date.now().toString();

    // Support both base64 JSON body (Netlify-compatible) and multipart/form-data (legacy)
    let buffer: Buffer;
    let originalName: string;
    let mimeType: string;
    let cardId: string;

    if (req.body?.base64) {
      // New: base64 JSON payload
      buffer = Buffer.from(req.body.base64, "base64");
      originalName = req.body.name || "file";
      mimeType = req.body.contentType || "application/octet-stream";
      cardId = req.body.cardId || "unknown";
    } else if (req.file) {
      // Legacy: multipart/form-data
      buffer = req.file.buffer;
      originalName = req.file.originalname;
      mimeType = req.file.mimetype;
      cardId = req.body.cardId || "unknown";
    } else {
      return res.status(400).json({ error: "No file data" });
    }

    const destPath = `planner/attachments/${cardId}/${id}_${originalName}`;
    const file = bucket.file(destPath);
    await file.save(buffer, { metadata: { contentType: mimeType } });
    await file.makePublic();
    const url = `https://storage.googleapis.com/${bucket.name}/${destPath}`;
    res.json({ url, name: originalName, type: mimeType });
  } catch (e: any) {
    console.error("Upload error:", e?.message);
    res.status(500).json({ error: "Upload failed: " + (e?.message ?? "unknown") });
  }
});

// GET /api/planner/boards  (add ?archived=true to get archived boards)
app.get("/api/planner/boards", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    const s = await firestore.collection("pg_boards").orderBy("createdAt", "desc").get();
    if (res.headersSent) return;
    const showArchived = req.query.archived === 'true';
    const docs = s.docs
      .map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? null } as any))
      .filter((b: any) => showArchived ? !!b.archived : !b.archived);
    res.json(docs);
  } catch (e: any) { if (!res.headersSent) res.status(500).json({ error: "Failed" }); }
});

// GET /api/planner/boards/archived — kept for backwards compat, delegates to query param
app.get("/api/planner/boards/archived", async (_req, res) => {
  res.redirect('/api/planner/boards?archived=true');
});

// POST /api/planner/boards
app.post("/api/planner/boards", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { title, color = "#6366f1", description = "", createdBy } = req.body;
  if (!title?.trim()) return res.status(400).json({ error: "Title required" });
  try {
    const r = await firestore.collection("pg_boards").add({
      title: title.trim(), color, description, archived: false, customFieldDefs: [],
      ...(createdBy ? { createdBy } : {}),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.status(201).json({ id: r.id });
  } catch { res.status(500).json({ error: "Failed" }); }
});

// PUT /api/planner/boards/:id  — update (title, color, description, archived, customFieldDefs)
app.put("/api/planner/boards/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { title, color, description, archived, customFieldDefs } = req.body;
  const patch: Record<string, any> = {};
  if (title !== undefined) patch.title = title;
  if (color !== undefined) patch.color = color;
  if (description !== undefined) patch.description = description;
  if (archived !== undefined) patch.archived = archived;
  if (customFieldDefs !== undefined) patch.customFieldDefs = customFieldDefs;
  try {
    await firestore.collection("pg_boards").doc(req.params.id).set(patch, { merge: true });
    res.json({ success: true });
  } catch (e: any) {
    console.error("[PUT board] Firestore error:", e?.message ?? e);
    res.status(500).json({ error: "Failed", detail: e?.message });
  }
});

// DELETE /api/planner/boards/:id  — cascade-delete lists + cards
app.delete("/api/planner/boards/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const bid = req.params.id;
  try {
    const [ls, cs] = await Promise.all([
      firestore.collection("pg_lists").where("boardId", "==", bid).get(),
      firestore.collection("pg_cards").where("boardId", "==", bid).get(),
    ]);
    const batch = firestore.batch();
    ls.docs.forEach(d => batch.delete(d.ref));
    cs.docs.forEach(d => batch.delete(d.ref));
    batch.delete(firestore.collection("pg_boards").doc(bid));
    await batch.commit();
    res.json({ success: true });
  } catch { res.status(500).json({ error: "Failed" }); }
});

// GET /api/planner/boards/:id/lists
app.get("/api/planner/boards/:id/lists", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const includeArchived = req.query.includeArchived === "true";
  try {
    const s = await firestore.collection("pg_lists").where("boardId", "==", req.params.id).get();
    const docs = s.docs
      .map(d => ({ id: d.id, ...d.data() } as any))
      .filter((d: any) => includeArchived || !d.archived)
      .sort((a: any, b: any) => a.pos - b.pos);
    res.json(docs);
  } catch { res.status(500).json({ error: "Failed" }); }
});

// POST /api/planner/boards/:id/lists
app.post("/api/planner/boards/:id/lists", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const bid = req.params.id;
  const { title } = req.body;
  if (!title?.trim()) return res.status(400).json({ error: "Title required" });
  try {
    const ex = await firestore.collection("pg_lists").where("boardId", "==", bid).get();
    const maxPos = ex.docs.reduce((m, d) => Math.max(m, (d.data().pos ?? 0)), 0);
    const r = await firestore.collection("pg_lists").add({
      boardId: bid, title: title.trim(), pos: maxPos + 16384, archived: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.status(201).json({ id: r.id });
  } catch { res.status(500).json({ error: "Failed" }); }
});

// PUT /api/planner/lists/:id
app.put("/api/planner/lists/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { title, archived, pos } = req.body;
  const patch: Record<string, any> = {};
  if (title !== undefined) patch.title = title;
  if (archived !== undefined) patch.archived = archived;
  if (pos !== undefined) patch.pos = pos;
  try {
    await firestore.collection("pg_lists").doc(req.params.id).set(patch, { merge: true });
    res.json({ success: true });
  } catch (e: any) {
    console.error("[PUT list] Firestore error:", e?.message ?? e);
    res.status(500).json({ error: "Failed", detail: e?.message });
  }
});

// DELETE /api/planner/lists/:id  — cascade-delete cards in this list
app.delete("/api/planner/lists/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const lid = req.params.id;
  try {
    const cs = await firestore.collection("pg_cards").where("listId", "==", lid).get();
    const batch = firestore.batch();
    cs.docs.forEach(d => batch.delete(d.ref));
    batch.delete(firestore.collection("pg_lists").doc(lid));
    await batch.commit();
    res.json({ success: true });
  } catch { res.status(500).json({ error: "Failed" }); }
});

// GET /api/planner/boards/:id/cards  (add ?archived=true to get archived cards)
app.get("/api/planner/boards/:id/cards", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    const showArchived = req.query.archived === 'true';
    const s = await firestore.collection("pg_cards").where("boardId", "==", req.params.id).get();
    const docs = s.docs
      .map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? null } as any))
      .filter((d: any) => showArchived ? !!d.archived : !d.archived)
      .sort((a: any, b: any) => showArchived ? 0 : a.pos - b.pos);
    res.json(docs);
  } catch { res.status(500).json({ error: "Failed" }); }
});

// GET /api/planner/boards/:id/cards/archived
app.get("/api/planner/boards/:id/cards/archived", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    const s = await firestore.collection("pg_cards").where("boardId", "==", req.params.id).get();
    const docs = s.docs
      .map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? null } as any))
      .filter((d: any) => !!d.archived);
    res.json(docs);
  } catch { res.status(500).json({ error: "Failed" }); }
});

// POST /api/planner/cards
app.post("/api/planner/cards", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { boardId, listId, title, createdBy } = req.body;
  if (!boardId || !listId || !title?.trim()) return res.status(400).json({ error: "boardId, listId, title required" });
  try {
    const ex = await firestore.collection("pg_cards").where("listId", "==", listId).get();
    const maxPos = ex.docs.reduce((m, d) => Math.max(m, (d.data().pos ?? 0)), 0);
    const r = await firestore.collection("pg_cards").add({
      boardId, listId, title: title.trim(), description: "", pos: maxPos + 16384,
      members: [], labels: [], dueDate: null, checklists: [], customFields: {},
      archived: false,
      ...(createdBy ? { createdBy } : {}),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.status(201).json({ id: r.id });
  } catch { res.status(500).json({ error: "Failed" }); }
});

// GET /api/planner/cards/:id
app.get("/api/planner/cards/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    const d = await firestore.collection("pg_cards").doc(req.params.id).get();
    if (res.headersSent) return;
    return d.exists ? res.json({ id: d.id, ...d.data() }) : res.status(404).json({ error: "Not found" });
  } catch (e) { if (!res.headersSent) res.status(500).json({ error: "Failed" }); }
});

// PUT /api/planner/cards/:id  — partial update
app.put("/api/planner/cards/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { title, description, members, labels, dueDate, startDate, dueTime, reminder, checklists, customFields, archived, listId, pos, completed, attachments } = req.body;
  const patch: Record<string, any> = { updatedAt: admin.firestore.FieldValue.serverTimestamp() };
  if (title !== undefined) patch.title = title;
  if (description !== undefined) patch.description = description;
  if (members !== undefined) patch.members = members;
  if (labels !== undefined) patch.labels = labels;
  if (dueDate !== undefined) patch.dueDate = dueDate;
  if (startDate !== undefined) patch.startDate = startDate;
  if (dueTime !== undefined) patch.dueTime = dueTime;
  if (reminder !== undefined) patch.reminder = reminder;
  if (checklists !== undefined) patch.checklists = checklists;
  if (customFields !== undefined) patch.customFields = customFields;
  if (archived !== undefined) patch.archived = archived;
  if (listId !== undefined) patch.listId = listId;
  if (pos !== undefined) patch.pos = pos;
  if (completed !== undefined) patch.completed = completed;
  if (attachments !== undefined) patch.attachments = attachments;
  try {
    // Use set+merge so missing fields (e.g. 'attachments' on older cards) don't throw
    await firestore.collection("pg_cards").doc(req.params.id).set(patch, { merge: true });
    if (res.headersSent) return;
    res.json({ success: true });
  } catch (e: any) {
    console.error("[PUT card] Firestore error:", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed", detail: e?.message });
  }
});

// DELETE /api/planner/cards/:id
app.delete("/api/planner/cards/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    await firestore.collection("pg_cards").doc(req.params.id).delete();
    if (res.headersSent) return;
    res.json({ success: true });
  } catch (e) { if (!res.headersSent) res.status(500).json({ error: "Failed" }); }
});

// PATCH /api/planner/cards/:id/move  — fractional-index repositioning
app.patch("/api/planner/cards/:id/move", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const cid = req.params.id;
  const { boardId, listId, position } = req.body;
  try {
    const s = await firestore.collection("pg_cards").where("listId", "==", listId).get();
    const cards = s.docs
      .filter(d => d.id !== cid && !d.data().archived)
      .sort((a, b) => a.data().pos - b.data().pos);
    let newPos: number;
    if (position === "top" || cards.length === 0) {
      newPos = (cards[0]?.data().pos ?? 16384) / 2;
    } else if (position === "bottom") {
      newPos = (cards[cards.length - 1]?.data().pos ?? 0) + 16384;
    } else {
      const idx = Math.max(0, Math.min(Number(position) - 1, cards.length));
      if (idx === 0) newPos = (cards[0]?.data().pos ?? 16384) / 2;
      else if (idx >= cards.length) newPos = (cards[cards.length - 1]?.data().pos ?? 0) + 16384;
      else newPos = (cards[idx - 1].data().pos + cards[idx].data().pos) / 2;
    }
    await firestore.collection("pg_cards").doc(cid).set({
      listId, boardId, pos: newPos,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    res.json({ success: true, pos: newPos });
  } catch (e: any) {
    console.error("[PATCH card/move] Firestore error:", e?.message ?? e);
    res.status(500).json({ error: "Failed to move" });
  }
});

// ── PLAYGROUND COMMENTS ─────────────────────────────────────────────────────

// GET /api/planner/cards/:id/comments
app.get("/api/planner/cards/:id/comments", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    const s = await firestore.collection("pg_cards").doc(req.params.id)
      .collection("comments").orderBy("createdAt", "asc").get();
    if (res.headersSent) return;
    res.json(s.docs.map(d => ({
      id: d.id, ...d.data(),
      createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
    })));
  } catch (e) { if (!res.headersSent) res.status(500).json({ error: "Failed" }); }
});

// POST /api/planner/cards/:id/comments
app.post("/api/planner/cards/:id/comments", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { authorName, authorPhoto, text, attachments } = req.body;
  if (!text?.trim() && (!attachments || attachments.length === 0)) return res.status(400).json({ error: "text or attachment required" });
  try {
    const ref = await firestore.collection("pg_cards").doc(req.params.id)
      .collection("comments").add({
        authorName: authorName || "Unknown",
        authorPhoto: authorPhoto || "",
        text: text?.trim() || "",
        attachments: attachments || [],
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    // Write activity entry non-blocking so it doesn't delay or double-respond
    firestore.collection("pg_cards").doc(req.params.id)
      .collection("activity").add({
        type: "comment",
        actorName: authorName || "Unknown",
        actorPhoto: authorPhoto || "",
        text: text?.trim() ? `commented: "${text.trim().slice(0, 60)}${text.trim().length > 60 ? "\u2026" : ""}"` : "added an attachment",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      }).catch(() => {});
    if (res.headersSent) return;
    res.status(201).json({ id: ref.id });
  } catch (e) { if (!res.headersSent) res.status(500).json({ error: "Failed" }); }
});

// DELETE /api/planner/cards/:id/comments/:cid
app.delete("/api/planner/cards/:id/comments/:cid", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    await firestore.collection("pg_cards").doc(req.params.id)
      .collection("comments").doc(req.params.cid).delete();
    if (res.headersSent) return;
    res.json({ success: true });
  } catch (e) { if (!res.headersSent) res.status(500).json({ error: "Failed" }); }
});

// PATCH /api/planner/cards/:id/comments/:cid/reactions
// Body: { emoji: string, userName: string }  — toggles user on/off for that emoji
app.patch("/api/planner/cards/:id/comments/:cid/reactions", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { emoji, userName } = req.body;
  if (!emoji || !userName) return res.status(400).json({ error: "emoji and userName required" });
  try {
    const ref = firestore.collection("pg_cards").doc(req.params.id)
      .collection("comments").doc(req.params.cid);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Comment not found" });
    const reactions: Record<string, string[]> = snap.data()?.reactions ?? {};
    const users = reactions[emoji] ?? [];
    const already = users.includes(userName);
    reactions[emoji] = already
      ? users.filter(u => u !== userName)     // un-react
      : [...users, userName];                 // react
    if (reactions[emoji].length === 0) delete reactions[emoji];
    await ref.update({ reactions });
    if (res.headersSent) return;
    res.json({ reactions });
  } catch (e) { if (!res.headersSent) res.status(500).json({ error: "Failed" }); }
});

// ── PLAYGROUND ACTIVITY ─────────────────────────────────────────────────────

// GET /api/planner/cards/:id/activity
app.get("/api/planner/cards/:id/activity", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    const s = await firestore.collection("pg_cards").doc(req.params.id)
      .collection("activity").orderBy("createdAt", "desc").limit(50).get();
    if (res.headersSent) return;
    res.json(s.docs.map(d => ({
      id: d.id, ...d.data(),
      createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
    })));
  } catch (e) { if (!res.headersSent) res.status(500).json({ error: "Failed" }); }
});

// POST /api/planner/cards/:id/activity  — write an activity entry
app.post("/api/planner/cards/:id/activity", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { type, actorName, actorPhoto, text } = req.body;
  try {
    await firestore.collection("pg_cards").doc(req.params.id)
      .collection("activity").add({
        type: type || "update",
        actorName: actorName || "Unknown",
        actorPhoto: actorPhoto || "",
        text: text || "",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    if (res.headersSent) return;
    res.status(201).json({ success: true });
  } catch (e) { if (!res.headersSent) res.status(500).json({ error: "Failed" }); }
});

// ── BIBLE GATEWAY PROXY ───────────────────────────────────────────────────────
// GET /api/bible/gateway?book=John&chapter=3&version=MBBTAG
// Proxies BibleGateway print interface and returns clean verse JSON.
app.get("/api/bible/gateway", async (req: any, res: any) => {
  if (res.headersSent) return;
  const { book, chapter, version } = req.query as Record<string, string>;
  if (!book || !chapter) return res.status(400).json({ error: "Missing book or chapter" });

  try {
    const search = encodeURIComponent(`${book} ${chapter}`);
    const ver    = (version || "MBBTAG").replace(/[^A-Z0-9]/gi, "");
    const url    = `https://www.biblegateway.com/passage/?search=${search}&version=${ver}&interface=print`;

    const bgRes = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9,tl;q=0.8",
      },
    });
    if (!bgRes.ok) return res.status(502).json({ error: "BibleGateway unavailable" });

    let html = await bgRes.text();

    // 1. Strip all non-verse sup elements (footnotes, cross-references, etc.)
    html = html.replace(/<sup[^>]*class="footnote"[^>]*>[\s\S]*?<\/sup>/gi, "");
    html = html.replace(/<sup[^>]*data-fn[^>]*>[\s\S]*?<\/sup>/gi, "");
    html = html.replace(/<sup[^>]*class="crossreference"[^>]*>[\s\S]*?<\/sup>/gi, "");

    // 2. Mark chapter-start (verse 1) — <span class="chapternum">3 </span>
    html = html.replace(/<span[^>]*class="chapternum"[^>]*>\d+\s*<\/span>/gi, "||VERSE_1||");

    // 3. Mark verse numbers — <sup class="versenum">N </sup>
    html = html.replace(/<sup[^>]*class="versenum"[^>]*>(\d+)\s*<\/sup>/gi, "||VERSE_$1||");

    // 4. Strip all remaining tags
    html = html.replace(/<[^>]+>/g, " ");

    // 5. Decode common HTML entities
    html = html
      .replace(/&amp;/g, "&").replace(/&nbsp;/g, " ")
      .replace(/&ldquo;/g, "\u201c").replace(/&rdquo;/g, "\u201d")
      .replace(/&lsquo;/g, "\u2018").replace(/&rsquo;/g, "\u2019")
      .replace(/&mdash;/g, "\u2014").replace(/&ndash;/g, "\u2013")
      .replace(/&#039;/g, "'").replace(/&quot;/g, '"');

    // 6. Clean up any surviving orphaned cross-reference letters like (A), (B), (AB), (AC)...
    html = html.replace(/\s*\(\s*[A-Z]+\s*\)\s*/g, " ");

    // 7. Split by verse markers and collect
    const parts  = html.split(/\|\|VERSE_(\d+)\|\|/);
    const verses: { verse: number; text: string }[] = [];
    for (let i = 1; i < parts.length; i += 2) {
      const verseNum = parseInt(parts[i], 10);
      const text     = (parts[i + 1] || "").replace(/\s+/g, " ").trim();
      if (text) verses.push({ verse: verseNum, text });
    }

    if (verses.length === 0) return res.status(404).json({ error: "No verses parsed" });
    verses.sort((a, b) => a.verse - b.verse);
    return res.json({ verses });
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ error: "Proxy error" });
  }
});

// ── BIBLE SEARCH PROXY ────────────────────────────────────────────────────────
// GET /api/bible/search?q=born+again&version=NIV&page=1
// Proxies BibleGateway quicksearch and returns parsed verse results.
app.get("/api/bible/search", async (req: any, res: any) => {
  if (res.headersSent) return;
  const { q, version, page } = req.query as Record<string, string>;
  if (!q || q.trim().length < 2) return res.status(400).json({ error: "Query too short" });

  try {
    const ver      = (version || "NIV").replace(/[^A-Z0-9]/gi, "");
    const pageNum  = Math.max(1, parseInt(page || "1", 10));
    const startAt  = (pageNum - 1) * 25 + 1;
    const url      = `https://www.biblegateway.com/quicksearch/?search=${encodeURIComponent(q.trim())}&version=${ver}&resultspp=25&startnum=${startAt}&interface=print`;

    const bgRes = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9,tl;q=0.8",
      },
    });
    if (!bgRes.ok) return res.status(502).json({ error: "BibleGateway unavailable" });

    const html = await bgRes.text();

    // Parse total results count — "N Bible Results"
    const totalMatch = html.match(/(\d[\d,]*)\s+(?:Bible\s+)?Results?/i);
    const total = totalMatch ? parseInt(totalMatch[1].replace(/,/g, ""), 10) : 0;

    // Each result is an <li class="row bible-item" data-osis="...">
    // Reference: <a class="bible-item-title">Genesis 5:22</a>
    // Text: <div class="bible-item-text ...">...</div>
    const results: { reference: string; text: string }[] = [];

    const liReg = /<li[^>]*class="[^"]*bible-item[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
    let liMatch;
    while ((liMatch = liReg.exec(html)) !== null) {
      const cell = liMatch[1];

      // Reference from .bible-item-title link text
      const refMatch = cell.match(/<a[^>]*bible-item-title[^>]*>([^<]+)<\/a>/i);
      const reference = refMatch ? refMatch[1].trim() : "";

      // Text from .bible-item-text — strip <b> bold wrappers (highlighting), other tags, extras
      let textRaw = cell.replace(/<b>/gi, "").replace(/<\/b>/gi, "");
      const textBlockMatch = textRaw.match(/<div[^>]*bible-item-text[^>]*>([\s\S]*?)<div[^>]*bible-item-extras/i);
      let text = (textBlockMatch ? textBlockMatch[1] : textRaw)
        .replace(/<[^>]+>/g, " ")
        .replace(/&amp;/g, "&").replace(/&nbsp;/g, " ")
        .replace(/&ldquo;/g, "\u201c").replace(/&rdquo;/g, "\u201d")
        .replace(/&lsquo;/g, "\u2018").replace(/&rsquo;/g, "\u2019")
        .replace(/&mdash;/g, "\u2014").replace(/&ndash;/g, "\u2013")
        .replace(/&#039;/g, "'").replace(/&quot;/g, '"')
        .replace(/\s*\(\s*[A-Z]+\s*\)\s*/g, " ")
        .replace(/\s+/g, " ").trim();

      if (reference && text && text.length > 5) results.push({ reference, text });
    }

    return res.json({ results, total, page: pageNum, perPage: 25 });
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ error: "Search proxy error" });
  }
});

// ── PREACHING DRAFTS ──────────────────────────────────────────────────────────


// GET /api/preaching-drafts?userId=... — list user's drafts, newest first
app.get("/api/preaching-drafts", async (req, res) => {
  const firestore = getDb();
  const userId = req.query.userId as string;
  if (!firestore || !userId) return res.json([]);
  try {
    // No orderBy — avoids needing a composite Firestore index; sort in-memory instead
    const snap = await firestore.collection("preachingDrafts")
      .where("authorId", "==", userId)
      .limit(100)
      .get();
    const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() })) as any[];
    docs.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
    res.json(docs);
  } catch (e: any) {
    console.error("[preaching-drafts GET]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed", detail: e?.message });
  }
});

// POST /api/preaching-drafts — create new draft
app.post("/api/preaching-drafts", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    const { id, ...rest } = req.body;
    const now = new Date().toISOString();
    if (id) {
      await firestore.collection("preachingDrafts").doc(id).set({ ...rest, id, createdAt: now, updatedAt: now });
      res.json({ id });
    } else {
      const ref = await firestore.collection("preachingDrafts").add({ ...rest, createdAt: now, updatedAt: now });
      res.json({ id: ref.id });
    }
  } catch (e) { if (!res.headersSent) res.status(500).json({ error: "Failed" }); }
});

// PUT /api/preaching-drafts/:id — update existing draft
app.put("/api/preaching-drafts/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    const ref = firestore.collection("preachingDrafts").doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Draft not found" });
    await ref.update({ ...req.body, updatedAt: new Date().toISOString() });
    res.json({ ok: true });
  } catch (e) { if (!res.headersSent) res.status(500).json({ error: "Failed" }); }
});

// DELETE /api/preaching-drafts/:id — remove draft
app.delete("/api/preaching-drafts/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    await firestore.collection("preachingDrafts").doc(req.params.id).delete();
    res.json({ ok: true });
  } catch (e) { if (!res.headersSent) res.status(500).json({ error: "Failed" }); }
});

// PATCH /api/preaching-drafts/:id/status — submit or recall a draft
// body: { status: 'submitted' | 'draft', submittedBy?: string, submittedByName?: string }
app.patch("/api/preaching-drafts/:id/status", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    const ref = firestore.collection("preachingDrafts").doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Draft not found" });
    const { status, submittedBy, submittedByName } = req.body as {
      status: string; submittedBy?: string; submittedByName?: string;
    };
    const updateData: Record<string, any> = {
      status,
      updatedAt: new Date().toISOString(),
    };
    if (status === "submitted") {
      updateData.submittedAt = new Date().toISOString();
      updateData.submittedBy = submittedBy ?? "";
      updateData.submittedByName = submittedByName ?? "";
      // Increment version counter each time submitted
      const prevVersion: number = (snap.data()?.submissionVersion ?? 0) as number;
      updateData.submissionVersion = prevVersion + 1;
      await ref.update(updateData);

      // 🔔 Notify Audio/Tech + Admin + Leaders a new design request is in the queue
      const draftTitle = (snap.data()?.title as string) || "Untitled Sermon";
      const preacherName = submittedByName || "A preacher";
      const isResubmission = prevVersion >= 1;
      const notifMessage = isResubmission
        ? `📋 Updated sermon from ${preacherName}`
        : `🎨 New Design Request from ${preacherName}`;
      const notifSubMessage = isResubmission
        ? `"${draftTitle}" has been updated — check Design Requests for the latest version.`
        : `"${draftTitle}" is ready for slides. Head to Design Requests to volunteer!`;

      // Write in-app notification
      firestore.collection("notifications").add({
        type: "new_design_request",
        message: notifMessage,
        subMessage: notifSubMessage,
        actorName: preacherName,
        actorPhoto: "",
        actorUserId: submittedBy ?? "",
        targetAudience: "non_member", // Audio/Tech + Admin + Leader; not basic Members
        resourceId: req.params.id,
        readBy: [],
        deletedBy: [],
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      }).catch(() => { /* silent */ });

      // FCM push to all non-member devices (fire-and-forget)
      sendPushNotification(firestore, {
        title: notifMessage,
        body: notifSubMessage,
        actorUserId: submittedBy ?? "",
        targetAudience: "non_member",
        type: "new_design_request",
        resourceId: req.params.id,
      });
    } else {
      // recalled back to draft — clear submission metadata but keep version counter
      // so the next re-submit still shows 'Latest Version' badge
      updateData.submittedAt = null;
      updateData.submittedBy = null;
      updateData.submittedByName = null;
      await ref.update(updateData);
    }
    res.json({ ok: true, submissionVersion: updateData.submissionVersion });
  } catch (e: any) {
    console.error("[preaching-drafts PATCH status]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed" });
  }
});


// GET /api/preaching-drafts/submitted — all submitted drafts (Audio/Tech + Admin view)
// Lifecycle automation:
//   - 7+ days old & not design_done -> auto-mark designStatus = "design_done"
//   - 15+ days old -> auto-move to Trash (deletedAt)
//   - In Trash (deletedAt) for 7+ days -> permanently delete
app.get("/api/preaching-drafts/submitted", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json([]);
  const includeTrashed = req.query.includeTrashed === "1" || req.query.includeTrashed === "true";
  try {
    const snap = await firestore.collection("preachingDrafts")
      .where("status", "==", "submitted")
      .limit(200)
      .get();

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const DAY_MS = 24 * 60 * 60 * 1000;
    const batch = firestore.batch();
    let batchOps = 0;

    const docs: any[] = [];
    for (const d of snap.docs) {
      const data = d.data() as Record<string, any>;
      const ref = firestore.collection("preachingDrafts").doc(d.id);

      if (data.deletedAt) {
        const deletedMs = new Date(data.deletedAt).getTime();
        if (!isNaN(deletedMs) && nowMs - deletedMs >= 7 * DAY_MS) {
          batch.delete(ref);
          batchOps++;
          continue;
        }
        if (includeTrashed) docs.push({ id: d.id, ...data });
        continue;
      }

      const refDateStr = data.submittedAt || data.createdAt || data.updatedAt;
      const refMs = refDateStr ? new Date(refDateStr).getTime() : NaN;
      const ageMs = !isNaN(refMs) ? nowMs - refMs : 0;

      if (ageMs >= 15 * DAY_MS) {
        const updated = {
          ...data,
          designStatus: data.designStatus || "design_done",
          deletedAt: nowIso,
          updatedAt: nowIso,
        };
        batch.update(ref, {
          designStatus: updated.designStatus,
          deletedAt: nowIso,
          updatedAt: nowIso,
        });
        batchOps++;
        if (includeTrashed) docs.push({ id: d.id, ...updated });
        continue;
      }

      if (ageMs >= 7 * DAY_MS && data.designStatus !== "design_done") {
        const updated = {
          ...data,
          designStatus: "design_done",
          designCompletedAt: data.designCompletedAt || nowIso,
          updatedAt: nowIso,
        };
        batch.update(ref, {
          designStatus: "design_done",
          designCompletedAt: updated.designCompletedAt,
          updatedAt: nowIso,
        });
        batchOps++;
        docs.push({ id: d.id, ...updated });
        continue;
      }

      docs.push({ id: d.id, ...data });
    }

    if (batchOps > 0) {
      await batch.commit().catch((err) => console.warn("[submitted lifecycle batch]", err));
    }

    docs.sort((a, b) => (b.submittedAt ?? b.updatedAt ?? "").localeCompare(a.submittedAt ?? a.updatedAt ?? ""));
    res.json(docs);
  } catch (e: any) {
    console.error("[preaching-drafts/submitted GET]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed" });
  }
});

// PATCH /api/preaching-drafts/:id/claim — Audio/Tech volunteer to design (first-claim-wins)
app.patch("/api/preaching-drafts/:id/claim", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const draftId = req.params.id;
  const { designerId, designerName, designerPhoto = "" } = req.body as {
    designerId: string; designerName: string; designerPhoto?: string;
  };
  if (!designerId || !designerName) return res.status(400).json({ error: "designerId and designerName required" });
  try {
    const ref = firestore.collection("preachingDrafts").doc(draftId);
    const result = await firestore.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { error: "not_found" };
      const data = snap.data() as Record<string, any>;
      if (data.designStatus === "in_design" || data.designStatus === "design_done") {
        return { error: "already_claimed", existingDesigner: data.designerName };
      }
      tx.update(ref, {
        designStatus: "in_design",
        designerId,
        designerName,
        designerPhoto,
        designClaimedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      return { ok: true, authorId: data.authorId, title: data.title };
    });

    if (result.error === "not_found") return res.status(404).json({ error: "Draft not found" });
    if (result.error === "already_claimed") return res.status(409).json({ error: "already_claimed", existingDesigner: result.existingDesigner });

    // In-app notification for the preacher
    if (result.authorId) {
      firestore.collection("notifications").add({
        type: "design_claimed",
        message: "Your slides are being designed! 🎨",
        subMessage: `${designerName} has volunteered to design the slides for "${result.title || "your sermon"}".`,
        actorName: designerName,
        actorPhoto: designerPhoto,
        actorUserId: designerId,
        targetAudience: "direct",
        targetUserId: result.authorId,
        resourceId: draftId,
        readBy: [],
        deletedBy: [],
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      }).catch(() => { /* silent */ });

      // FCM push to the preacher's device(s)
      sendPushNotification(firestore, {
        title: "Your slides are being designed! 🎨",
        body: `${designerName} is working on slides for "${result.title || "your sermon"}".`,
        actorUserId: designerId,
        recipientUserId: result.authorId,
        targetAudience: "direct",
        type: "design_claimed",
        resourceId: draftId,
      });
    }

    res.json({ ok: true });
  } catch (e: any) {
    console.error("[claim]", e?.message);
    if (!res.headersSent) res.status(500).json({ error: "Failed to claim" });
  }
});

// PATCH /api/preaching-drafts/:id/complete — designer marks slides as done
app.patch("/api/preaching-drafts/:id/complete", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const draftId = req.params.id;
  const { designerId, designerName, designerPhoto = "", designLink = "" } = req.body as {
    designerId: string; designerName: string; designerPhoto?: string; designLink?: string;
  };
  try {
    const ref = firestore.collection("preachingDrafts").doc(draftId);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Draft not found" });
    const data = snap.data() as Record<string, any>;
    if (data.designerId && data.designerId !== designerId) {
      return res.status(403).json({ error: "Only the assigned designer can mark this as done" });
    }
    const updateData: Record<string, any> = {
      designStatus: "design_done",
      designCompletedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (typeof designLink === "string" && designLink.trim()) {
      updateData.designLink = designLink.trim();
    }
    await ref.update(updateData);

    // In-app notification for the preacher
    if (data.authorId) {
      firestore.collection("notifications").add({
        type: "design_done",
        message: "Slides are ready! ✅",
        subMessage: `${designerName} has finished designing the slides for "${data.title || "your sermon"}". You're all set for Sunday!`,
        actorName: designerName,
        actorPhoto: designerPhoto,
        actorUserId: designerId,
        targetAudience: "direct",
        targetUserId: data.authorId,
        resourceId: draftId,
        readBy: [],
        deletedBy: [],
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      }).catch(() => { /* silent */ });

      // FCM push to the preacher's device(s)
      sendPushNotification(firestore, {
        title: "Slides are ready! ✅",
        body: `${designerName} finished the slides for "${data.title || "your sermon"}". You're all set!`,
        actorUserId: designerId,
        recipientUserId: data.authorId,
        targetAudience: "direct",
        type: "design_done",
        resourceId: draftId,
      });
    }

    res.json({ ok: true });
  } catch (e: any) {
    console.error("[complete]", e?.message);
    if (!res.headersSent) res.status(500).json({ error: "Failed to mark complete" });
  }
});

// PATCH /api/preaching-drafts/:id/design-link — attach or update clickable design link (e.g. Canva)
app.patch("/api/preaching-drafts/:id/design-link", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const designLink = String(req.body?.designLink || "").trim();
  try {
    await firestore.collection("preachingDrafts").doc(req.params.id).update({
      designLink,
      updatedAt: new Date().toISOString(),
    });
    res.json({ ok: true, designLink });
  } catch (e: any) {
    console.error("[preaching-drafts design-link]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed to save design link" });
  }
});

// PATCH /api/preaching-drafts/:id/restore — restore a trashed submission
app.patch("/api/preaching-drafts/:id/restore", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    await firestore.collection("preachingDrafts").doc(req.params.id).update({
      deletedAt: admin.firestore.FieldValue.delete(),
      updatedAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  } catch (e: any) {
    console.error("[preaching-drafts restore]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed to restore" });
  }
});

// DELETE /api/preaching-drafts/:id — soft-delete to Trash (or permanent if ?permanent=true)
app.delete("/api/preaching-drafts/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const permanent = req.query.permanent === "true" || req.query.permanent === "1";
  try {
    const ref = firestore.collection("preachingDrafts").doc(req.params.id);
    if (permanent) {
      await ref.delete();
    } else {
      await ref.update({
        deletedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
    res.json({ ok: true });
  } catch (e: any) {
    console.error("[preaching-drafts DELETE]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed to delete" });
  }
});

// DELETE /api/preaching-drafts — bulk soft-delete to Trash (or permanent if permanent: true)
app.delete("/api/preaching-drafts", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { ids, permanent } = req.body as { ids?: string[]; permanent?: boolean };
  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "ids array required" });
  }
  try {
    const batch = firestore.batch();
    const nowIso = new Date().toISOString();
    ids.forEach(id => {
      const ref = firestore.collection("preachingDrafts").doc(id);
      if (permanent) batch.delete(ref);
      else batch.update(ref, { deletedAt: nowIso, updatedAt: nowIso });
    });
    await batch.commit();
    res.json({ ok: true, deleted: ids.length });
  } catch (e: any) {
    console.error("[preaching-drafts bulk DELETE]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed to bulk delete" });
  }
});

// ── PREACHING SHARES ──────────────────────────────────────────────────────────
// Helper: generate a short random slug
function genShareId(): string {
  return "s_" + Math.random().toString(36).slice(2, 10);
}

// POST /api/preaching-shares — create a new shareable link (authenticated)
app.post("/api/preaching-shares", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    const { createdBy, createdByName, serviceType = "", scheduledDate = "", instructions = "" } = req.body as {
      createdBy: string; createdByName: string;
      serviceType?: string; scheduledDate?: string; instructions?: string;
    };
    if (!createdBy) return res.status(400).json({ error: "createdBy required" });
    const shareId = genShareId();
    const now = new Date().toISOString();
    await firestore.collection("preachingShares").doc(shareId).set({
      id: shareId, createdBy, createdByName,
      serviceType, scheduledDate, instructions,
      active: true, createdAt: now,
    });
    res.json({ ok: true, shareId });
  } catch (e: any) {
    console.error("[preaching-shares POST]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed" });
  }
});

// GET /api/preaching-shares?userId=... — list user's active share links
app.get("/api/preaching-shares", async (req, res) => {
  const firestore = getDb();
  const userId = req.query.userId as string;
  if (!firestore || !userId) return res.json([]);
  try {
    const snap = await firestore.collection("preachingShares")
      .where("createdBy", "==", userId)
      .where("active", "==", true)
      .get();
    const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    docs.sort((a: any, b: any) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
    res.json(docs);
  } catch (e: any) {
    console.error("[preaching-shares GET]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed" });
  }
});

// DELETE /api/preaching-shares/:id — revoke a share link
app.delete("/api/preaching-shares/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    await firestore.collection("preachingShares").doc(req.params.id).delete();
    res.json({ ok: true });
  } catch (e: any) {
    console.error("[preaching-shares DELETE]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed" });
  }
});

// GET /api/preaching-shares/public/:id — public: resolve link details (no auth)
app.get("/api/preaching-shares/public/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    const doc = await firestore.collection("preachingShares").doc(req.params.id).get();
    if (!doc.exists) return res.status(404).json({ error: "Link not found" });
    const data = doc.data() as Record<string, any>;
    if (!data.active) return res.status(410).json({ error: "Link inactive" });
    res.json({
      id: doc.id,
      createdByName: data.createdByName ?? "",
      serviceType: data.serviceType ?? "",
      scheduledDate: data.scheduledDate ?? "",
      instructions: data.instructions ?? "",
    });
  } catch (e: any) {
    console.error("[preaching-shares/public GET]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed" });
  }
});

// POST /api/preaching-shares/public/:id/submit — guest submits a sermon request (no auth)
app.post("/api/preaching-shares/public/:id/submit", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  try {
    // Validate that the share still exists and is active
    const shareDoc = await firestore.collection("preachingShares").doc(req.params.id).get();
    if (!shareDoc.exists) return res.status(404).json({ error: "Link not found" });
    const shareData = shareDoc.data() as Record<string, any>;
    if (!shareData.active) return res.status(410).json({ error: "This link is no longer active" });

    const {
      preacherName = "Guest Preacher",
      title = "Untitled",
      scheduledDate = "",
      serviceType = "",
      notes = "",
      link = "",
      fileUrl = "",
      fileName = "",
      fileType = "",
    } = req.body as {
      preacherName?: string; title?: string; scheduledDate?: string;
      serviceType?: string; notes?: string; link?: string;
      fileUrl?: string; fileName?: string; fileType?: string;
    };

    const now = new Date().toISOString();
    const draftRef = await firestore.collection("preachingDrafts").add({
      isExternal: true,
      externalShareId: req.params.id,
      externalNotes: notes,
      externalLink: link,
      externalFileUrl: fileUrl,
      externalFileName: fileName,
      externalFileType: fileType,
      title,
      scheduledDate,
      serviceType,
      status: "submitted",
      designStatus: "pending",
      submittedAt: now,
      submittedByName: preacherName,
      // Minimal preaching draft fields so the queue renders it properly
      subtitle: "",
      scriptures: [],
      keyPoints: [],
      introduction: "",
      mainPassage: "",
      freeNotes: "",
      application: "",
      closingPrayer: "",
      collectedVerses: [],
      submissionVersion: 1,
      createdAt: now,
      updatedAt: now,
      authorId: "",
    });

    // In-app notification for Audio/Tech + Admin
    firestore.collection("notifications").add({
      type: "new_design_request",
      message: `🎨 Guest Request from ${preacherName}`,
      subMessage: `"${title}" has been submitted via the preaching share link.`,
      actorName: preacherName,
      actorPhoto: "",
      actorUserId: "",
      targetAudience: "non_member",
      resourceId: draftRef.id,
      readBy: [],
      deletedBy: [],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    }).catch(() => { /* silent */ });

    // FCM push
    sendPushNotification(firestore, {
      title: `🎨 Guest Request from ${preacherName}`,
      body: `"${title}" was submitted via share link. Check Design Requests!`,
      targetAudience: "non_member",
      type: "new_design_request",
      resourceId: draftRef.id,
    });

    res.json({ ok: true, draftId: draftRef.id });
  } catch (e: any) {
    console.error("[preaching-shares/public/submit POST]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "Failed to submit" });
  }
});

// POST /api/ocr-preaching — OCR image URL → Gemini text extraction (Designer tool)
app.post("/api/ocr-preaching", async (req, res) => {
  try {
    const { imageUrl } = req.body as { imageUrl: string };
    if (!imageUrl) return res.status(400).json({ error: "imageUrl required" });
    if (!process.env.GEMINI_API_KEY) return res.status(500).json({ error: "OCR not configured" });

    // Fetch the image server-side (bypasses client CORS)
    const https = await import("https");
    const http = await import("http");
    const imageBuffer = await new Promise<Buffer>((resolve, reject) => {
      const protocol = imageUrl.startsWith("https") ? https : http;
      protocol.get(imageUrl, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => resolve(Buffer.concat(chunks)));
        response.on("error", reject);
      }).on("error", reject);
    });

    const base64Data = imageBuffer.toString("base64");
    // Detect mime from URL extension
    const ext = imageUrl.split("?")[0].split(".").pop()?.toLowerCase() ?? "jpg";
    const mimeMap: Record<string, string> = {
      jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
      gif: "image/gif", webp: "image/webp", bmp: "image/bmp",
    };
    const mimeType = mimeMap[ext] ?? "image/jpeg";

    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents: [{
        role: "user",
        parts: [
          { inlineData: { data: base64Data, mimeType } },
          {
            text: `You are a precise sermon document transcriber. Extract ALL visible text from this image EXACTLY as it appears, preserving:\n- Every section heading (e.g. "Introduction:", "Key Points:", "Conclusion:")\n- Every scripture reference and Bible verse\n- Every bullet point, note, or outline item\n- Every annotation, emphasis, or formatting cue\n- Empty lines between sections for spacing\n\nRules:\n- Do NOT skip any visible text.\n- Do NOT add, invent, or summarize anything.\n- Do NOT use Markdown formatting (no **, no ##, no bullets unless they appear in the original).\n- Output ONLY the plain text transcription, nothing else.`,
          },
        ],
      }],
    });

    let rawText = "";
    try {
      rawText = response.candidates?.[0]?.content?.parts
        ?.filter((p: any) => typeof p.text === "string")
        ?.map((p: any) => p.text as string)
        ?.join("") ?? "";
      if (!rawText) rawText = (response as any).text ?? "";
    } catch { /* no usable text */ }

    res.json({ ok: true, text: rawText.replace(/\*\*/g, "").trim() });
  } catch (e: any) {
    console.error("[ocr-preaching POST]", e?.message ?? e);
    if (!res.headersSent) res.status(500).json({ error: "OCR failed", detail: e?.message });
  }
});

// ── FREEDOM WALL ─────────────────────────────────────────────────────────────


// GET /api/freedom-wall — fetch all notes, newest first
app.get("/api/freedom-wall", async (_req, res) => {
  const firestore = getDb();
  if (!firestore) return res.json([]);
  try {
    const snap = await firestore.collection("freedomWall").orderBy("createdAt", "desc").limit(200).get();
    const notes = snap.docs.map(d => ({
      id: d.id,
      ...d.data(),
      createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
    }));
    res.json(notes);
  } catch (e) { res.status(500).json({ error: "Failed to fetch freedom wall notes" }); }
});

// POST /api/freedom-wall — create anonymous note
app.post("/api/freedom-wall", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { message, color, rotation, x, y, authorSessionToken } = req.body;
  if (!message?.trim()) return res.status(400).json({ error: "message required" });
  try {
    const ref = await firestore.collection("freedomWall").add({
      message: message.trim(), // no character limit — allow stories
      color: color || "#fef9c3",
      rotation: typeof rotation === "number" ? rotation : 0,
      x: typeof x === "number" ? x : 10,
      y: typeof y === "number" ? y : 10,
      reactions: {},
      userReactions: [],
      authorSessionToken: authorSessionToken || "", // stored for author self-delete
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    res.status(201).json({ id: ref.id });
  } catch (e) { res.status(500).json({ error: "Failed to create note" }); }
});

// PATCH /api/freedom-wall/:id/react — toggle emoji reaction by session token
app.patch("/api/freedom-wall/:id/react", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { emoji, sessionToken } = req.body;
  if (!emoji || !sessionToken) return res.status(400).json({ error: "emoji and sessionToken required" });
  try {
    const ref = firestore.collection("freedomWall").doc(req.params.id);
    const doc = await ref.get();
    if (!doc.exists) return res.status(404).json({ error: "Note not found" });

    const data = doc.data()!;
    const reactions: Record<string, number> = { ...(data.reactions || {}) };
    const userReactions: string[] = [...(data.userReactions || [])];
    const reactionKey = `${sessionToken}:${emoji}`;
    const alreadyReacted = userReactions.includes(reactionKey);

    if (alreadyReacted) {
      reactions[emoji] = Math.max(0, (reactions[emoji] ?? 1) - 1);
      if (reactions[emoji] === 0) delete reactions[emoji];
      const newUserReactions = userReactions.filter(r => r !== reactionKey);
      await ref.update({ reactions, userReactions: newUserReactions });
    } else {
      reactions[emoji] = (reactions[emoji] ?? 0) + 1;
      userReactions.push(reactionKey);
      await ref.update({ reactions, userReactions });
    }

    res.json({ success: true, reactions });
  } catch (e) { res.status(500).json({ error: "Failed to react" }); }
});

// PATCH /api/freedom-wall/:id — author-only message edit
app.patch("/api/freedom-wall/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { message, sessionToken } = req.body;
  if (!message?.trim()) return res.status(400).json({ error: "message required" });
  try {
    const ref = firestore.collection("freedomWall").doc(req.params.id);
    const doc = await ref.get();
    if (!doc.exists) return res.status(404).json({ error: "Note not found" });
    const data = doc.data()!;
    const isAuthor = sessionToken && data.authorSessionToken && data.authorSessionToken === sessionToken;
    if (!isAuthor) return res.status(403).json({ error: "Not authorised to edit this note" });
    await ref.update({ message: message.trim(), editedAt: new Date().toISOString() });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to update note" }); }
});

// DELETE /api/freedom-wall/:id — admin OR note author (matched by session token)
app.delete("/api/freedom-wall/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { isAdmin: callerIsAdmin, sessionToken } = req.body;
  try {
    const doc = await firestore.collection("freedomWall").doc(req.params.id).get();
    if (!doc.exists) return res.status(404).json({ error: "Note not found" });
    const data = doc.data()!;
    const isAuthor = sessionToken && data.authorSessionToken && data.authorSessionToken === sessionToken;
    if (!callerIsAdmin && !isAuthor) {
      return res.status(403).json({ error: "Not authorised to delete this note" });
    }
    await firestore.collection("freedomWall").doc(req.params.id).delete();
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Failed to delete note" }); }
});

// PATCH /api/freedom-wall/:id/move — anyone can reposition notes (drag is open to all)
// Edit and delete remain author/admin restricted.
app.patch("/api/freedom-wall/:id/move", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { x, y } = req.body;
  if (typeof x !== "number" || typeof y !== "number") {
    return res.status(400).json({ error: "x and y are required numbers" });
  }
  try {
    const doc = await firestore.collection("freedomWall").doc(req.params.id).get();
    if (!doc.exists) return res.status(404).json({ error: "Note not found" });
    await firestore.collection("freedomWall").doc(req.params.id).update({ x, y });
    res.json({ success: true });
  } catch { res.status(500).json({ error: "Failed to move note" }); }
});

// Normalise any dueDate value to a plain "YYYY-MM-DD" string.
// Planner cards may store dates as ISO strings, Firestore Timestamps, or display
// strings (e.g. "Apr 17, 2026"). The scheduling calendar compares with YYYY-MM-DD
// strings, so we must normalise before returning.
function normalizeDueDate(d: any): string | null {
  if (!d) return null;
  // Firestore Timestamp object
  if (typeof d === "object" && typeof d.toDate === "function") {
    return d.toDate().toISOString().slice(0, 10);
  }
  if (typeof d === "string") {
    // Already YYYY-MM-DD (possibly with time)
    if (/^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
    // Phrased date like "Apr 17, 2026"
    const parsed = new Date(d);
    if (!isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  }
  return null;
}

// GET /api/planner/my-cards — calendar integration
// Cards store members as display names. We support both memberName and userEmail queries
// and merge the results to handle mixed-format data in Firestore.
app.get("/api/planner/my-cards", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });

  const userEmail  = (req.query.userEmail  as string || "").trim().toLowerCase();
  const memberName = (req.query.memberName as string || "").trim();

  if (!userEmail && !memberName) return res.status(400).json({ error: "userEmail or memberName is required" });

  try {
    // Run both queries in parallel and merge — cards may store name OR email in members[]
    const queries: Promise<FirebaseFirestore.QuerySnapshot>[] = [];
    if (memberName) {
      queries.push(
        firestore.collection("pg_cards")
          .where("members", "array-contains", memberName)
          .where("archived", "==", false)
          .get()
      );
    }
    if (userEmail) {
      queries.push(
        firestore.collection("pg_cards")
          .where("members", "array-contains", userEmail)
          .where("archived", "==", false)
          .get()
      );
    }

    const snaps = await Promise.all(queries);

    // Merge and deduplicate by card ID
    const seenIds = new Set<string>();
    const allDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    for (const snap of snaps) {
      for (const doc of snap.docs) {
        if (!seenIds.has(doc.id)) {
          seenIds.add(doc.id);
          allDocs.push(doc);
        }
      }
    }

    // Filter to only cards with a parseable dueDate
    const cards = allDocs
      .map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? null } as any))
      .filter((c: any) => !!c.dueDate && !c.archived)
      .map((c: any) => ({ ...c, dueDate: normalizeDueDate(c.dueDate) }))
      .filter((c: any) => !!c.dueDate); // drop cards where date couldn't be parsed

    if (cards.length === 0) return res.json([]);

    // Batch-fetch unique board titles
    const boardIds = [...new Set(cards.map((c: any) => c.boardId as string))];
    const boardSnaps = await Promise.all(
      boardIds.map((bid: string) => firestore!.collection("pg_boards").doc(bid).get())
    );
    const boardTitleMap: Record<string, string> = {};
    boardSnaps.forEach(bs => { if (bs.exists) boardTitleMap[bs.id] = (bs.data() as any).title || "Board"; });

    // Batch-fetch list titles to determine completed status
    // Cards have no `completed` field — done-ness is determined by the list name (DONE/COMPLETED column)
    const listIds = [...new Set(cards.map((c: any) => c.listId as string))];
    const listSnaps = await Promise.all(
      listIds.map((lid: string) => firestore!.collection("pg_lists").doc(lid).get())
    );
    const listTitleMap: Record<string, string> = {};
    listSnaps.forEach(ls => { if (ls.exists) listTitleMap[ls.id] = (ls.data() as any).title || ""; });

    const result = cards.map((c: any) => {
      const listTitle = listTitleMap[c.listId] || "";
      const isDoneList = /done|complete/i.test(listTitle);
      return {
        id: c.id,
        boardId: c.boardId,
        boardTitle: boardTitleMap[c.boardId] || "Ministry Hub",
        listId: c.listId,
        listTitle,
        title: c.title,
        dueDate: c.dueDate,
        startDate: c.startDate ?? null,
        completed: isDoneList || c.completed === true,
        members: c.members ?? [],
      };
    });

    res.json(result);
  } catch (e: any) {
    console.error("[GET /api/planner/my-cards]", e?.message);
    res.status(500).json({ error: "Failed to fetch assigned cards" });
  }
});




// ── PUBLIC PLAYLIST ───────────────────────────────────────────────────────────

// GET /api/public-playlist/check-slug?slug=... — check if slug is taken
// Must be defined BEFORE the :slug wildcard route
app.get("/api/public-playlist/check-slug", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const slug = (req.query.slug as string || "").trim();
  if (!slug) return res.status(400).json({ error: "slug required" });
  try {
    const doc = await firestore.collection("sharedPlaylists").doc(slug).get();
    res.json({ available: !doc.exists });
  } catch { res.json({ available: true }); }
});

// POST /api/public-playlist/sync-name — lightweight name/emoji update (no song refresh)
// Called automatically when the user renames a published playlist inside the app.
app.post("/api/public-playlist/sync-name", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { slug, name, emoji } = req.body as { slug: string; name: string; emoji?: string };
  if (!slug || !name) return res.status(400).json({ error: "slug and name required" });
  try {
    const ref = firestore.collection("sharedPlaylists").doc(slug);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ error: "Playlist not found" });
    await ref.update({ name, emoji: emoji ?? "🎵", updatedAt: new Date().toISOString() });
    res.json({ success: true });
  } catch (e: any) {
    console.error("[public-playlist/sync-name]", e?.message);
    res.status(500).json({ error: "Failed to sync name" });
  }
});

// GET /api/public-playlist/:slug — public, no auth required
app.get("/api/public-playlist/:slug", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { slug } = req.params;
  try {
    const doc = await firestore.collection("sharedPlaylists").doc(slug).get();
    if (!doc.exists) return res.status(404).json({ error: "Playlist not found" });

    const data = doc.data() as any;
    const storedSongs: any[] = data.songs ?? [];

    if (storedSongs.length > 0) {
      const songIds = storedSongs.map((s: any) => s.id).filter(Boolean);
      // Firestore IN query supports up to 30 items; batch if needed
      const chunks: string[][] = [];
      for (let i = 0; i < songIds.length; i += 30) chunks.push(songIds.slice(i, i + 30));

      const liveMap: Record<string, { video_url?: string; lyrics?: string; chords?: string; title?: string; artist?: string }> = {};
      await Promise.all(chunks.map(async chunk => {
        const snap = await firestore!.collection("songs").where(admin.firestore.FieldPath.documentId(), "in", chunk).get();
        snap.docs.forEach(d => {
          const sData = d.data() as any;
          liveMap[d.id] = {
            video_url: sData.video_url,
            lyrics: sData.lyrics,
            chords: sData.chords,
            title: sData.title,
            artist: sData.artist
          };
        });
      }));

      data.songs = storedSongs.map((s: any) => {
        const live = liveMap[s.id];
        return {
          ...s,
          title: live?.title ?? s.title,
          artist: live?.artist ?? s.artist,
          youtubeUrl: live?.video_url ?? s.youtubeUrl ?? "",
          lyrics: live?.lyrics ?? s.lyrics ?? "",
          chords: live?.chords ?? s.chords ?? "",
        };
      });
    }

    res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=60");
    res.json(data);
  } catch (e: any) {
    console.error("[public-playlist GET]", e?.message);
    res.status(500).json({ error: "Failed to load playlist" });
  }
});

// POST /api/public-playlist/publish — publish or unpublish
app.post("/api/public-playlist/publish", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(503).json({ error: "DB unavailable" });
  const { slug, playlist: pl, songs, unpublish } = req.body as {
    slug: string;
    playlist: { name: string; emoji: string; description?: string; bannerUrl?: string; accentColor?: string };
    songs: Array<{ id: string; title: string; artist?: string; youtubeUrl?: string; lyrics?: string; chords?: string }>;
    unpublish?: boolean;
  };
  if (!slug) return res.status(400).json({ error: "slug required" });
  if (!/^[a-z0-9-]{3,80}$/.test(slug))
    return res.status(400).json({ error: "Invalid slug. Use only lowercase letters, numbers and hyphens (3–80 chars)." });
  try {
    const ref = firestore.collection("sharedPlaylists").doc(slug);
    if (unpublish) {
      await ref.delete();
      return res.json({ success: true, unpublished: true });
    }
    await ref.set({
      name:        pl.name,
      emoji:       pl.emoji ?? "🎵",
      description: pl.description ?? "",
      bannerUrl:   pl.bannerUrl ?? "",
      accentColor: pl.accentColor || null,
      songs:       (songs ?? []).map(s => ({
        id: s.id, title: s.title, artist: s.artist ?? "",
        youtubeUrl: s.youtubeUrl ?? "", lyrics: s.lyrics ?? "", chords: s.chords ?? "",
      })),
      publishedAt: new Date().toISOString(),
    });
    res.json({ success: true, slug });
  } catch (e: any) {
    console.error("[public-playlist PUBLISH]", e?.message);
    res.status(500).json({ error: "Failed to publish playlist" });
  }
});

// ── Leaves API ─────────────────────────────────────────────────────────────

app.get("/api/leaves", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  try {
    const snap = await firestore.collection("leaves").get();
    const leaves = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    leaves.sort((a: any, b: any) => {
      const aTime = typeof a.createdAt === "number" ? a.createdAt : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
      const bTime = typeof b.createdAt === "number" ? b.createdAt : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
      return bTime - aTime;
    });
    res.json(leaves);
  } catch (error: any) {
    console.error("[leaves GET]", error?.message);
    res.status(500).json({ error: "Failed to fetch leaves" });
  }
});

app.post("/api/leaves", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  try {
    const data = { ...req.body };
    if (!data.createdAt) data.createdAt = Date.now();
    const notifyAdmin = data._notifyAdmin;
    const actorName = data._actorName;
    const actorPhoto = data._actorPhoto;
    const actorUserId = data._actorUserId;
    delete data._notifyAdmin;
    delete data._actorName;
    delete data._actorPhoto;
    delete data._actorUserId;

    const docRef = await firestore.collection("leaves").add(data);

    if (notifyAdmin && data.status === "pending") {
      await writeNotification(firestore, {
        type: "leave_requested",
        message: `${data.memberName} requested a leave`,
        subMessage: `${data.startDate} to ${data.endDate}`,
        actorName: actorName || data.memberName || "System",
        actorPhoto: actorPhoto || "",
        actorUserId: actorUserId || "",
        targetAudience: "admin_only",
        resourceId: docRef.id,
        resourceType: "leave",
        resourceDate: data.startDate,
      });
    }

    res.status(201).json({ id: docRef.id, ...data });
  } catch (error: any) {
    console.error("[leaves POST]", error?.message);
    res.status(500).json({ error: "Failed to create leave" });
  }
});

const handleUpdateLeave = async (req: express.Request, res: express.Response) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  const { id } = req.params;
  try {
    const data = { ...req.body };
    const notifyUser = data._notifyUser;
    const actorName = data._actorName;
    const actorPhoto = data._actorPhoto;
    const actorUserId = data._actorUserId;
    delete data._notifyUser;
    delete data._targetUserId;
    delete data._actorName;
    delete data._actorPhoto;
    delete data._actorUserId;
    delete data._startDate;
    delete data._endDate;

    await firestore.collection("leaves").doc(id).update(data);

    // 1. Resolve / clean up any pending "leave_requested" notifications for admins
    try {
      const pendingNotifs = await firestore.collection("notifications")
        .where("type", "==", "leave_requested")
        .where("resourceId", "==", id)
        .get();

      const batch = firestore.batch();
      pendingNotifs.docs.forEach(d => {
        batch.delete(d.ref);
      });
      if (!pendingNotifs.empty) {
        await batch.commit();
      }

      // Also clean up legacy leave_requested notifications without resourceId matching this leave
      const leaveDoc = await firestore.collection("leaves").doc(id).get();
      const leaveData = leaveDoc.data();
      if (leaveData) {
        const legacySnap = await firestore.collection("notifications")
          .where("type", "==", "leave_requested")
          .where("message", "==", `${leaveData.memberName} requested a leave`)
          .get();
        if (!legacySnap.empty) {
          const legacyBatch = firestore.batch();
          legacySnap.docs.forEach(d => legacyBatch.delete(d.ref));
          await legacyBatch.commit();
        }
      }
    } catch (cleanupErr: any) {
      console.warn("[leaves] Error cleaning up admin notification:", cleanupErr?.message);
    }

    // 2. Notify the member whose leave was approved/rejected
    if (notifyUser && data.status) {
      try {
        const leaveDoc = await firestore.collection("leaves").doc(id).get();
        const leaveData = leaveDoc.data();
        if (leaveData && leaveData.memberId) {
          const memberDoc = await firestore.collection("members").doc(leaveData.memberId).get();
          const memberData = memberDoc.data();
          let targetUserId = memberData?.userId;
          if (!targetUserId && memberData?.email) {
            try {
              const authUser = await admin.auth().getUserByEmail(memberData.email.trim().toLowerCase());
              targetUserId = authUser.uid;
              await firestore.collection("members").doc(leaveData.memberId).update({ userId: targetUserId });
            } catch (authErr: any) {
              console.warn(`[leaves] Could not resolve auth user for email ${memberData.email}:`, authErr?.message);
            }
          }
          if (targetUserId) {
            await firestore.collection("notifications").add({
              type: "leave_status_updated",
              message: `Your leave request was ${data.status}`,
              subMessage: `${leaveData.startDate} to ${leaveData.endDate}`,
              actorName: actorName || "Admin",
              actorPhoto: actorPhoto || "",
              actorUserId: actorUserId || "",
              targetUserId: targetUserId,
              resourceId: id,
              resourceType: "leave",
              resourceDate: leaveData.startDate,
              readBy: [],
              deletedBy: [],
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
            });
            sendPushNotification(firestore, {
              title: `Your leave request was ${data.status}`,
              body: `${leaveData.startDate} to ${leaveData.endDate}`,
              actorUserId: actorUserId,
              targetAudience: "direct",
              recipientUserId: targetUserId,
              type: "leave_status_updated",
              resourceId: id,
              resourceDate: leaveData.startDate,
            });
          }
        }
      } catch (notifErr: any) {
        console.error("[leaves] Failed to send status notification:", notifErr?.message);
      }
    }

    res.json({ ok: true, success: true });
  } catch (error: any) {
    console.error("[leaves PATCH/PUT]", error?.message);
    res.status(500).json({ error: "Failed to update leave" });
  }
};
app.patch("/api/leaves/:id", handleUpdateLeave);
app.put("/api/leaves/:id", handleUpdateLeave);

app.delete("/api/leaves/:id", async (req, res) => {
  const firestore = getDb();
  if (!firestore) return res.status(500).json({ error: "Firebase not configured" });
  const { id } = req.params;
  try {
    const leaveDoc = await firestore.collection("leaves").doc(id).get();
    const leaveData = leaveDoc.data();

    await firestore.collection("leaves").doc(id).delete();

    // Clean up any notifications associated with this leave
    try {
      const notifSnap = await firestore.collection("notifications")
        .where("resourceId", "==", id)
        .get();
      const batch = firestore.batch();
      notifSnap.docs.forEach(d => batch.delete(d.ref));
      if (!notifSnap.empty) await batch.commit();

      if (leaveData) {
        const legacySnap = await firestore.collection("notifications")
          .where("type", "==", "leave_requested")
          .where("message", "==", `${leaveData.memberName} requested a leave`)
          .get();
        if (!legacySnap.empty) {
          const legacyBatch = firestore.batch();
          legacySnap.docs.forEach(d => legacyBatch.delete(d.ref));
          await legacyBatch.commit();
        }
      }
    } catch (e: any) {
      console.warn("[leaves] Error cleaning up notifications on delete:", e?.message);
    }

    res.json({ ok: true, success: true });
  } catch (error: any) {
    console.error("[leaves DELETE]", error?.message);
    res.status(500).json({ error: "Failed to delete leave" });
  }
});

function startLeaveRemindersLoop() {
  // Run every hour
  setInterval(async () => {
    try {
      const firestore = getDb();
      if (!firestore) return;
      
      const now = new Date();
      // Target date is exactly 48 hours from now
      const future = new Date(now.getTime() + 48 * 60 * 60 * 1000);
      const futureDateStr = future.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

      const snap = await firestore.collection("leaves")
        .where("status", "==", "approved")
        .get();

      for (const doc of snap.docs) {
        const leave = doc.data();
        if (leave.startDate === futureDateStr && !leave.reminded48h) {
          await writeNotification(firestore, {
            type: "leave_reminder",
            message: `Reminder: ${leave.memberName} is on leave starting in 48 hours`,
            subMessage: `Leave from ${leave.startDate} to ${leave.endDate}`,
            actorName: "System", 
            actorPhoto: "", 
            actorUserId: "system",
            targetAudience: "admin_only",
            resourceId: doc.id,
            resourceType: "leave",
            resourceDate: leave.startDate
          });
          await doc.ref.update({ reminded48h: true });
        }
      }
    } catch (error) {
      console.error("[Leave Reminders Loop Error]", error);
    }
  }, 60 * 60 * 1000);
}

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
    // Sync liveState from Firestore on startup so live-display-local shows the
    // correct slide immediately when OBS reconnects after a server restart.
    // Without this, liveState starts as { visible: false } and OBS shows blank.
    (async () => {
      try {
        const firestore = getDb();
        if (!firestore) return;
        const snap = await firestore.collection("live_state").doc("current").get();
        if (snap.exists) {
          const data = snap.data() as Record<string, unknown>;
          // Strip bgVideo if .meta.json is empty — prevents stale background from a
          // previous session showing in OBS after Reset BG was pressed.
          const metaUrls = loadLiveBgMetaUrls();
          const hasAssignedBg = Object.keys(metaUrls).length > 0;
          // Always clear fadeScreen on startup — prevents stale overlay blocking OBS
          liveState = { ...data, fadeScreen: false, updatedAt: uniqueNow(),
            ...(hasAssignedBg ? {} : { bgVideo: null }) };
          liveState = injectLocalUrls(liveState);
          console.log("[startup] liveState synced from Firestore:", (data.songTitle as string) || "(no song)");
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message.split("\n")[0] : String(e);
        console.warn(`[startup] Firestore sync skipped (offline): ${msg.slice(0, 80)}`);
      }
    })();
    startLeaveRemindersLoop();
  });
}

startServer();
