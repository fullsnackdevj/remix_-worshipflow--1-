import type { Handler, HandlerEvent, HandlerContext } from "@netlify/functions";
import admin from "firebase-admin";
import { GoogleGenAI } from "@google/genai";
import { Resend } from "resend";

// Firebase init
let db: FirebaseFirestore.Firestore | null = null;
function getDb(): FirebaseFirestore.Firestore | null {
    if (!db) {
        const projectId = process.env.FIREBASE_PROJECT_ID;
        const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
        const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

        if (!projectId || !clientEmail || !privateKey) return null;

        if (admin.apps.length === 0) {
            admin.initializeApp({
                credential: admin.credential.cert({ projectId, clientEmail, privateKey }),
                storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
            });
        }
        db = admin.firestore();
        db.settings({ ignoreUndefinedProperties: true, preferRest: true });
    }
    return db;
}

// ── In-memory TTL cache ─────────────────────────────────────────────────────
// Persists across warm Lambda invocations — dramatically reduces Firestore reads.
// Each entry stores the JSON-ready payload and a timestamp.
const _cache: Record<string, { data: any; ts: number }> = {};
const CACHE_TTL: Record<string, number> = {
    songs:       5 * 60_000, // 5 min
    tags:        5 * 60_000,
    members:     5 * 60_000,
    schedules:   3 * 60_000, // 3 min
    notes:       3 * 60_000,
    boards:      3 * 60_000,
    leaderboard: 10 * 60_000, // 10 min
};
function cacheGet(key: string): any | null {
    const entry = _cache[key];
    if (!entry) return null;
    const ttl = CACHE_TTL[key] ?? 3 * 60_000;
    if (Date.now() - entry.ts > ttl) { delete _cache[key]; return null; }
    return entry.data;
}
function cacheSet(key: string, data: any): void {
    _cache[key] = { data, ts: Date.now() };
}
function cacheDel(...keys: string[]): void {
    for (const k of keys) delete _cache[k];
}

// ── Email Notifications via Resend ────────────────────────────────────────────
async function sendScheduleEmail(
    firestore: FirebaseFirestore.Firestore,
    opts: {
        action: "created" | "updated";
        eventName: string;
        date: string;
        serviceType: string;
        worshipLeader?: { name: string; role?: string } | null;
        backupSingers?: { name: string; role?: string }[];
        musicians?: { name: string; role?: string }[];
        songLineup?: { joyful?: string; solemn?: string } | null;
        notes?: string;
        assignments?: { role: string; members: { name: string; role?: string }[] }[];
        actorName: string;
        scheduleId: string;
    }
) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return; // silently skip if not configured

    try {
        const resend = new Resend(apiKey);
        // Fetch all approved members with emails
        const snap = await firestore.collection("approved_users").get();
        const emails: string[] = [];
        snap.forEach(doc => {
            const email = doc.data().email as string | undefined;
            if (email && email.includes("@")) emails.push(email);
        });
        if (emails.length === 0) return;

        const dateLabel = new Date(opts.date + "T00:00:00").toLocaleDateString("en", {
            weekday: "long", year: "numeric", month: "long", day: "numeric"
        });
        // Custom events show a clean "Event" badge — no redundancy of repeating their name as both badge and title.
        // Only standard "Sunday Service" / "Midweek Service" events get a specific service-type label.
        const isStandardService = ["sunday service", "midweek service"].includes((opts.eventName || "").trim().toLowerCase());
        const serviceLabel = isStandardService
            ? (opts.serviceType === "sunday" ? "Sunday Service" : opts.serviceType === "midweek" ? "Mid-Week Service" : "Event")
            : "Event";
        const actionLabel = opts.action === "created" ? "New Event Scheduled" : "Event Updated";
        const emoji = opts.action === "created" ? "🎉" : "📝";

        const htmlBody = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 16px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);border:1px solid #e2e8f0;">
        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#6d28d9,#4f46e5);padding:32px 32px 28px;text-align:center;">
            <div style="font-size:38px;margin-bottom:10px;">🎵</div>
            <h1 style="color:#ffffff;margin:0;font-size:26px;font-weight:800;letter-spacing:-0.5px;">WorshipFlow</h1>
            <p style="color:#ddd6fe;margin:6px 0 0;font-size:13px;letter-spacing:0.5px;">TEAM SCHEDULE UPDATE</p>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="padding:28px 32px 24px;">
            <p style="color:#475569;margin:0 0 20px;font-size:15px;line-height:1.5;">${emoji} <strong style="color:#1e293b;">${opts.actorName}</strong> ${opts.action === "created" ? "has scheduled a new event for your team." : "has updated a team event."}</p>
            <!-- Event Card -->
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border-radius:12px;border:1px solid #e2e8f0;">
              <tr><td style="padding:20px 22px;">
                <p style="margin:0 0 3px;font-size:11px;color:#6d28d9;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;">${serviceLabel}</p>
                <h2 style="margin:0 0 18px;color:#0f172a;font-size:20px;font-weight:800;">${opts.eventName || "Worship Service"}</h2>
                <table width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="padding:10px 0;border-top:1px solid #e2e8f0;">
                      <span style="color:#94a3b8;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">📅 Date</span>
                      <p style="margin:4px 0 0;color:#1e293b;font-size:15px;font-weight:600;">${dateLabel}</p>
                    </td>
                  </tr>
                  ${opts.assignments && opts.assignments.length > 0 ? `<tr><td style="padding:10px 0;border-top:1px solid #e2e8f0;"><span style="color:#94a3b8;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">👥 Lead Facilitators</span>${opts.assignments.map(a => `<div style="margin-top:8px;"><p style="margin:0;color:#6d28d9;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;">${a.role}</p>${a.members.map(m => `<p style="margin:3px 0 0;color:#1e293b;font-size:13px;font-weight:500;">${m.name}</p>`).join('')}</div>`).join('')}</td></tr>` : ""}
                  ${opts.worshipLeader ? `<tr><td style="padding:10px 0;border-top:1px solid #e2e8f0;"><span style="color:#94a3b8;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">🎤 Worship Leader</span><p style="margin:4px 0 0;color:#1e293b;font-size:15px;font-weight:600;">${opts.worshipLeader.name}</p></td></tr>` : ""}
                  ${opts.backupSingers && opts.backupSingers.length > 0 ? `<tr><td style="padding:10px 0;border-top:1px solid #e2e8f0;"><span style="color:#94a3b8;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">🎙️ Backup Singers</span>${opts.backupSingers.map(m => `<p style="margin:4px 0 0;color:#1e293b;font-size:14px;font-weight:500;">${m.name}${m.role ? ` <span style="color:#7c3aed;font-size:12px;font-weight:600;">(${m.role})</span>` : ""}</p>`).join("")}</td></tr>` : ""}
                  ${opts.musicians && opts.musicians.length > 0 ? `<tr><td style="padding:10px 0;border-top:1px solid #e2e8f0;"><span style="color:#94a3b8;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">🎸 Musicians</span>${opts.musicians.map(m => `<p style="margin:4px 0 0;color:#1e293b;font-size:14px;font-weight:500;">${m.name}${m.role ? ` <span style="color:#0891b2;font-size:12px;font-weight:600;">(${m.role})</span>` : ""}</p>`).join("")}</td></tr>` : ""}
                  ${opts.songLineup && (opts.songLineup.solemn || opts.songLineup.joyful) ? `<tr><td style="padding:10px 0;border-top:1px solid #e2e8f0;"><span style="color:#94a3b8;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">🎵 Song Lineup</span>${opts.songLineup.solemn ? `<p style="margin:6px 0 0;color:#1e293b;font-size:14px;font-weight:500;"><span style="display:inline-block;background:#ede9fe;color:#6d28d9;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;padding:2px 7px;border-radius:4px;margin-right:6px;">Solemn</span>${opts.songLineup.solemn}</p>` : ""}${opts.songLineup.joyful ? `<p style="margin:6px 0 0;color:#1e293b;font-size:14px;font-weight:500;"><span style="display:inline-block;background:#dcfce7;color:#166534;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;padding:2px 7px;border-radius:4px;margin-right:6px;">Joyful</span>${opts.songLineup.joyful}</p>` : ""}</td></tr>` : ""}
                  ${opts.notes?.trim() ? `<tr><td style="padding:10px 0;border-top:1px solid #e2e8f0;"><span style="color:#94a3b8;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;">📝 Notes</span><p style="margin:6px 0 0;color:#475569;font-size:14px;line-height:1.6;white-space:pre-wrap;">${opts.notes.trim()}</p></td></tr>` : ""}
                </table>
              </td></tr>
            </table>
            <!-- CTA -->
            <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;">
              <tr><td align="center">
                <a href="https://worshipflow.dev/?notif=new_event&id=${opts.scheduleId}&date=${opts.date}" style="display:inline-block;background:linear-gradient(135deg,#6d28d9,#4f46e5);color:#fff;text-decoration:none;padding:13px 36px;border-radius:10px;font-size:15px;font-weight:700;letter-spacing:0.2px;">View Schedule →</a>
              </td></tr>
            </table>
          </td>
        </tr>
        <!-- Footer -->
        <tr>
          <td style="padding:16px 32px;border-top:1px solid #e2e8f0;background:#f8fafc;text-align:center;">
            <p style="color:#94a3b8;font-size:12px;margin:0;">WorshipFlow · <a href="https://worshipflow.dev" style="color:#6d28d9;text-decoration:none;">worshipflow.dev</a> · You're receiving this because you're part of the worship team.</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

        // Use Resend batch API — all in ONE call, avoids Netlify 30s timeout
        const subject = `${emoji} ${actionLabel}: ${opts.eventName || "Worship Service"} — ${dateLabel}`;
        await resend.batch.send(
            emails.map(email => ({
                from: "WorshipFlow <no-reply@worshipflow.dev>",
                to: [email],
                subject,
                html: htmlBody,
            }))
        );
    } catch (err) {
        console.error("[Resend] Failed to send schedule email:", err);
    }
}

// ── Welcome Email ─────────────────────────────────────────────────────────────
async function sendWelcomeEmail(
    email: string,
    firstName: string,
) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return;
    try {
        const resend = new Resend(apiKey);
        const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#0f172a;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;padding:32px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#1e293b;border-radius:16px;overflow:hidden;">
        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#6d28d9,#4f46e5);padding:32px;text-align:center;">
            <h1 style="color:#fff;margin:0;font-size:26px;font-weight:700;">🎵 WorshipFlow</h1>
            <p style="color:#c4b5fd;margin:8px 0 0;font-size:14px;font-style:normal;">Glorify God In Every Flow</p>
          </td>
        </tr>
        <!-- Body -->
        <tr>
          <td style="padding:32px;">
            <p style="color:#f1f5f9;font-size:20px;font-weight:700;margin:0 0 4px;">Hi ${firstName}! 👋</p>
            <p style="color:#94a3b8;font-size:14px;margin:0 0 24px;">Great news — your access to <strong style="color:#e2e8f0;">WorshipFlow</strong> has been approved!</p>

            <p style="color:#64748b;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;margin:0 0 12px;">Here's what you can do inside the app:</p>
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;border-radius:12px;border:1px solid #334155;">
              <tr><td style="padding:20px 24px;">
                <p style="margin:0 0 10px;color:#e2e8f0;font-size:14px;">👤 See who's leading worship each service</p>
                <p style="margin:0 0 10px;color:#e2e8f0;font-size:14px;">🎸 Check musician assignments and instruments</p>
                <p style="margin:0 0 10px;color:#e2e8f0;font-size:14px;">🎵 View the song lineup for every service</p>
                <p style="margin:0 0 10px;color:#e2e8f0;font-size:14px;">📝 Read special notes from the team</p>
                <p style="margin:0;color:#e2e8f0;font-size:14px;">🔥 Stay updated on upcoming events</p>
              </td></tr>
            </table>

            <p style="color:#94a3b8;font-size:14px;margin:24px 0 8px;">Whenever a new schedule is posted, you'll receive a notification email — so you'll always know what's coming up <strong style="color:#e2e8f0;">before Sunday arrives</strong>.</p>
            <p style="color:#94a3b8;font-size:14px;margin:0 0 24px;">No more chasing updates in group chats! 🙌</p>

            <!-- CTA -->
            <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;">
              <tr><td align="center">
                <a href="https://worshipflow.dev" style="display:inline-block;background:linear-gradient(135deg,#6d28d9,#4f46e5);color:#fff;text-decoration:none;padding:12px 32px;border-radius:8px;font-size:14px;font-weight:600;">Open WorshipFlow →</a>
              </td></tr>
            </table>

            <!-- Closing -->
            <p style="color:#e2e8f0;font-size:14px;text-align:center;margin:0;">Blessings, The WorshipFlow Team 🎵</p>
          </td>
        </tr>
        <!-- Footer -->
        <tr>
          <td style="padding:16px 32px;border-top:1px solid #334155;text-align:center;">
            <p style="color:#475569;font-size:12px;margin:0;">WorshipFlow · worshipflow.dev · You're receiving this because you joined the worship team.</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
        await resend.emails.send({
            from: "WorshipFlow <no-reply@worshipflow.dev>",
            to: [email],
            subject: "🎵 Welcome to WorshipFlow — You're In!",
            html,
        });
    } catch (err) {
        console.error("[Resend] Failed to send welcome email:", err);
    }
}

function json(statusCode: number, body: unknown, extraHeaders: Record<string, string> = {}) {
    return {
        statusCode,
        headers: { "Content-Type": "application/json", ...extraHeaders },
        body: JSON.stringify(body),
    };
}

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

// ── Duplicate-detection helpers ─────────────────────────────────────────────

function normalizeText(s: string): string {
    return s.toLowerCase().replace(/[^a-z0-9]/g, "").trim();
}

/** Jaccard similarity on character trigrams — robust to minor spelling/spacing differences */
function trigramSimilarity(a: string, b: string): number {
    const trigrams = (s: string): Set<string> => {
        const set = new Set<string>();
        for (let i = 0; i < s.length - 2; i++) set.add(s.slice(i, i + 3));
        return set;
    };
    const ta = trigrams(normalizeText(a));
    const tb = trigrams(normalizeText(b));
    if (ta.size === 0 && tb.size === 0) return 1;
    if (ta.size === 0 || tb.size === 0) return 0;
    const intersection = [...ta].filter(t => tb.has(t)).length;
    const union = new Set([...ta, ...tb]).size;
    return intersection / union;
}

/** Lyrics containment: what fraction of the SHORTER song's key words appear in the longer one.
 *  This catches "I copied lyrics and added extra verses" — Jaccard would miss it. */
function lyricsContainment(a: string, b: string): number {
    const sectionHeaders = /\b(verse|chorus|bridge|pre[-\s]?chorus|outro|intro|tag|refrain|hook|interlude)\b/gi;
    const keyWords = (s: string): string[] =>
        s.toLowerCase()
         .replace(sectionHeaders, "")
         .split(/\s+/)
         .filter(w => w.length > 3);
    const wa = keyWords(a);
    const wb = keyWords(b);
    if (wa.length === 0 || wb.length === 0) return 0;
    const smaller = wa.length <= wb.length ? wa : wb;
    const largerSet = new Set(wa.length <= wb.length ? wb : wa);
    const matches = smaller.filter(w => largerSet.has(w)).length;
    return matches / smaller.length;
}

/** Multi-signal duplicate score: returns 0-1. ≥ 0.65 → flag as duplicate. */
function songDuplicateScore(
    incoming: { title: string; artist: string; tags: string[]; lyrics: string },
    existing:  { title: string; artist: string; tags: string[]; lyrics: string }
): number {
    // Title (35%): fuzzy via trigrams
    const titleScore = trigramSimilarity(incoming.title, existing.title);
    // Artist (25%): fuzzy via trigrams
    const artistScore = trigramSimilarity(incoming.artist, existing.artist);
    // Tags (15%): intersection ratio over union
    const ta = new Set(incoming.tags.map((t: string) => t.toLowerCase()));
    const tb = new Set(existing.tags.map((t: string) => t.toLowerCase()));
    const tagIntersect = [...ta].filter(t => tb.has(t)).length;
    const tagUnion = new Set([...ta, ...tb]).size;
    const tagScore = tagUnion > 0 ? tagIntersect / tagUnion : 0;
    // Lyrics (25%): containment — catches added-lines duplicates
    const lyricsScore = lyricsContainment(incoming.lyrics, existing.lyrics);

    return titleScore * 0.35 + artistScore * 0.25 + tagScore * 0.15 + lyricsScore * 0.25;
}

function duplicateSignalSummary(score: number, t: number, a: number, tag: number, l: number): string {
    const parts: string[] = [];
    if (t >= 0.8)   parts.push("title");
    if (a >= 0.8)   parts.push("artist");
    if (tag >= 0.8) parts.push("tags");
    if (l >= 0.75)  parts.push("lyrics");
    return parts.length ? parts.join(", ") : "overall similarity";
}

// ── Notification helper ─────────────────────────────────────────────────────
// Send FCM push to relevant devices
async function sendPush(firestore: FirebaseFirestore.Firestore | null, payload: {
    title: string; body: string; actorUserId?: string; targetAudience: string;
    targetUserId?: string; type?: string; resourceId?: string; resourceDate?: string;
}) {
    if (!firestore) return;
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
            // Never push to the actor themselves
            if (payload.actorUserId && tokenUserId === payload.actorUserId) return;
            // Direct push — only send to the specific target user
            if (payload.targetUserId && tokenUserId !== payload.targetUserId) return;
            if (payload.targetAudience === "admin_only" && role !== "admin") return;
            if (payload.targetAudience === "non_member" && role === "member") return;
            tokens.push(token);
        });
        if (tokens.length === 0) return;

        // Build deep-link URL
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
                data: {
                    type: payload.type || "",
                    resourceId: payload.resourceId || "",
                    resourceDate: payload.resourceDate || "",
                    deepLink,
                },
                notification: { title: payload.title, body: payload.body },
                webpush: {
                    notification: { title: payload.title, body: payload.body, icon: "/icon-192x192.png", badge: "/favicon-32.png", vibrate: [200, 100, 200] },
                    fcmOptions: { link: deepLink },
                },
            });
            response.responses.forEach((r, idx) => {
                if (!r.success && (r.error?.code === "messaging/invalid-registration-token" || r.error?.code === "messaging/registration-token-not-registered")) {
                    firestore.collection("fcm_tokens").where("token", "==", batch[idx]).get()
                        .then(snap => snap.docs.forEach(d => d.ref.delete())).catch(() => { });
                }
            });
        }
    } catch (e) { console.error("Push send failed:", e); }
}

async function writeNotif(firestore: FirebaseFirestore.Firestore | null, payload: {
    type: string; message: string; subMessage: string;
    actorName: string; actorPhoto: string; actorUserId?: string; targetAudience: string;
    targetUserId?: string; resourceId?: string; resourceType?: string; resourceDate?: string;
}) {
    if (!firestore) return;
    try {
        await firestore.collection("notifications").add({
            ...payload, readBy: [], deletedBy: [],
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        await sendPush(firestore, { title: payload.message, body: payload.subMessage, actorUserId: payload.actorUserId, targetAudience: payload.targetAudience, targetUserId: payload.targetUserId, type: payload.type, resourceId: payload.resourceId, resourceDate: payload.resourceDate });
    } catch (e) { console.error("notif write failed", e); }
}

export const handler: Handler = async (event: HandlerEvent, _context: HandlerContext) => {
    // ─── EARLY: OCR Preaching — checked FIRST using event.path directly ──────────
    // This runs before rawPath parsing to guarantee matching regardless of how
    // Netlify delivers the path (with or without /api/ prefix, etc.)
    const isOcrPreachingRoute =
        event.path === "/api/ocr-preaching" ||
        event.path === "/ocr-preaching" ||
        event.path.endsWith("/ocr-preaching") ||
        event.path.includes("/ocr-preaching");
    if (isOcrPreachingRoute && event.httpMethod === "POST") {
        try {
            let earlyBody: Record<string, any> = {};
            try {
                const rb = event.isBase64Encoded && event.body
                    ? Buffer.from(event.body, "base64").toString("utf-8")
                    : event.body;
                earlyBody = rb ? JSON.parse(rb) : {};
            } catch { earlyBody = {}; }

            const { imageUrl } = earlyBody as { imageUrl?: string };
            if (!imageUrl) return json(400, { error: "imageUrl required" });
            if (!process.env.GEMINI_API_KEY) return json(500, { error: "OCR not configured (missing API key)" });

            // Fetch image server-side — bypasses client CORS on Firebase Storage URLs
            const imgRes = await fetch(imageUrl);
            if (!imgRes.ok) {
                console.error("[ocr-preaching] Failed to fetch image:", imgRes.status);
                return json(502, { error: "Failed to fetch image from URL" });
            }
            const arrayBuf = await imgRes.arrayBuffer();
            const base64Data = Buffer.from(arrayBuf).toString("base64");
            const ext = imageUrl.split("?")[0].split(".").pop()?.toLowerCase() ?? "jpg";
            const mimeMap: Record<string, string> = {
                jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
                gif: "image/gif", webp: "image/webp", bmp: "image/bmp",
            };
            const mimeType = mimeMap[ext] ?? "image/jpeg";

            const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
            const response = await ai.models.generateContent({
                model: "gemini-3.8-flash",
                contents: [{ role: "user", parts: [
                    { inlineData: { data: base64Data, mimeType } },
                    { text: `You are a precise sermon document transcriber. Extract ALL visible text from this image EXACTLY as it appears, preserving:\n- Every section heading (e.g. "Introduction:", "Key Points:", "Conclusion:")\n- Every scripture reference and Bible verse\n- Every bullet point, note, or outline item\n- Every annotation, emphasis, or formatting cue\n- Empty lines between sections for spacing\n\nRules:\n- Do NOT skip any visible text.\n- Do NOT add, invent, or summarize anything.\n- Do NOT use Markdown formatting (no **, no ##, no bullets unless they appear in the original).\n- Output ONLY the plain text transcription, nothing else.` },
                ]}],
            });
            let rawText = "";
            try {
                rawText = response.candidates?.[0]?.content?.parts
                    ?.filter((p: any) => typeof p.text === "string")
                    ?.map((p: any) => p.text as string)
                    ?.join("") ?? "";
                if (!rawText) rawText = (response as any).text ?? "";
            } catch { /* no usable text */ }
            return json(200, { ok: true, text: rawText.replace(/\*\*/g, "").trim() });
        } catch (e: any) {
            console.error("[ocr-preaching EARLY]", e?.message ?? e);
            return json(500, { error: "OCR failed", detail: e?.message });
        }
    }

    // Parse path: strip /.netlify/functions/api OR /api prefix
    const rawPath = event.path
        .replace(/^\/\.netlify\/functions\/api/, "")
        .replace(/^\/api/, "") || "/";
    const method = event.httpMethod;
    // Netlify may base64-encode large bodies — decode first to get the raw string
    let body: Record<string, any> = {};
    try {
      const rawBody = event.isBase64Encoded && event.body
        ? Buffer.from(event.body, "base64").toString("utf-8")
        : event.body;
      body = rawBody ? JSON.parse(rawBody) : {};
    } catch (e) {
      console.error("Body parse error:", e);
      body = {};
    }

    const firestore = getDb();
    if (!firestore && rawPath !== "/auth/check") {
        return json(500, { error: "Firebase not configured in Netlify environment variables." });
    }

    // ─── AUTH ────────────────────────────────────────────────────────────────────
    const checkEmail = event.queryStringParameters?.email ?? "";
    // The owner's address, used by the role check and by the sign-in check below
        const ADMIN_EMAIL = "jayfullsnackdev@gmail.com";
    if (rawPath === "/auth/check" && method === "GET") {
        if (!checkEmail) return json(400, { error: "Missing email" });
        if (checkEmail === ADMIN_EMAIL) return json(200, { approved: true, role: "admin" });
        try {
            const doc = await firestore?.collection("approved_users").doc(checkEmail).get();
            if (doc?.exists) return json(200, { approved: true, role: doc.data()?.role ?? "member" });
            return json(200, { approved: false });
        } catch { return json(200, { approved: false }); }
    }

    // ─── SIGN-IN CHECK ───────────────────────────────────────────────────────────
    // The email proven by the Google sign-in token the app sends, whether or not it is on the team
    const signedInEmail = async (): Promise<string | null> => {
        const token = (event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer /, "");
        if (!token) return null;
        try { return (await admin.auth().verifyIdToken(token)).email ?? null; }
        catch (e) { console.error("sign-in check failed:", e); return null; }
    };
    // Who is asking. Null if not signed in or not on the team.
    const caller = async (): Promise<{ email: string; isAdmin: boolean } | null> => {
        try {
            const email = await signedInEmail();
            if (!email) return null;
            if (email === ADMIN_EMAIL) return { email, isAdmin: true };
            const doc = await firestore?.collection("approved_users").doc(email).get();
            if (!doc?.exists) return null;
            return { email, isAdmin: doc.data()?.role === "admin" };
        } catch (e) { console.error("sign-in check failed:", e); return null; }
    };

    // Managing the team is for admins only
    const TEAM_ADMIN_ROUTES = ["/auth/approve", "/auth/pending", "/auth/users", "/auth/revoke", "/auth/revoke-pending", "/auth/update-role", "/welcome-blast"];
    if (TEAM_ADMIN_ROUTES.includes(rawPath) && !(await caller())?.isAdmin) {
        return json(403, method === "GET" ? [] : { error: "Admins only. Please reload and sign in again." });
    }

    if (rawPath === "/auth/approve" && method === "POST") {
        const { email, role = "member" } = body;
        if (!email) return json(400, { error: "Missing email" });
        // Read pending doc FIRST (before deleting) so we have the user's name for the welcome email
        const pendingDoc = firestore
            ? await firestore.collection("pending_users").doc(email).get().catch(() => null)
            : null;
        const pendingName = (pendingDoc?.data()?.name as string) || "";
        await firestore?.collection("approved_users").doc(email).set({ email, role, approvedAt: new Date().toISOString() });
        // Remove from pending once approved
        await firestore?.collection("pending_users").doc(email).delete().catch(() => { });
        // Send auto-welcome email to the newly approved member
        const firstName = pendingName.split(" ")[0] || email.split("@")[0];
        sendWelcomeEmail(email, firstName); // fire-and-forget
        return json(200, { success: true });
    }

    if (rawPath === "/welcome-blast" && method === "POST") {
        if (!firestore) return json(500, { error: "DB unavailable" });
        const apiKey = process.env.RESEND_API_KEY;
        if (!apiKey) return json(500, { error: "Email not configured" });
        const resend = new Resend(apiKey);
        const snap = await firestore.collection("approved_users").get();

        // Build welcome email HTML for a given first name
        const buildHtml = (firstName: string) => `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#0f172a;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;padding:32px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#1e293b;border-radius:16px;overflow:hidden;">
        <tr><td style="background:linear-gradient(135deg,#6d28d9,#4f46e5);padding:32px;text-align:center;">
          <h1 style="color:#fff;margin:0;font-size:26px;font-weight:700;">🎵 WorshipFlow</h1>
          <p style="color:#c4b5fd;margin:8px 0 0;font-size:14px;">Glorify God In Every Flow</p>
        </td></tr>
        <tr><td style="padding:32px;">
          <p style="color:#f1f5f9;font-size:20px;font-weight:700;margin:0 0 4px;">Hi ${firstName}! 👋</p>
          <p style="color:#94a3b8;font-size:14px;margin:0 0 24px;">Great news — your access to <strong style="color:#e2e8f0;">WorshipFlow</strong> has been approved!</p>
          <p style="color:#64748b;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;margin:0 0 12px;">Here's what you can do inside the app:</p>
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;border-radius:12px;border:1px solid #334155;">
            <tr><td style="padding:20px 24px;">
              <p style="margin:0 0 10px;color:#e2e8f0;font-size:14px;">👤 See who's leading worship each service</p>
              <p style="margin:0 0 10px;color:#e2e8f0;font-size:14px;">🎸 Check musician assignments and instruments</p>
              <p style="margin:0 0 10px;color:#e2e8f0;font-size:14px;">🎵 View the song lineup for every service</p>
              <p style="margin:0 0 10px;color:#e2e8f0;font-size:14px;">📝 Read special notes from the team</p>
              <p style="margin:0;color:#e2e8f0;font-size:14px;">🔥 Stay updated on upcoming events</p>
            </td></tr>
          </table>
          <p style="color:#94a3b8;font-size:14px;margin:24px 0 8px;">Whenever a new schedule is posted, you'll receive a notification email — so you'll always know what's coming up <strong style="color:#e2e8f0;">before Sunday arrives</strong>.</p>
          <p style="color:#94a3b8;font-size:14px;margin:0 0 24px;">No more chasing updates in group chats! 🙌</p>
          <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;">
            <tr><td align="center">
              <a href="https://worshipflow.dev" style="display:inline-block;background:linear-gradient(135deg,#6d28d9,#4f46e5);color:#fff;text-decoration:none;padding:12px 32px;border-radius:8px;font-size:14px;font-weight:600;">Open WorshipFlow →</a>
            </td></tr>
          </table>
          <p style="color:#e2e8f0;font-size:14px;text-align:center;margin:0;">Blessings, The WorshipFlow Team 🎵</p>
        </td></tr>
        <tr><td style="padding:16px 32px;border-top:1px solid #334155;text-align:center;">
          <p style="color:#475569;font-size:12px;margin:0;">WorshipFlow · worshipflow.dev · You're receiving this because you joined the worship team.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

        // Build one payload per recipient, then send all in a SINGLE batch call
        const batch: Parameters<typeof resend.batch.send>[0] = [];
        snap.forEach(doc => {
            const em = doc.data().email as string | undefined;
            const nm = doc.data().name as string | undefined;
            if (em && em.includes("@")) {
                const firstName = nm ? nm.split(" ")[0] : em.split("@")[0];
                batch.push({
                    from: "WorshipFlow <no-reply@worshipflow.dev>",
                    to: [em],
                    subject: "🎵 Welcome to WorshipFlow — You're In!",
                    html: buildHtml(firstName),
                });
            }
        });

        if (batch.length === 0) return json(200, { success: true, sent: 0 });
        await resend.batch.send(batch);
        return json(200, { success: true, sent: batch.length });
    }

    if (rawPath === "/auth/request" && method === "POST") {
        const { name = "", photo = "" } = body;
        // Only for the account that is signed in, never an address typed into the request
        const email = await signedInEmail();
        if (!email) return json(401, { error: "Please sign in" });

        // Already approved — skip everything
        const existing = await firestore?.collection("approved_users").doc(email).get();
        if (existing?.exists) return json(200, { skipped: true });

        // Already pending — silently update (name/photo may have changed) but DON'T
        // fire another notification. This stops spam when the user taps sign-in
        // multiple times or refreshes the login page.
        const pendingDoc = await firestore?.collection("pending_users").doc(email).get();
        const alreadyPending = pendingDoc?.exists ?? false;

        await firestore?.collection("pending_users").doc(email).set({
            email, name, photo,
            requestedAt: new Date().toISOString(),
        });

        if (!alreadyPending) {
            // Only notify admin on the FIRST request from this email
            // Awaited: Netlify can freeze the function once the response is returned
            await writeNotif(firestore, {
                type: "access_request",
                message: "New access request",
                subMessage: `${name || email} is requesting access to WorshipFlow`,
                actorName: name || email, actorPhoto: photo,
                targetAudience: "admin_only",
            });
        }

        return json(200, { success: true });
    }

    // GET /notifications
    if (rawPath === "/notifications" && method === "GET") {
        const role = event.queryStringParameters?.role || "member";
        const userId = event.queryStringParameters?.userId || "";
        try {
            const snap = await firestore?.collection("notifications").orderBy("createdAt", "desc").limit(50).get();
            const all = (snap?.docs || []).map(d => {
                const data = d.data() as Record<string, any>;
                const readBy: string[] = data.readBy || [];
                const deletedBy: string[] = data.deletedBy || [];
                return { id: d.id, ...data, isRead: readBy.includes(userId), _deletedBy: deletedBy, createdAt: data.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString() } as Record<string, any>;
            });
            const filtered = all.filter(n => {
                if (n["_deletedBy"].includes(userId)) return false; // soft-deleted
                
                // Personal notifications — only visible to the target user
                if (n["targetUserId"]) return n["targetUserId"] === userId;
                // Direct (Planner): only the specific recipient sees this
                if (n["targetAudience"] === "direct") return n["recipientId"] === userId;

                if (userId && n["actorUserId"] === userId) return false; // self-exclusion

                if (n["targetAudience"] === "all") return true;
                if (n["targetAudience"] === "admin_only") return role === "admin";
                if (n["targetAudience"] === "non_member") return role !== "member";
                return false;
            });
            return json(200, filtered);
        } catch { return json(200, []); }
    }

    // PATCH /notifications/read
    if (rawPath === "/notifications/read" && method === "PATCH") {
        const { userId, notifId } = body;
        if (!userId) return json(400, { error: "userId required" });
        try {
            if (notifId) {
                await firestore?.collection("notifications").doc(notifId).update({ readBy: admin.firestore.FieldValue.arrayUnion(userId) });
            } else {
                const snap = await firestore?.collection("notifications").get();
                const batch = firestore?.batch();
                snap?.docs.forEach(d => batch?.update(d.ref, { readBy: admin.firestore.FieldValue.arrayUnion(userId) }));
                await batch?.commit();
            }
            return json(200, { success: true });
        } catch { return json(500, { error: "Failed" }); }
    }

    // PATCH /notifications/unread
    if (rawPath === "/notifications/unread" && method === "PATCH") {
        const { userId, notifId } = body;
        if (!userId || !notifId) return json(400, { error: "userId and notifId required" });
        try {
            await firestore?.collection("notifications").doc(notifId).update({ readBy: admin.firestore.FieldValue.arrayRemove(userId) });
            return json(200, { success: true });
        } catch { return json(500, { error: "Failed" }); }
    }

    // DELETE /notifications/clear-all — soft delete all for user
    if (rawPath === "/notifications/clear-all" && method === "DELETE") {
        const { userId } = body;
        if (!userId) return json(400, { error: "userId required" });
        try {
            const snap = await firestore?.collection("notifications").get();
            const batch = firestore?.batch();
            snap?.docs.forEach(d => batch?.update(d.ref, { deletedBy: admin.firestore.FieldValue.arrayUnion(userId) }));
            await batch?.commit();
            return json(200, { success: true });
        } catch { return json(500, { error: "Failed" }); }
    }

    // DELETE /notifications/:id — soft delete one for user
    const notifDeleteMatch = rawPath.match(/^\/notifications\/([^/]+)$/);
    if (notifDeleteMatch && method === "DELETE") {
        const id = notifDeleteMatch[1];
        const { userId } = body;
        if (!userId) return json(400, { error: "userId required" });
        try {
            await firestore?.collection("notifications").doc(id).update({ deletedBy: admin.firestore.FieldValue.arrayUnion(userId) });
            return json(200, { success: true });
        } catch { return json(500, { error: "Failed" }); }
    }

    // ── POST /assembly-call ─────────────────────────────────────────────────────
    // Admin-only: blast a high-priority push to ALL registered devices + writes
    // a permanent in-app notification. 5-minute cooldown enforced server-side.
    // testMode=true → only sends to the caller's own FCM token, no cooldown.
    if (rawPath === "/assembly-call" && method === "POST") {
        const { callerName, callerPhoto, callerId, message, testMode } = body;
        if (!callerId) return json(401, { error: "Unauthorized" });

        try {
            const isTest = testMode === true;
            const alertMessage = message?.trim() ||
                "Guys, we're starting practice now. Where are you? Please go to the worship hall already!";
            const now = admin.firestore.FieldValue.serverTimestamp();

            // ── Cooldown check — skipped in test mode ───────────────────────
            if (!isTest) {
                const cooldownDoc = await firestore?.collection("assembly_cooldown").doc("global").get();
                if (cooldownDoc?.exists) {
                    const lastAt = cooldownDoc.data()?.lastCalledAt?.toMillis?.() ?? 0;
                    const diffMs = Date.now() - lastAt;
                    if (diffMs < 1 * 60 * 1000) {
                        const remaining = Math.ceil((1 * 60 * 1000 - diffMs) / 1000);
                        return json(429, { error: `Assembly call on cooldown. Try again in ${remaining}s.`, remaining });
                    }
                }
            }

            // ── Fetch tokens + write cooldown in parallel (independent ops) ──
            const [tokensSnap] = await Promise.all([
                firestore?.collection("fcm_tokens").get(),
                isTest
                    ? Promise.resolve()
                    : firestore?.collection("assembly_cooldown").doc("global").set({
                          lastCalledAt: now, callerId, callerName,
                      }),
            ]);

            const tokens: string[] = [];
            tokensSnap?.docs.forEach(doc => {
                const data = doc.data();
                const t: string = data.token;
                if (!t) return;
                if (isTest && data.userId !== callerId) return; // test: my token only
                tokens.push(t);
            });

            const notifTitle = isTest ? "🧪 TEST — Assembly Call" : "🚨 ASSEMBLY CALL";

            // ── Fire FCM + write in-app notif in parallel ────────────────────
            const fcmPromise = tokens.length > 0
                ? (async () => {
                    for (let i = 0; i < tokens.length; i += 500) {
                        const batch = tokens.slice(i, i + 500);
                        const resp = await admin.messaging().sendEachForMulticast({
                            tokens: batch,
                            notification: { title: notifTitle, body: alertMessage },
                            android: {
                                priority: "high",
                                notification: {
                                    channelId: "assembly_call",
                                    priority: "max",
                                    defaultSound: true,
                                    defaultVibrateTimings: true,
                                },
                            },
                            apns: {
                                headers: { "apns-priority": "10" },
                                payload: { aps: { sound: "default", badge: 1 } },
                            },
                            webpush: {
                                notification: {
                                    title: notifTitle,
                                    body: alertMessage,
                                    icon: "/icon-192x192.png",
                                    badge: "/favicon-32.png",
                                    vibrate: [300, 100, 300, 100, 300, 100, 300],
                                    requireInteraction: true,
                                },
                                fcmOptions: { link: "/" },
                            },
                            data: { type: "assembly_call", deepLink: "/" },
                        });
                        // Prune dead tokens (fire-and-forget)
                        resp.responses.forEach((r, idx) => {
                            if (!r.success && (
                                r.error?.code === "messaging/invalid-registration-token" ||
                                r.error?.code === "messaging/registration-token-not-registered"
                            )) {
                                firestore?.collection("fcm_tokens")
                                    .where("token", "==", batch[idx]).get()
                                    .then(snap => snap.docs.forEach(d => d.ref.delete()))
                                    .catch(() => {});
                            }
                        });
                    }
                })()
                : Promise.resolve();

            const notifPromise = firestore?.collection("notifications").add({
                type: "assembly_call",
                message: notifTitle,
                subMessage: isTest ? `[TEST] ${alertMessage}` : alertMessage,
                actorName: callerName || "Admin",
                actorPhoto: callerPhoto || "",
                actorUserId: callerId,
                targetAudience: isTest ? "admin_only" : "all",
                readBy: [], deletedBy: [],
                createdAt: now,
            });

            // Both fire simultaneously — respond as soon as both settle
            await Promise.all([fcmPromise, notifPromise]);

            return json(200, { success: true, pushed: tokens.length, testMode: isTest });
        } catch (e: any) {
            console.error("Assembly call failed:", e);
            return json(500, { error: "Failed to send assembly call" });
        }
    }

    // GET /assembly-cooldown — check remaining cooldown seconds for the UI countdown
    if (rawPath === "/assembly-cooldown" && method === "GET") {
        try {
            const doc = await firestore?.collection("assembly_cooldown").doc("global").get();
            if (!doc?.exists) return json(200, { remaining: 0 });
            const lastAt = doc.data()?.lastCalledAt?.toMillis?.() ?? 0;
            const remaining = Math.max(0, Math.ceil((1 * 60 * 1000 - (Date.now() - lastAt)) / 1000));
            return json(200, { remaining });
        } catch { return json(200, { remaining: 0 }); }
    }

    // GET /assembly-token-check?userId=... — count how many FCM tokens exist for a specific user
    // Used by the Assembly Bell diagnostic panel so admins can confirm their phone is registered.
    if (rawPath === "/assembly-token-check" && method === "GET") {
        const uid = event.queryStringParameters?.userId || "";
        if (!uid) return json(400, { error: "userId required" });
        try {
            const snap = await firestore?.collection("fcm_tokens")
                .where("userId", "==", uid).get();
            return json(200, { count: snap?.size ?? 0 });
        } catch { return json(200, { count: 0 }); }
    }

    // GET /push-status — admin view: cross-reference approved_users with fcm_tokens + prompt status
    if (rawPath === "/push-status" && method === "GET") {
        if (!firestore) return json(500, { error: "DB unavailable" });
        try {
            const [usersSnap, tokensSnap, promptSnap] = await Promise.all([
                firestore.collection("approved_users").get(),
                firestore.collection("fcm_tokens").get(),
                firestore.collection("push_prompt_status").get(),
            ]);

            // userId → device count
            const tokensByUserId: Record<string, number> = {};
            tokensSnap.docs.forEach(doc => {
                const uid: string = doc.data().userId || "";
                if (uid) tokensByUserId[uid] = (tokensByUserId[uid] || 0) + 1;
            });

            // email → userId fallback (tokens store userId)
            const emailToUserId: Record<string, string> = {};
            tokensSnap.docs.forEach(doc => {
                const d = doc.data();
                if (d.email && d.userId) emailToUserId[d.email] = d.userId;
            });

            // userId → prompt interaction data
            const promptByUserId: Record<string, any> = {};
            promptSnap.docs.forEach(doc => {
                promptByUserId[doc.id] = doc.data();
            });

            const results = usersSnap.docs.map(doc => {
                const d = doc.data();
                const email: string = d.email || doc.id;
                const userId: string = d.userId || emailToUserId[email] || "";
                const deviceCount = userId ? (tokensByUserId[userId] || 0) : 0;
                const prompt = userId ? (promptByUserId[userId] || null) : null;
                return {
                    email,
                    userId,
                    name: d.name || "",
                    photo: d.photo || "",
                    role: d.role || "member",
                    deviceCount,
                    promptStatus: prompt?.status || "never_prompted",
                    skipCount: prompt?.skipCount || 0,
                    lastSeenAt: prompt?.lastSeenAt || null,
                    lastPromptType: prompt?.lastPromptType || null, // "banner" | "forced_modal"
                    browserBlocked: prompt?.browserBlocked || false,
                };
            });

            // Sort: blocked first, then 0-device skippers, then covered
            results.sort((a, b) => {
                const score = (u: typeof a) => {
                    if (u.browserBlocked) return 0;
                    if (u.deviceCount === 0 && u.skipCount >= 2) return 1;
                    if (u.deviceCount === 0) return 2;
                    return 3;
                };
                const diff = score(a) - score(b);
                if (diff !== 0) return diff;
                return a.email.localeCompare(b.email);
            });

            return json(200, results);
        } catch (e) {
            console.error("push-status error:", e);
            return json(500, { error: "Failed to fetch push status" });
        }
    }

    // POST /push-prompt-status — record how a user interacted with the notification prompt
    // Called from usePushNotifications on every skip/enable/blocked event
    if (rawPath === "/push-prompt-status" && method === "POST") {
        if (!firestore) return json(500, { error: "DB unavailable" });
        const { userId, status, skipCount, lastPromptType, browserBlocked } = body;
        if (!userId) return json(400, { error: "userId required" });
        try {
            await firestore.collection("push_prompt_status").doc(userId).set({
                userId,
                status,                  // "enabled" | "skipped" | "blocked" | "never_prompted"
                skipCount: skipCount || 0,
                lastPromptType: lastPromptType || null,  // "banner" | "forced_modal"
                browserBlocked: browserBlocked || false,
                lastSeenAt: admin.firestore.FieldValue.serverTimestamp(),
            }, { merge: true });
            return json(200, { success: true });
        } catch (e) {
            return json(500, { error: "Failed to save prompt status" });
        }
    }

    // POST /poke — admin sends a poke to a specific online user
    // Stores the poke in Firestore AND sends an FCM push to their devices
    if (rawPath === "/poke" && method === "POST") {
        if (!firestore) return json(500, { error: "DB unavailable" });
        const { fromName, fromPhoto, fromId, toUserId, toName, message } = body;
        if (!fromId || !toUserId) return json(400, { error: "fromId and toUserId required" });

        const pokeMessages = [
            "👉 Poke! Are you still there?",
            "👋 Hey, someone's looking for you!",
            "😄 You just got poked!",
            "🎉 Surprise! Someone poked you!",
            "🙃 Wake up! You've been poked!",
        ];
        const pokeMsg = message?.trim() || pokeMessages[Math.floor(Math.random() * pokeMessages.length)];

        try {
            // Store poke in Firestore so the user's app can pick it up via polling
            await firestore.collection("pokes").add({
                fromId,
                fromName: fromName || "Admin",
                fromPhoto: fromPhoto || "",
                toUserId,
                toName: toName || "",
                message: pokeMsg,
                seen: false,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // Also blast an FCM push to all that user's devices (instant if app is closed)
            const tokensSnap = await firestore.collection("fcm_tokens")
                .where("userId", "==", toUserId).get();
            const tokens: string[] = tokensSnap.docs.map(d => d.data().token).filter(Boolean);

            if (tokens.length > 0) {
                await admin.messaging().sendEachForMulticast({
                    tokens,
                    notification: { title: `👉 ${fromName || "Admin"} poked you!`, body: pokeMsg },
                    data: { type: "poke", fromId, fromName: fromName || "" },
                    webpush: {
                        notification: {
                            icon: fromPhoto || "/icon-192x192.png",
                            badge: "/favicon-32.png",
                            tag: "worshipflow-poke",
                        },
                    },
                });
            }

            return json(200, { success: true, message: pokeMsg });
        } catch (e) {
            console.error("poke error:", e);
            return json(500, { error: "Failed to send poke" });
        }
    }

    // GET /poke/pending?userId= — fetch unseen pokes for a user, then mark them seen
    if (rawPath === "/poke/pending" && method === "GET") {
        if (!firestore) return json(500, { error: "DB unavailable" });
        const uid = event.queryStringParameters?.userId || "";
        if (!uid) return json(400, { error: "userId required" });
        try {
            // Query only on toUserId (auto-indexed single field — no composite index needed).
            // Filter seen=false in-memory to avoid any index requirements.
            const snap = await firestore.collection("pokes")
                .where("toUserId", "==", uid)
                .get();
            if (snap.empty) return json(200, []);

            const unseenDocs = snap.docs.filter(d => d.data().seen === false);
            if (unseenDocs.length === 0) return json(200, []);

            const pokes = unseenDocs
                .map(d => ({ id: d.id, ...d.data() }))
                .sort((a: any, b: any) => (a.createdAt?._seconds ?? 0) - (b.createdAt?._seconds ?? 0));

            // Mark all unseen as seen
            const batch = firestore.batch();
            unseenDocs.forEach(d => batch.update(d.ref, { seen: true }));
            await batch.commit();

            return json(200, pokes);
        } catch (e) {
            console.error("[poke/pending] error:", e);
            return json(200, []);
        }
    }

    // POST /fcm-token — store FCM push token for a user
    // IMPORTANT: each device gets its own document so all devices receive pushes.
    // Doc ID = last 20 chars of token (unique per device) — avoids overwriting
    // the previous device's token when a new one registers.
    if (rawPath === "/fcm-token" && method === "POST") {
        const { userId, role, token, email } = body;
        if (!userId || !token) return json(400, { error: "userId and token required" });
        try {
            // Use a stable slice of the token as the doc key so:
            //   • Same device re-registering → updates (upserts) → no duplicates
            //   • Different device of same user → separate doc → multiple devices ✅
            const docId = `${userId}_${token.slice(-20)}`;
            await firestore?.collection("fcm_tokens").doc(docId).set({
                userId,
                email: (email || "").toLowerCase(),
                role: role || "member",
                token,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // Proactively prune stale tokens (60-day TTL, fire-and-forget)
            const cutoff = admin.firestore.Timestamp.fromMillis(Date.now() - 60 * 24 * 60 * 60 * 1000);
            firestore?.collection("fcm_tokens")
                .where("userId", "==", userId)
                .where("updatedAt", "<", cutoff)
                .get()
                .then(snap => {
                    if (!snap.empty) {
                        const pruneBatch = firestore!.batch();
                        snap.docs.forEach(d => pruneBatch.delete(d.ref));
                        return pruneBatch.commit();
                    }
                })
                .catch(() => { /* non-critical — silent */ });

            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to store token" }); }
    }

    // GET /api/user-flags — cross-device user flags stored in Firestore
    if (rawPath === "/user-flags" && method === "GET") {
        const userId = event.queryStringParameters?.userId || "";
        if (!userId) return json(200, {});
        try {
            const doc = await firestore?.collection("user_flags").doc(userId).get();
            return json(200, doc?.exists ? doc.data() : {});
        } catch (e) { return json(200, {}); }
    }

    if (rawPath === "/user-flags" && method === "POST") {
        const { userId, ...flags } = body;
        if (!userId) return json(400, { error: "userId required" });
        try {
            await firestore?.collection("user_flags").doc(userId).set(flags, { merge: true });
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to set flag" }); }
    }

    // ── Live Stage ─────────────────────────────────────────────────────────
    // GET /api/camp-status — disk-based checks only work on the local dev server.
    // On Netlify (serverless), there is no persistent filesystem, so we return a
    // sentinel { localServerOnly: true } so the UI can gracefully skip disk checks.
    if (rawPath === "/camp-status" && method === "GET") {
        return json(200, { localServerOnly: true, diskState: false, praise: false, worship: false, fadeImage: false });
    }

    // POST /api/live-push — always writes to Firestore directly.
    // No in-memory cache: Netlify runs multiple instances with separate memory,
    // so a cache on Instance A is invisible to Instance B handling OBS polls.
    // ⚠️ No auth — OBS browser source has no session.
    if (rawPath === "/live-push" && method === "POST") {
        if (!firestore) return json(500, { error: "DB unavailable" });
        try {
            // Use sub-millisecond precision so rapid song switches (clear → Song B)
            // never share the same updatedAt key and OBS dedup never skips correct lyrics.
            const state = { ...body, updatedAt: Date.now() * 1000 + Math.floor(Math.random() * 1000) };
            await firestore.collection("live_state").doc("current").set(state);
            return json(200, { ok: true });
        } catch (e) {
            console.error("live-push error:", e);
            return json(500, { error: "Failed to save live state" });
        }
    }

    // GET /api/live-state — always reads fresh from Firestore.
    // 30-min stale guard prevents old session lyrics from haunting OBS.
    // ⚠️ No auth — OBS browser source has no session.
    if (rawPath === "/live-state" && method === "GET") {
        const DEFAULT_HIDDEN = { visible: false, lines: [], songTitle: "", animStyle: "word-fade", updatedAt: 0 };
        const STALE_MS = 30 * 60 * 1000;
        if (!firestore) return json(200, DEFAULT_HIDDEN);
        try {
            const doc = await firestore.collection("live_state").doc("current").get();
            if (!doc.exists) return json(200, DEFAULT_HIDDEN);
            const raw = doc.data() as Record<string, unknown>;
            const age = Date.now() - ((raw.updatedAt as number) ?? 0);
            return json(200, age > STALE_MS ? DEFAULT_HIDDEN : raw);
        } catch (e) {
            console.error("live-state error:", e);
            return json(200, DEFAULT_HIDDEN);
        }
    }

    // ── Broadcasts ─────────────────────────────────────────────────────────
    if (rawPath === "/broadcasts" && method === "GET") {
        const who = await caller();
        if (!who) return json(401, null);
        const email = who.email;
        try {
            // No composite index — filter active only, sort in memory
            const snap = await firestore?.collection("broadcasts").where("active", "==", true).get();
            const docs = (snap?.docs || [])
                .map(d => { const data = d.data(); return { id: d.id, ...data, createdAt: data.createdAt?.toDate?.()?.toISOString() ?? null } as any; })
                .sort((a: any, b: any) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
            const now = Date.now();
            for (const data of docs) {
                // Schedule window: not yet started, or already ended
                if (data.scheduledStart && new Date(data.scheduledStart).getTime() > now) continue;
                if (data.scheduledEnd && new Date(data.scheduledEnd).getTime() < now) continue;
                const targets: string[] = data.targetEmails || [];
                if (!targets.includes("__all__") && !targets.includes(email)) continue;
                if (data.type === "whats_new" && (data.dismissedBy || []).includes(email)) continue;
                return json(200, data);
            }
            return json(200, null);
        } catch (e) { console.error("broadcast fetch error:", e); return json(200, null); }
    }

    if (rawPath === "/broadcasts/all" && method === "GET") {
        const who = await caller();
        if (!who) return json(401, []);
        try {
            // No composite index — fetch all, sort in memory
            const snap = await firestore?.collection("broadcasts").get();
            const sorted = (snap?.docs || [])
                .map(d => { const data = d.data(); return { id: d.id, ...data, createdAt: data.createdAt?.toDate?.()?.toISOString() ?? null } as any; })
                .sort((a: any, b: any) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
            if (who.isAdmin) return json(200, sorted);
            // Members see only what is live and meant for them, without anyone's email
            const now = Date.now();
            return json(200, sorted
                .filter((b: any) => b.active !== false
                    && !(b.scheduledStart && new Date(b.scheduledStart).getTime() > now)
                    && !(b.scheduledEnd && new Date(b.scheduledEnd).getTime() < now)
                    && ((b.targetEmails || []).includes("__all__") || (b.targetEmails || []).includes(who.email)))
                .map(({ targetEmails, dismissedBy, ...rest }: any) => rest));
        } catch (e) { return json(200, []); }
    }


    // GET /api/release-notes — auto-generate "What's New" from recent GitHub commits via Gemini AI
    if (rawPath === "/release-notes" && method === "GET") {
        if (!(await caller())?.isAdmin) return json(403, { error: "Admins only. Please reload and sign in again." });
        try {
            const REPO = "fullsnackdevj/remix_-worshipflow--1-";

            // 1. Fetch the 10 most recent commits (newest first)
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
                return json(503, { error: `GitHub API unavailable (status ${githubStatus}). Please wait a moment and try again.` });
            }

            // Helper: clean a raw commit message into readable text
            const cleanCommit = (msg: string): string => msg
                .replace(/^(feat|fix|chore|refactor|style|docs|test|perf|ci|build|hotfix)(\([^)]+\))?:\s*/i, "")
                .replace(/^checkpoint:\s*/i, "")
                .replace(/ -- .+$/, "")
                .trim()
                .replace(/^(.)/, (c: string) => c.toUpperCase());

            // 2. Try Gemini AI — gemini-1.5-flash has a separate quota from gemini-2.0-flash
            let aiSuccess = false;
            try {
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
                const bullets      = [...raw.matchAll(/^BULLET:\s*(.+)$/gm)].map((m: RegExpMatchArray) => m[1].trim());

                if (bullets.length > 0) {
                    aiSuccess = true;
                    const today = new Date().toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric" });
                    return json(200, {
                        title:        titleMatch?.[1]?.trim()   ?? `What's New — ${today}`,
                        message:      messageMatch?.[1]?.trim() ?? "Here's what's been updated for your team:",
                        bulletPoints: bullets,
                    });
                }
            } catch (aiErr: any) {
                console.warn("[release-notes] Gemini unavailable, falling back to commit parsing:", aiErr?.message);
            }

            // 3. Fallback: direct commit parsing — always use 5 most recent, no prefix filtering
            if (!aiSuccess) {
                const fallbackBullets = recentCommits
                    .slice(0, 5)
                    .map(cleanCommit)
                    .filter((b: string) => b.length > 5);

                const today = new Date().toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric" });
                return json(200, {
                    title:        `What's New — ${today}`,
                    message:      "Here's what's been updated for your team:",
                    bulletPoints: fallbackBullets.length > 0 ? fallbackBullets : ["New updates and improvements have been applied."],
                });
            }


        } catch (e: any) {
            console.error("[release-notes] Error:", e?.message ?? e);
            return json(500, { error: `Could not generate release notes: ${e?.message ?? "Unknown error"}` });
        }
    }




    // ── GET /api/lineup-listens?key=...&key=... — fetch listen data for track keys
    if (rawPath === "/lineup-listens" && method === "GET") {
        const keys = event.multiValueQueryStringParameters?.key ?? event.queryStringParameters?.key?.split(",") ?? [];
        if (!keys.length) return json(200, {});
        try {
            const result: Record<string, any[]> = {};
            await Promise.all(keys.map(async (k: string) => {
                const snap = await firestore?.collection("lineupListens").doc(k).get();
                result[k] = Array.isArray(snap?.data()?.listens) ? snap!.data()!.listens : [];
            }));
            return json(200, result);
        } catch (e) { return json(500, { error: "Failed to fetch listens" }); }
    }

    // ── GET /api/lineup-listens/leaderboard — top listeners across all tracks
    if (rawPath === "/lineup-listens/leaderboard" && method === "GET") {
        const cached = cacheGet("leaderboard");
        if (cached) return json(200, cached);
        // Test accounts — excluded from leaderboard permanently
        const TEST_EMAILS = new Set([
            "nthlastchild@gmail.com",
            "iclcproject8@gmail.com",
        ]);
        // Name-based fallback for old records that were written before email was stored
        const TEST_NAMES = new Set([
            "mel jun halichic",
        ]);
        try {
            const snap = await firestore?.collection("lineupListens").get();
            const tally: Record<string, { userId: string; name: string; photo: string; count: number }> = {};
            (snap?.docs ?? []).forEach(doc => {
                const listens: any[] = Array.isArray(doc.data()?.listens) ? doc.data().listens : [];
                listens.forEach((e: any) => {
                    if (!e?.userId) return;
                    // Skip test accounts — by email (new records) or by name (old records without email)
                    if (e.email && TEST_EMAILS.has(e.email.toLowerCase().trim())) return;
                    if (!e.email && e.name && TEST_NAMES.has(e.name.toLowerCase().trim())) return;
                    if (!tally[e.userId]) {
                        tally[e.userId] = { userId: e.userId, name: e.name || "Team Member", photo: e.photo || "", count: 0 };
                    }
                    // Use stored count if available (new records), otherwise treat as 1 (old records)
                    tally[e.userId].count += (e.count ?? 1);
                });
            });
            const sorted = Object.values(tally).sort((a, b) => b.count - a.count).slice(0, 10);
            cacheSet("leaderboard", sorted);
            return json(200, sorted);
        } catch (e) { return json(500, { error: "Failed to fetch leaderboard" }); }
    }

    // ── GET /api/lineup-listens?key=...&key=... — fetch listen data for track keys
    if (rawPath === "/lineup-listens" && method === "POST") {
        const { key, action, entry, songId, songTitle, mood, eventName, eventDate } = body;
        if (!key || !action || !entry?.userId) return json(400, { error: "Missing fields" });
        try {
            const ref = firestore?.collection("lineupListens").doc(key);
            const snap = await ref?.get();
            const current: any[] = Array.isArray(snap?.data()?.listens) ? snap!.data()!.listens : [];
            let updated: any[];
            if (action === "add") {
                // Find existing entry for this user (if any) and increment their count
                const existing = current.find((e: any) => e.userId === entry.userId);
                const newCount = (existing?.count ?? 0) + 1;
                const newEntry = { ...entry, count: newCount };
                updated = [...current.filter((e: any) => e.userId !== entry.userId), newEntry];
            } else {
                // remove
                updated = current.filter((e: any) => e.userId !== entry.userId);
            }
            await ref?.set({ songId, songTitle, mood, eventName, eventDate, listens: updated }, { merge: true });
            return json(200, { success: true, count: updated.length });
        } catch (e) { return json(500, { error: "Failed to update listen" }); }
    }

    if (rawPath === "/broadcasts" && method === "POST") {
        if (!(await caller())?.isAdmin) return json(403, { error: "Admins only" });
        const { type, title, message, bulletPoints, targetEmails, scheduledStart, scheduledEnd } = body;
        if (!type || !title || !targetEmails) return json(400, { error: "Missing fields" });
        try {
            const ref = await firestore?.collection("broadcasts").add({
                type, title, message: message || "", bulletPoints: bulletPoints || [],
                targetEmails, active: true, dismissedBy: [],
                ...(scheduledStart ? { scheduledStart } : {}),
                ...(scheduledEnd ? { scheduledEnd } : {}),
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
            });
            return json(201, { id: ref?.id });
        } catch (e) { return json(500, { error: "Failed to create" }); }
    }

    const broadcastMatch = rawPath.match(/^\/broadcasts\/([^/]+)$/);
    if (broadcastMatch) {
        const bId = broadcastMatch[1];
        if (!(await caller())?.isAdmin) return json(403, { error: "Admins only" });
        if (method === "PATCH") {
            try { await firestore?.collection("broadcasts").doc(bId).update({ active: body.active }); return json(200, { success: true }); }
            catch (e) { return json(500, { error: "Failed" }); }
        }
        if (method === "PUT") {
            const { title, message, bulletPoints, targetEmails, type, scheduledStart, scheduledEnd } = body;
            if (!title?.trim()) return json(400, { error: "Title is required" });
            try {
                await firestore?.collection("broadcasts").doc(bId).update({
                    title: title.trim(), message: message || "", bulletPoints: bulletPoints || [],
                    targetEmails: targetEmails || ["__all__"], type,
                    // An empty time removes the saved one
                    scheduledStart: scheduledStart || admin.firestore.FieldValue.delete(),
                    scheduledEnd: scheduledEnd || admin.firestore.FieldValue.delete(),
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });
                return json(200, { success: true });
            } catch (e) { return json(500, { error: "Failed to update broadcast" }); }
        }
        if (method === "DELETE") {
            try { await firestore?.collection("broadcasts").doc(bId).delete(); return json(200, { success: true }); }
            catch (e) { return json(500, { error: "Failed" }); }
        }
    }

    const dismissMatch = rawPath.match(/^\/broadcasts\/([^/]+)\/dismiss$/);
    if (dismissMatch && method === "POST") {
        const bId = dismissMatch[1];
        const email = (await caller())?.email;
        if (!email) return json(401, { error: "Please sign in" });
        try {
            await firestore?.collection("broadcasts").doc(bId).update({ dismissedBy: admin.firestore.FieldValue.arrayUnion(email) });
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed" }); }
    }

    if (rawPath === "/auth/pending" && method === "GET") {
        const snap = await firestore?.collection("pending_users").orderBy("requestedAt", "desc").get();
        const users = snap?.docs.map(d => d.data()) ?? [];
        return json(200, users);
    }

    if (rawPath === "/auth/revoke" && method === "DELETE") {
        const { email } = body;
        if (!email) return json(400, { error: "Missing email" });
        await firestore?.collection("approved_users").doc(email).delete();
        return json(200, { success: true });
    }

    if (rawPath === "/auth/revoke-pending" && method === "DELETE") {
        const { email } = body;
        if (!email) return json(400, { error: "Missing email" });
        await firestore?.collection("pending_users").doc(email).delete();
        return json(200, { success: true });
    }

    if (rawPath === "/auth/users" && method === "GET") {
        const snap = await firestore?.collection("approved_users").get();
        const users = snap?.docs.map(d => d.data()) ?? [];
        return json(200, users);
    }

    if (rawPath === "/auth/update-role" && method === "PUT") {
        const { email, role } = body;
        if (!email || !role) return json(400, { error: "Missing email or role" });
        try {
            await firestore?.collection("approved_users").doc(email).update({ role });
            return json(200, { success: true });
        } catch (err) {
            console.error(err);
            return json(500, { error: "Failed to update role" });
        }
    }

    // ─── BIRTHDAY WISH ───────────────────────────────────────────────────────────
    // GET /birthday-wish?memberId=&date= — fetch existing wishes for a celebrant
    if (rawPath === "/birthday-wish" && method === "GET") {
        const memberId = event.queryStringParameters?.memberId || "";
        const date = event.queryStringParameters?.date || "";
        if (!memberId || !date) return json(400, { error: "memberId and date required" });
        if (!firestore) return json(500, { error: "DB unavailable" });
        try {
            const docId = `${memberId}_${date}`;
            const snap = await firestore.collection("birthday_reactions").doc(docId).get();
            if (!snap.exists) return json(200, { wishes: [], wishers: [] });
            const data = snap.data()!;
            return json(200, { wishes: data.wishes ?? [], wishers: data.wishers ?? [] });
        } catch (e) {
            return json(200, { wishes: [], wishers: [] });
        }
    }

    if (rawPath === "/birthday-wish" && method === "POST") {
        const { memberId, memberName, memberEmail, date, senderUserId, senderName, senderPhoto, message } = body;
        if (!memberId || !date || !senderUserId || !senderName) return json(400, { error: "Missing required fields" });
        if (!firestore) return json(500, { error: "DB unavailable" });
        try {
            const docId = `${memberId}_${date}`;
            const ref = firestore.collection("birthday_reactions").doc(docId);
            const snap = await ref.get();
            // ── Enforce per-sender wish limit (3 per day) ────────────────────
            const MAX_WISHES = 1;
            if (snap.exists) {
                const existingWishes: any[] = snap.data()?.wishes ?? [];
                const senderCount = existingWishes.filter((w: any) => w.userId === senderUserId).length;
                if (senderCount >= MAX_WISHES) {
                    return json(429, { error: `Wish limit reached (max ${MAX_WISHES} per day)` });
                }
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

            // ── Resolve the celebrant's Firebase UID from their email ─────────
            // fcm_tokens stores {userId, email} — find the first token matching the celebrant's email
            const firstName = memberName?.split(" ")[0] || memberName || "your teammate";
            let celebrantUserId: string | undefined;
            if (memberEmail) {
                const tokenSnap = await firestore.collection("fcm_tokens")
                    .where("email", "==", memberEmail.toLowerCase())
                    .limit(1)
                    .get();
                if (!tokenSnap.empty) {
                    celebrantUserId = tokenSnap.docs[0].data().userId;
                }
            }

            // 🎂 Notify ONLY the birthday celebrant — targetUserId restricts to them alone
            await writeNotif(firestore, {
                type: "birthday_wish",
                message: `🎂 You have a birthday greeting!`,
                subMessage: `${senderName}: "${(message?.trim() || "Happy Birthday!").slice(0, 80)}"`,
                actorName: senderName,
                actorPhoto: senderPhoto?.startsWith("http") ? senderPhoto : "",
                actorUserId: senderUserId,
                targetAudience: celebrantUserId ? "direct" : "all", // fallback to all if we can't resolve UID
                targetUserId: celebrantUserId,
                resourceId: memberId,
            });
            return json(200, { success: true });
        } catch (e) {
            console.error("birthday-wish failed:", e);
            return json(500, { error: "Failed to save wish" });
        }
    }

    // DELETE /birthday-wish — remove sender's own wish
    if (rawPath === "/birthday-wish" && method === "DELETE") {
        const { memberId, date, senderUserId } = body;
        if (!memberId || !date || !senderUserId) return json(400, { error: "memberId, date, senderUserId required" });
        if (!firestore) return json(500, { error: "DB unavailable" });
        try {
            const docId = `${memberId}_${date}`;
            const ref = firestore.collection("birthday_reactions").doc(docId);
            const snap = await ref.get();
            if (!snap.exists) return json(404, { error: "No wishes found" });
            const data = snap.data()!;
            const wishes: any[] = data.wishes ?? [];
            // Find exact wish to remove (match by userId)
            const toRemove = wishes.find((w: any) => w.userId === senderUserId);
            if (!toRemove) return json(404, { error: "Wish not found" });
            await ref.update({
                wishes: admin.firestore.FieldValue.arrayRemove(toRemove),
                wishers: admin.firestore.FieldValue.arrayRemove(senderUserId),
                wisherNames: admin.firestore.FieldValue.arrayRemove(toRemove.name ?? ""),
            });
            return json(200, { success: true });
        } catch (e) {
            console.error("birthday-wish DELETE failed:", e);
            return json(500, { error: "Failed to delete wish" });
        }
    }

    // ── Help KB — read tracking ───────────────────────────────────────────────

    // POST /help/read — mark an article as read
    if (rawPath === "/help/read" && method === "POST") {
        const { userId, userName, userEmail, userPhoto, articleId, articleTitle } = body;
        if (!userId || !articleId) return json(400, { error: "Missing fields" });
        try {
            const docId = `${userId}_${articleId}`;
            await firestore?.collection("help_reads").doc(docId).set({
                userId,
                userName: userName || "",
                userEmail: (userEmail || "").toLowerCase(),
                userPhoto: userPhoto || "",
                articleId,
                articleTitle: articleTitle || "",
                readAt: new Date().toISOString(),
            }, { merge: true });
            return json(200, { ok: true });
        } catch { return json(200, { ok: true }); } // silent — never block UI
    }

    // GET /help/reads — all reads (admin)
    if (rawPath === "/help/reads" && method === "GET") {
        try {
            const snap = await firestore?.collection("help_reads").get();
            return json(200, (snap?.docs || []).map(d => d.data()));
        } catch { return json(200, []); }
    }

    // GET /help/suggestions — all suggestions
    if (rawPath === "/help/suggestions" && method === "GET") {
        try {
            const snap = await firestore?.collection("help_suggestions")
                .orderBy("createdAt", "desc")
                .limit(100)
                .get();
            return json(200, (snap?.docs || []).map(d => ({ id: d.id, ...d.data() })));
        } catch { return json(200, []); }
    }

    // POST /help/suggestion — submit a suggestion
    if (rawPath === "/help/suggestion" && method === "POST") {
        const { userId, userName, userPhoto, text } = body;
        if (!userId || !text?.trim()) return json(400, { error: "Missing fields" });
        try {
            const ref = await firestore?.collection("help_suggestions").add({
                userId,
                userName: userName || "",
                userPhoto: userPhoto || "",
                text: text.trim(),
                createdAt: new Date().toISOString(),
                status: "pending",
            });
            return json(200, { id: ref?.id, ok: true });
        } catch (e) { return json(500, { error: "Failed to submit suggestion" }); }
    }

    // PATCH /help/suggestion/:id — update status OR text
    if (rawPath.startsWith("/help/suggestion/") && method === "PATCH") {
        const id = rawPath.split("/help/suggestion/")[1];
        const { status, text } = body;
        const update: Record<string, string> = {};
        if (status !== undefined) {
            if (!["pending", "noted", "done"].includes(status)) return json(400, { error: "Invalid status" });
            update.status = status;
        }
        if (text !== undefined) {
            if (!text.trim()) return json(400, { error: "Text cannot be empty" });
            update.text = text.trim();
            update.editedAt = new Date().toISOString();
        }
        if (!id || Object.keys(update).length === 0) return json(400, { error: "Invalid" });
        try {
            await firestore?.collection("help_suggestions").doc(id).update(update);
            return json(200, { ok: true });
        } catch (e) { return json(500, { error: "Failed to update" }); }
    }

    // DELETE /help/suggestion/:id — remove a suggestion
    if (rawPath.startsWith("/help/suggestion/") && method === "DELETE") {
        const id = rawPath.split("/help/suggestion/")[1];
        if (!id) return json(400, { error: "Missing id" });
        try {
            await firestore?.collection("help_suggestions").doc(id).delete();
            return json(200, { ok: true });
        } catch (e) { return json(500, { error: "Failed to delete" }); }
    }

    // ─── OCR ────────────────────────────────────────────────────────────────────
    if (rawPath === "/ocr" && method === "POST") {
        try {
            const { base64Data, mimeType, type } = body;
            if (!base64Data || !mimeType || !type) return json(400, { error: "Missing required fields" });

            if (!process.env.GEMINI_API_KEY) {
                console.error("OCR Error: GEMINI_API_KEY is not configured");
                return json(500, { error: "OCR service is not configured (missing API key)" });
            }

            // Validate base64 size — Gemini inline data limit is ~20MB decoded.
            // base64 is ~4/3 of original, so 15MB base64 ≈ 11MB image (safe limit).
            const base64SizeMB = (base64Data.length * 3) / 4 / 1024 / 1024;
            if (base64SizeMB > 15) {
                return json(413, { error: "Image is too large. Please use a smaller or more compressed image (max ~11 MB)." });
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
                    if (!isTransient) throw err;
                }
            }
            if (!response) throw lastErr || new Error("All AI OCR models are currently busy. Please try again.");

            // In @google/genai v1.x, response.text throws when candidates are empty
            // or content is safety-filtered. Safely extract via optional chaining.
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
                // response.text threw — likely safety-filtered, return empty
            }

            // If Gemini returned nothing at all, surface a helpful error
            if (!rawText.trim()) {
                const finishReason = response.candidates?.[0]?.finishReason ?? "UNKNOWN";
                if (finishReason === "SAFETY") {
                    return json(422, { error: "Image was blocked by safety filters. Please use a different image." });
                }
                return json(422, { error: "No text could be extracted from this image. Try a clearer or higher-resolution photo." });
            }

            let cleanText = rawText.replace(/\*\*/g, "");

            // For schedule type: extract JSON array server-side so client always gets clean JSON
            if (type === "worship_leader_schedule") {
                let jsonStr = cleanText.trim();
                // Remove markdown code fences
                jsonStr = jsonStr.replace(/^```(json)?\n?/i, "").replace(/\n?```$/i, "").trim();
                // Extract the JSON array from any surrounding text (Gemini sometimes adds "August 2026:" etc.)
                const jsonArrayMatch = jsonStr.match(/(\[\s*\{[\s\S]*\}\s*\])/);
                if (jsonArrayMatch) {
                    jsonStr = jsonArrayMatch[1];
                }
                // Validate it's parsable JSON before sending
                try {
                    JSON.parse(jsonStr);
                    cleanText = jsonStr;
                } catch {
                    // If still not valid JSON, return a clear error
                    console.error("Schedule OCR: Gemini returned non-JSON:", cleanText.substring(0, 200));
                    return json(422, { error: "AI could not extract a valid schedule from this image. Please try a clearer screenshot." });
                }
            }

            return json(200, { text: cleanText });
        } catch (err: any) {
            console.error("OCR Error:", err?.message ?? err);
            // Surface quota/billing errors clearly
            const msg: string = err?.message ?? "";
            if (msg.includes("quota") || msg.includes("RESOURCE_EXHAUSTED")) {
                return json(429, { error: "AI quota exceeded. Please try again later." });
            }
            if (msg.includes("PERMISSION_DENIED") || msg.includes("ACCESS_DENIED") || msg.includes("403")) {
                return json(403, { error: "Gemini API key permission denied (403). Please update GEMINI_API_KEY in environment variables with an active Google AI Studio key." });
            }
            if (msg.includes("API key") || msg.includes("INVALID_ARGUMENT")) {
                return json(500, { error: "OCR service configuration error. Contact the administrator." });
            }
            return json(500, { error: msg || "Failed to extract text from image" });
        }
    }

    // ─── OCR PREACHING ───────────────────────────────────────────────────────────
    // POST /ocr-preaching — Designer tool: fetches image from URL, runs Gemini OCR
    if (rawPath === "/ocr-preaching" && method === "POST") {
        try {
            const { imageUrl } = body as { imageUrl?: string };
            if (!imageUrl) return json(400, { error: "imageUrl required" });
            if (!process.env.GEMINI_API_KEY) return json(500, { error: "OCR not configured (missing API key)" });

            // Fetch the image server-side — bypasses client CORS on Firebase Storage URLs
            const imgRes = await fetch(imageUrl);
            if (!imgRes.ok) return json(502, { error: "Failed to fetch image from URL" });

            const arrayBuf = await imgRes.arrayBuffer();
            const base64Data = Buffer.from(arrayBuf).toString("base64");

            // Detect MIME type from URL extension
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

            return json(200, { ok: true, text: rawText.replace(/\*\*/g, "").trim() });
        } catch (e: any) {
            console.error("[ocr-preaching POST]", e?.message ?? e);
            return json(500, { error: "OCR failed", detail: e?.message });
        }
    }

    if (!firestore) return json(500, { error: "Firebase not configured" });

    // ─── SONGS ──────────────────────────────────────────────────────────────────
    // GET /songs
    if (rawPath === "/songs" && method === "GET") {
        try {
            const search = event.queryStringParameters?.search || "";
            const tagId = event.queryStringParameters?.tagId || "";

            // Try cache first (full unfiltered song list)
            let songs: any[] | null = cacheGet("songs");
            if (!songs) {
                const snapshot = await firestore.collection("songs").get();
                const tagsSnap = await firestore.collection("tags").get();
                const allTags = tagsSnap.docs.reduce((acc, doc) => {
                    acc[doc.id] = { id: doc.id, ...doc.data() };
                    return acc;
                }, {} as any);

                const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
                const now = Date.now();

                songs = snapshot.docs.map((doc) => {
                    const data = doc.data();
                    const createdAt = data.created_at?.toDate?.()?.toISOString() || data.created_at;
                    let isFuture = data.isFutureLineup === true;
                    if (isFuture) {
                        const createdTime = createdAt ? new Date(createdAt).getTime() : 0;
                        if (!createdTime || isNaN(createdTime) || (now - createdTime >= SEVEN_DAYS_MS)) {
                            isFuture = false;
                            firestore.collection("songs").doc(doc.id).update({ isFutureLineup: false }).catch(() => {});
                        }
                    }
                    return {
                        id: doc.id,
                        ...data,
                        isFutureLineup: isFuture,
                        tags: (data.tagIds || []).map((id: string) => allTags[id]).filter(Boolean),
                        created_at: createdAt,
                        updated_at: data.updated_at?.toDate?.()?.toISOString() || data.updated_at,
                    };
                });
                songs.sort((a: any, b: any) => (a.title || "").localeCompare(b.title || ""));
                cacheSet("songs", songs);
            }

            // Apply client-side filters on cached data
            let result = songs;
            if (search) {
                const s = search.toLowerCase();
                result = result.filter(
                    (song: any) =>
                        song.title?.toLowerCase().includes(s) ||
                        song.artist?.toLowerCase().includes(s) ||
                        song.lyrics?.toLowerCase().includes(s) ||
                        song.chords?.toLowerCase().includes(s) ||
                        song.tags?.some((t: any) => t.name?.toLowerCase().includes(s))
                );
            }
            if (tagId) result = result.filter((song: any) => song.tagIds?.includes(tagId));

            return json(200, result, { "Cache-Control": "no-store" });
        } catch (err) {
            console.error(err);
            return json(500, { error: "Failed to fetch songs" });
        }
    }

    // POST /songs
    if (rawPath === "/songs" && method === "POST") {
        const { title, artist, lyrics, chords, tags, video_url, isFutureLineup, tabs } = body;

        // Required field validation
        const missingFields: string[] = [];
        if (!title?.trim()) missingFields.push("Title");
        if (!artist?.trim()) missingFields.push("Artist");
        if (!lyrics?.trim()) missingFields.push("Lyrics");
        if (!tags || tags.length === 0) missingFields.push("Tags (at least one)");
        if (missingFields.length > 0) {
            return json(400, { error: `The following required fields are missing: ${missingFields.join(", ")}.` });
        }

        try {
            // Duplicate check — multi-signal scoring (title 35%, artist 25%, tags 15%, lyrics containment 25%)
            const existing = await firestore.collection("songs").get();
            const incomingTags: string[] = Array.isArray(body.tags) ? body.tags : [];

            let duplicate: FirebaseFirestore.QueryDocumentSnapshot | undefined;
            let dupScore = 0;
            for (const doc of existing.docs) {
                const d = doc.data();
                const score = songDuplicateScore(
                    { title, artist, tags: incomingTags, lyrics: lyrics.trim() },
                    { title: d.title || "", artist: d.artist || "", tags: d.tags || [], lyrics: d.lyrics || "" }
                );
                if (score >= 0.65 && score > dupScore) { duplicate = doc; dupScore = score; }
            }

            if (duplicate) {
                const d = duplicate.data();
                return json(409, {
                    error: `Possible duplicate detected! "${d.title}" by "${d.artist}" already exists in the database with very similar title, artist, tags, and/or lyrics. Please review the existing entry before saving.`,
                });
            }

            const { actorName = "Someone", actorPhoto = "", actorUserId = "" } = body;
            const docRef = await firestore.collection("songs").add({
                title: toTitleCase(title),
                artist: toTitleCase(artist),
                lyrics: lyrics.trim().toUpperCase(),
                chords: chords || "",
                tabs: sanitizeSongTabs(tabs),
                tagIds: tags,
                video_url: video_url || "",
                isFutureLineup: isFutureLineup === true,
                created_by_name: actorName,
                created_by_photo: actorPhoto,
                updated_by_name: actorName,
                updated_by_photo: actorPhoto,
                created_at: admin.firestore.FieldValue.serverTimestamp(),
                updated_at: admin.firestore.FieldValue.serverTimestamp(),
            });
// Bell notification skipped for new_song — not critical enough for team-wide alert
            cacheDel("songs");
            return json(201, { id: docRef.id });
        } catch (err) {
            console.error(err);
            return json(500, { error: "Failed to create song" });
        }
    }

    // GET /songs/:id
    const songMatch = rawPath.match(/^\/songs\/([^/]+)$/);
    if (songMatch) {
        const id = songMatch[1];

        if (method === "GET") {
            try {
                const doc = await firestore.collection("songs").doc(id).get();
                if (!doc.exists) return json(404, { error: "Song not found" });
                const data = doc.data()!;
                const tagsSnap = await firestore.collection("tags").get();
                const allTags = tagsSnap.docs.reduce((acc, d) => {
                    acc[d.id] = { id: d.id, ...d.data() };
                    return acc;
                }, {} as any);
                return json(200, {
                    id: doc.id,
                    ...data,
                    tags: (data.tagIds || []).map((tid: string) => allTags[tid]).filter(Boolean),
                    created_at: data.created_at?.toDate?.()?.toISOString() || data.created_at,
                    updated_at: data.updated_at?.toDate?.()?.toISOString() || data.updated_at,
                });
            } catch (err) {
                return json(500, { error: "Failed to fetch song" });
            }
        }

        if (method === "PUT") {
            const { title, artist, lyrics, chords, tags, video_url, isFutureLineup, tabs } = body;

            // Required field validation
            const missingFields: string[] = [];
            if (!title?.trim()) missingFields.push("Title");
            if (!artist?.trim()) missingFields.push("Artist");
            if (!lyrics?.trim()) missingFields.push("Lyrics");
            if (!tags || tags.length === 0) missingFields.push("Tags (at least one)");
            if (missingFields.length > 0) {
                return json(400, { error: `The following required fields are missing: ${missingFields.join(", ")}.` });
            }

            try {
                // Duplicate check — multi-signal scoring, excluding self
                const existing2 = await firestore.collection("songs").get();
                const incomingTags2: string[] = Array.isArray(body.tags) ? body.tags : [];

                let duplicate2: FirebaseFirestore.QueryDocumentSnapshot | undefined;
                let dupScore2 = 0;
                for (const doc of existing2.docs) {
                    if (doc.id === id) continue; // don't flag a song as duplicate of itself
                    const d = doc.data();
                    const score = songDuplicateScore(
                        { title, artist, tags: incomingTags2, lyrics: lyrics.trim() },
                        { title: d.title || "", artist: d.artist || "", tags: d.tags || [], lyrics: d.lyrics || "" }
                    );
                    if (score >= 0.65 && score > dupScore2) { duplicate2 = doc; dupScore2 = score; }
                }

                if (duplicate2) {
                    const d = duplicate2.data();
                    return json(409, {
                        error: `Possible duplicate detected! "${d.title}" by "${d.artist}" already exists with very similar title, artist, tags, and/or lyrics. Please review before saving.`,
                    });
                }

                const { actorName = "Someone", actorPhoto = "" } = body;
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
                    updated_by_name: actorName,
                    updated_by_photo: actorPhoto,
                    updated_at: admin.firestore.FieldValue.serverTimestamp(),
                });
                cacheDel("songs");
                return json(200, { success: true });
            } catch (err) {
                return json(500, { error: "Failed to update song" });
            }
        }

        if (method === "DELETE") {
            try {
                await firestore.collection("songs").doc(id).delete();
                cacheDel("songs");
                return json(200, { success: true });
            } catch (err) {
                return json(500, { error: "Failed to delete song" });
            }
        }

        // PATCH /songs/:id — partial update (lyrics/chords only, no full validation)
        // Used by the Rehearsal module to update just lyrics or chords without
        // requiring the full song payload (title, artist, tags, etc.).
        if (method === "PATCH") {
            try {
                const doc = await firestore.collection("songs").doc(id).get();
                if (!doc.exists) return json(404, { error: "Song not found" });

                const updates: Record<string, any> = {
                    updated_at: admin.firestore.FieldValue.serverTimestamp(),
                };

                if (typeof body.lyrics === "string") {
                    updates.lyrics = body.lyrics.trim().toUpperCase();
                }
                if (typeof body.chords === "string") {
                    updates.chords = body.chords;
                }
                if (typeof body.actorName === "string") {
                    updates.updated_by_name = body.actorName;
                }
                if (typeof body.actorPhoto === "string") {
                    updates.updated_by_photo = body.actorPhoto;
                }
                // Used by Schedule module to auto-clear the Future Line-Up tag
                // after a song is successfully added to a scheduled service.
                if (typeof body.isFutureLineup === "boolean") {
                    updates.isFutureLineup = body.isFutureLineup;
                }

                if (Object.keys(updates).length === 1) {
                    // only updated_at — nothing to patch
                    return json(400, { error: "No patchable fields provided" });
                }

                await firestore.collection("songs").doc(id).update(updates);
                cacheDel("songs");
                return json(200, { success: true });
            } catch (err) {
                console.error(err);
                return json(500, { error: "Failed to patch song" });
            }
        }
    }


    // ─── TAGS ───────────────────────────────────────────────────────────────────
    // GET /tags
    if (rawPath === "/tags" && method === "GET") {
        const cached = cacheGet("tags");
        if (cached) return json(200, cached);
        try {
            const snapshot = await firestore.collection("tags").orderBy("name").get();
            let tags = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) as any[];

            const defaultTags = [
                { name: "English, Solemn", color: "bg-violet-100 text-violet-700" },
                { name: "English, Joyful", color: "bg-emerald-100 text-emerald-700" },
                { name: "Tagalog, Solemn", color: "bg-rose-100 text-rose-700" },
                { name: "Tagalog, Joyful", color: "bg-amber-100 text-amber-700" },
            ];

            const seenNames = new Set<string>();
            const uniqueTags: any[] = [];
            for (const tag of tags) {
                if (seenNames.has(tag.name)) {
                    await firestore.collection("tags").doc(tag.id).delete();
                } else {
                    seenNames.add(tag.name);
                    uniqueTags.push(tag);
                }
            }
            tags = uniqueTags;

            let changed = false;
            for (const defTag of defaultTags) {
                if (!tags.some((t) => t.name === defTag.name)) {
                    const docRef = await firestore.collection("tags").add(defTag);
                    tags.push({ id: docRef.id, ...defTag });
                    changed = true;
                }
            }
            if (changed) tags.sort((a, b) => a.name.localeCompare(b.name));

            cacheSet("tags", tags);
            return json(200, tags);
        } catch (err) {
            console.error(err);
            return json(500, { error: "Failed to fetch tags" });
        }
    }

    // POST /tags
    if (rawPath === "/tags" && method === "POST") {
        try {
            const { name, color } = body;
            const docRef = await firestore.collection("tags").add({ name, color: color || "bg-gray-100 text-gray-800" });
            cacheDel("tags", "songs");
            return json(201, { id: docRef.id, name, color });
        } catch (err) {
            return json(500, { error: "Failed to create tag" });
        }
    }

    // DELETE /tags/:id
    const tagMatch = rawPath.match(/^\/tags\/([^/]+)$/);
    if (tagMatch && method === "DELETE") {
        try {
            await firestore.collection("tags").doc(tagMatch[1]).delete();
            cacheDel("tags", "songs");
            return json(200, { success: true });
        } catch (err) {
            return json(500, { error: "Failed to delete tag" });
        }
    }

    // ─── MEMBERS ────────────────────────────────────────────────────────────────
    // GET /members
    if (rawPath === "/members" && method === "GET") {
        const cached = cacheGet("members");
        if (cached) return json(200, cached, { "Cache-Control": "public, max-age=0, s-maxage=300" });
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
            cacheSet("members", members);
            return json(200, members, { "Cache-Control": "public, max-age=0, s-maxage=300" });
        } catch (err: any) {
            console.error(err);
            return json(500, { error: "Failed to fetch members", detail: err?.message, stack: err?.stack });
        }
    }

    // POST /members
    if (rawPath === "/members" && method === "POST") {
        const { name, firstName, middleInitial, lastName, phone, email, photo, roles, status, notes, birthdate, gender } = body;

        // Accept either a combined `name` OR separate `firstName` / `lastName`
        // (ProfileSetupModal sends the structured fields, the admin panel sends `name`)
        const resolvedName = name?.trim() || [firstName, middleInitial, lastName].filter(Boolean).join(" ").trim();

        const missingFields: string[] = [];
        if (!resolvedName) missingFields.push("Name");
        if (!phone?.trim()) missingFields.push("Phone");
        if (missingFields.length > 0) {
            return json(400, { error: `Missing required fields: ${missingFields.join(", ")}.` });
        }
        try {
            const docRef = await firestore.collection("members").add({
                name: toTitleCase(resolvedName),
                firstName: firstName?.trim() || resolvedName.split(" ")[0] || "",
                middleInitial: middleInitial?.trim() || "",
                lastName: lastName?.trim() || resolvedName.split(" ").slice(1).join(" ") || "",
                phone: phone.trim(),
                email: (email || "").trim().toLowerCase(),
                photo: photo || "",
                roles: roles || [],
                status: status || "active",
                notes: notes || "",
                birthdate: birthdate || null,
                gender: gender || "",
                created_at: admin.firestore.FieldValue.serverTimestamp(),
                updated_at: admin.firestore.FieldValue.serverTimestamp(),
            });
            cacheDel("members", "schedules");
            return json(201, { id: docRef.id });
        } catch (err) {
            console.error(err);
            return json(500, { error: "Failed to create member" });
        }
    }


    // PATCH /members/:id/planner-access — grant or revoke Planner module access
    const plannerAccessMatch = rawPath.match(/^\/members\/([^/]+)\/planner-access$/);
    if (plannerAccessMatch && method === "PATCH") {
        const memberId = plannerAccessMatch[1];
        try {
            const { plannerAccess } = body;
            if (typeof plannerAccess !== "boolean") return json(400, { error: "plannerAccess must be a boolean" });
            await firestore.collection("members").doc(memberId).update({
                plannerAccess,
                updated_at: admin.firestore.FieldValue.serverTimestamp(),
            });
            return json(200, { success: true });
        } catch (err) {
            return json(500, { error: "Failed to update planner access" });
        }
    }

    // PATCH /members/:id/events-access — grant or revoke Events module access
    const eventsAccessMatch = rawPath.match(/^\/members\/([^/]+)\/events-access$/);
    if (eventsAccessMatch && method === "PATCH") {
        const memberId = eventsAccessMatch[1];
        try {
            const { eventsAccess } = body;
            if (typeof eventsAccess !== "boolean") return json(400, { error: "eventsAccess must be a boolean" });
            await firestore.collection("members").doc(memberId).update({
                eventsAccess,
                updated_at: admin.firestore.FieldValue.serverTimestamp(),
            });
            return json(200, { success: true });
        } catch (err) {
            return json(500, { error: "Failed to update events access" });
        }
    }

    // PATCH /members/:id/live-stage-access — grant or revoke Live Stage module access
    const liveStageAccessMatch = rawPath.match(/^\/members\/([^/]+)\/live-stage-access$/);
    if (liveStageAccessMatch && method === "PATCH") {
        const memberId = liveStageAccessMatch[1];
        try {
            const { liveStageAccess } = body;
            if (typeof liveStageAccess !== "boolean") return json(400, { error: "liveStageAccess must be a boolean" });
            await firestore.collection("members").doc(memberId).update({
                liveStageAccess,
                updated_at: admin.firestore.FieldValue.serverTimestamp(),
            });
            return json(200, { success: true });
        } catch (err) {
            return json(500, { error: "Failed to update live stage access" });
        }
    }

    // PUT /members/:id  &  DELETE /members/:id
    const memberMatch = rawPath.match(/^\/members\/([^/]+)$/);
    if (memberMatch) {
        const id = memberMatch[1];

        if (method === "PUT") {
            const { name, phone, email, photo, roles, status, notes, birthdate, firstName, middleInitial, lastName } = body;
            const missingFields: string[] = [];
            if (!name?.trim()) missingFields.push("Name");
            if (!phone?.trim()) missingFields.push("Phone");
            if (missingFields.length > 0) {
                return json(400, { error: `Missing required fields: ${missingFields.join(", ")}.` });
            }
            try {
                const updateData: any = {
                    name: toTitleCase(name),
                    phone: phone.trim(),
                    email: (email || "").trim().toLowerCase(),
                    photo: photo || "",
                    roles: roles || [],
                    status: status || "active",
                    notes: notes || "",
                    updated_at: admin.firestore.FieldValue.serverTimestamp(),
                };
                // Preserve birthdate — do not wipe if not provided
                if (birthdate !== undefined) updateData.birthdate = birthdate || null;
                // Structured name fields
                if (firstName !== undefined) updateData.firstName = firstName || "";
                if (middleInitial !== undefined) updateData.middleInitial = middleInitial || "";
                if (lastName !== undefined) updateData.lastName = lastName || "";
                await firestore.collection("members").doc(id).update(updateData);
                cacheDel("members", "schedules");
                return json(200, { success: true });
            } catch (err) {
                return json(500, { error: "Failed to update member" });
            }
        }

        // PATCH /members/:id — lightweight partial update (e.g., birthdate-only from onboarding prompt)
        if (method === "PATCH") {
            try {
                const patchData: any = { updated_at: admin.firestore.FieldValue.serverTimestamp() };
                if (body.birthdate !== undefined) patchData.birthdate = body.birthdate || null;
                await firestore.collection("members").doc(id).update(patchData);
                return json(200, { success: true });
            } catch (err) {
                return json(500, { error: "Failed to patch member" });
            }
        }

        if (method === "DELETE") {
            try {
                await firestore.collection("members").doc(id).delete();
                cacheDel("members", "schedules");
                return json(200, { success: true });
            } catch (err) {
                return json(500, { error: "Failed to delete member" });
            }
        }
    }

    // ─── SCHEDULES ───────────────────────────────────────────────────────────────
    // GET /schedules
    if (rawPath === "/schedules" && method === "GET") {
        const cached = cacheGet("schedules");
        if (cached) return json(200, cached);
        try {
            const [schedSnap, membersSnap] = await Promise.all([
                firestore.collection("schedules").orderBy("date").get(),
                firestore.collection("members").get(),
            ]);

            // Build a fast lookup: memberId → photo URL
            const photoById: Record<string, string> = {};
            const photoByName: Record<string, string> = {};
            membersSnap.docs.forEach(d => {
                const p = d.data().photo || "";
                if (p.startsWith("http")) {
                    photoById[d.id] = p;
                    const nameLower = (d.data().name || "").toLowerCase().trim();
                    if (nameLower) photoByName[nameLower] = p;
                }
            });

            // Inject photo back into a ScheduleMember-shaped object
            const hydrate = (m: any): any => {
                if (!m) return m;
                const resolved =
                    (m.photo?.startsWith("http") ? m.photo : "") ||
                    photoById[m.memberId] ||
                    photoByName[(m.name || "").toLowerCase().trim()] ||
                    "";
                return { ...m, photo: resolved };
            };

            const schedules = schedSnap.docs.map(doc => {
                const data = doc.data();
                return {
                    id: doc.id,
                    ...data,
                    worshipLeader: hydrate(data.worshipLeader),
                    backupSingers: (data.backupSingers ?? []).map(hydrate),
                    musicians: (data.musicians ?? []).map(hydrate),
                    assignments: (data.assignments ?? []).map((a: any) => ({
                        ...a,
                        members: (a.members ?? []).map(hydrate),
                    })),
                    created_at: data.created_at?.toDate?.()?.toISOString() || data.created_at,
                    updated_at: data.updated_at?.toDate?.()?.toISOString() || data.updated_at,
                };
            });
            cacheSet("schedules", schedules);
            return json(200, schedules);
        } catch (err) {
            console.error(err);
            return json(500, { error: "Failed to fetch schedules" });
        }
    }


    // POST /schedules
    if (rawPath === "/schedules" && method === "POST") {
        const { date, serviceType, worshipLeader, backupSingers, musicians, songLineup, notes, eventName, assignments } = body;
        if (!date) return json(400, { error: "Date is required." });
        const stripPhoto = (m: any) => m ? { memberId: m.memberId, name: m.name, role: m.role || "" } : null;
        try {
        const { actorName: aN1 = "Someone", actorPhoto: aP1 = "", actorUserId: aU1 = "" } = body;
            const dl1 = new Date(date + "T00:00:00").toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
            const docRef = await firestore.collection("schedules").add({
                date,
                serviceType: serviceType || "sunday",
                eventName: eventName || "",
                worshipLeader: stripPhoto(worshipLeader),
                backupSingers: (backupSingers || []).map(stripPhoto),
                musicians: (musicians || []).map(stripPhoto),
                assignments: (assignments || []).map((a: any) => ({ role: a.role, members: (a.members || []).map(stripPhoto) })),
                songLineup: songLineup || { joyful: "", solemn: "" },
                notes: notes || "",
                created_by_name: aN1,
                created_by_photo: aP1,
                created_by_uid: aU1,          // ── new: needed for ack notifications
                lineupAcks: [],               // ── new: empty on creation
                created_at: admin.firestore.FieldValue.serverTimestamp(),
                updated_at: admin.firestore.FieldValue.serverTimestamp(),
            });
            writeNotif(firestore, { type: "new_event", message: `${aN1} created a new event`, subMessage: `📅 ${eventName || "Event"} — ${dl1}`, actorName: aN1, actorPhoto: aP1, actorUserId: aU1, targetAudience: "all", resourceId: docRef.id, resourceType: "event", resourceDate: date });
            cacheDel("schedules");
            return json(201, { id: docRef.id });
        } catch (err) {
            console.error(err);
            return json(500, { error: "Failed to create schedule" });
        }
    }

    // PUT /schedules/:id  &  DELETE /schedules/:id
    const schedMatch = rawPath.match(/^\/schedules\/([^/]+)$/);
    if (schedMatch) {
        const id = schedMatch[1];
        const stripPhoto = (m: any) => m ? { memberId: m.memberId, name: m.name, role: m.role || "" } : null;

        if (method === "PUT") {
            const { date, serviceType, worshipLeader, backupSingers, musicians, songLineup, notes, eventName, assignments } = body;
            if (!date) return json(400, { error: "Date is required." });
            try {
                await firestore.collection("schedules").doc(id).update({
                    date,
                    serviceType: serviceType || "sunday",
                    eventName: eventName || "",
                    worshipLeader: stripPhoto(worshipLeader),
                    backupSingers: (backupSingers || []).map(stripPhoto),
                    musicians: (musicians || []).map(stripPhoto),
                    assignments: (assignments || []).map((a: any) => ({ role: a.role, members: (a.members || []).map(stripPhoto) })),
                    songLineup: songLineup || { joyful: "", solemn: "" },
                    notes: notes || "",
                    updated_at: admin.firestore.FieldValue.serverTimestamp(),
                });
                // ── Update is SILENT — no bell notification, no push.
                // The author already sees the toast from the frontend.
                // Notifications fire ONLY on create (new_event) and the manual
                // "Notify Team" button — preventing spam on every save.
                cacheDel("schedules");
                return json(200, { success: true });
            } catch (err) {
                console.error(err);
                return json(500, { error: "Failed to update schedule" });
            }
        }

        if (method === "DELETE") {
            try {
                await firestore.collection("schedules").doc(id).delete();
                cacheDel("schedules");
                return json(200, { success: true });
            } catch (err) {
                console.error(err);
                return json(500, { error: "Failed to delete schedule" });
            }
        }
    }

    // ── POST /schedules/:id/ack — toggle heart acknowledgment on a lineup ──────
    const ackMatch = rawPath.match(/^\/schedules\/([^/]+)\/ack$/);
    if (ackMatch && method === "POST") {
        const id = ackMatch[1];
        const { userId, userName, photo = "" } = body;
        if (!userId || !userName) return json(400, { error: "userId and userName are required" });
        try {
            const docRef = firestore.collection("schedules").doc(id);
            const snap = await docRef.get();
            if (!snap.exists) return json(404, { error: "Schedule not found" });
            const sched = snap.data() as any;
            const acksNow: any[] = sched.lineupAcks ?? [];
            const alreadyAcked = acksNow.some((a: any) => a.userId === userId);

            if (alreadyAcked) {
                // Remove ack (un-heart) — never sends a notification
                const existingEntry = acksNow.find((a: any) => a.userId === userId);
                await docRef.update({ lineupAcks: admin.firestore.FieldValue.arrayRemove(existingEntry) });
                return json(200, { lineupAcks: acksNow.filter((a: any) => a.userId !== userId), acked: false });
            } else {
                // Add ack (heart)
                const ackEntry = { userId, userName, photo };
                // notifiedAckUserIds is a persistent set — once a userId is in it,
                // we know they've already triggered a notification for this event.
                // This prevents spam even if someone toggles ack on/off many times.
                const notifiedSet: string[] = sched.notifiedAckUserIds ?? [];
                const alreadyNotified = notifiedSet.includes(userId);

                const updatePayload: any = {
                    lineupAcks: admin.firestore.FieldValue.arrayUnion(ackEntry),
                };
                // Mark this user as notified (one-time, permanent)
                if (!alreadyNotified) {
                    updatePayload.notifiedAckUserIds = admin.firestore.FieldValue.arrayUnion(userId);
                }
                await docRef.update(updatePayload);
                const updated = [...acksNow, ackEntry];

                // Send bell + push ONLY on first-ever ack — targeted directly at the event creator.
                // "your" is correct because we now use targetAudience: "direct" + targetUserId,
                // so only the creator sees it. Push is also filtered by targetUserId.
                const creatorUid: string = sched.created_by_uid ?? "";
                if (!alreadyNotified && creatorUid && creatorUid !== userId) {
                    const evName = sched.eventName || (sched.serviceType === "sunday" ? "Sunday Service" : "Midweek Service");
                    const dateLabel = new Date((sched.date as string) + "T00:00:00").toLocaleDateString("en", {
                        weekday: "long", month: "long", day: "numeric", year: "numeric",
                    });
                    await writeNotif(firestore, {
                        type: "lineup_ack",
                        message: `${userName} acknowledged your ${evName} event`,
                        subMessage: `💗 ${dateLabel}`,
                        actorName: userName,
                        actorPhoto: photo,
                        actorUserId: userId,
                        targetAudience: "direct",   // ← only goes to the creator in the bell
                        targetUserId: creatorUid,   // ← targeted bell + push to creator only
                        resourceId: id,
                        resourceType: "event",
                        resourceDate: sched.date,
                    });
                }
                return json(200, { lineupAcks: updated, acked: true });
            }
        } catch (err) {
            console.error(err);
            return json(500, { error: "Failed to toggle ack" });
        }
    }

    // ── POST /schedules/:id/notify — manual "Notify Team" email ──────────────
    const notifyMatch = rawPath.match(/^\/schedules\/([^/]+)\/notify$/);
    if (notifyMatch && method === "POST") {
        const id = notifyMatch[1];
        try {
            const docSnap = await firestore.collection("schedules").doc(id).get();
            if (!docSnap.exists) return json(404, { error: "Schedule not found" });
            const ev = docSnap.data() as any;

            // 24-hour cooldown guard
            const lastNotified = ev.lastNotifiedAt?.toDate?.() as Date | undefined;
            if (lastNotified) {
                const hoursSince = (Date.now() - lastNotified.getTime()) / 3_600_000;
                if (hoursSince < 24) {
                    const at = lastNotified.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit", hour12: true });
                    return json(429, { error: `Team was already notified today at ${at}. Please wait 24 hours before notifying again.` });
                }
            }

            const { actorName = "Someone" } = body;

            // ── Resolve songLineup IDs → song titles ──────────────────────────
            // songLineup stores Firestore document IDs, not titles.
            // We must look up each song by ID and use its title for the email.
            let resolvedSongLineup: { joyful?: string; solemn?: string } | null = null;
            if (ev.songLineup && (ev.songLineup.solemn || ev.songLineup.joyful)) {
                const songIds = [ev.songLineup.solemn, ev.songLineup.joyful].filter(Boolean) as string[];
                const songDocs = await Promise.all(
                    songIds.map((sid: string) => firestore.collection("songs").doc(sid).get())
                );
                const songTitleById: Record<string, string> = {};
                songDocs.forEach(snap => {
                    if (snap.exists) {
                        songTitleById[snap.id] = (snap.data() as any).title || snap.id;
                    }
                });
                resolvedSongLineup = {
                    solemn: ev.songLineup.solemn ? (songTitleById[ev.songLineup.solemn] ?? ev.songLineup.solemn) : undefined,
                    joyful: ev.songLineup.joyful ? (songTitleById[ev.songLineup.joyful] ?? ev.songLineup.joyful) : undefined,
                };
            }

            await sendScheduleEmail(firestore, {
                action: "created",
                eventName: ev.eventName || "",
                date: ev.date,
                serviceType: ev.serviceType || "", // never default to 'sunday' — respect the actual event type
                worshipLeader: ev.worshipLeader ?? null,
                backupSingers: ev.backupSingers ?? [],
                musicians: ev.musicians ?? [],
                songLineup: resolvedSongLineup,
                notes: ev.notes || "",
                assignments: ev.assignments ?? [],
                actorName,
                scheduleId: id,
            });

            // Record timestamp to enforce cooldown
            await firestore.collection("schedules").doc(id).update({
                lastNotifiedAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            return json(200, { success: true });
        } catch (err) {
            console.error("[notify]", err);
            return json(500, { error: "Failed to send notification" });
        }
    }

    // ── TEAM NOTES ────────────────────────────────────────────────────────────

    // GET /notes
    if (rawPath === "/notes" && method === "GET") {
        const cached = cacheGet("notes");
        if (cached) return json(200, cached);
        try {
            const snap = await firestore?.collection("team_notes").orderBy("createdAt", "desc").get();
            const notes = snap?.docs
                .filter(d => !d.data().deletedAt)
                .map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(), updatedAt: d.data().updatedAt?.toDate?.()?.toISOString() ?? null })) ?? [];
            cacheSet("notes", notes);
            return json(200, notes);
        } catch (e) { return json(500, { error: "Failed to fetch notes" }); }
    }

    // GET /notes/trash — items soft-deleted within 15 days
    if (rawPath === "/notes/trash" && method === "GET") {
        try {
            const cutoff = Date.now() - 15 * 24 * 60 * 60 * 1000;
            const snap = await firestore?.collection("team_notes").get();
            const notes = snap?.docs
                .filter(d => {
                    const deletedAt = d.data().deletedAt;
                    if (!deletedAt) return false;
                    const deletedMs = deletedAt.toDate?.()?.getTime() ?? 0;
                    return deletedMs > cutoff;
                })
                .map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(), updatedAt: d.data().updatedAt?.toDate?.()?.toISOString() ?? null, deletedAt: d.data().deletedAt?.toDate?.()?.toISOString() ?? null }))
                .sort((a, b) => (b.deletedAt ?? "").localeCompare(a.deletedAt ?? "")) ?? [];
            return json(200, notes);
        } catch (e) { return json(500, { error: "Failed to fetch trash" }); }
    }

    // POST /notes
    if (rawPath === "/notes" && method === "POST") {
        const { authorId, authorName, authorPhoto, type, content, imageData, videoData } = body;
        if (!authorId || !content?.trim()) return json(400, { error: "Missing required fields" });
        try {
            const ref = await firestore?.collection("team_notes").add({
                authorId, authorName: authorName || "Unknown", authorPhoto: authorPhoto || "",
                type: type || "general", content: content.trim(),
                imageData: imageData || null,
                videoData: videoData || null,
                reactions: {},
                resolved: false,
                deletedAt: null,
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
                // updatedAt NOT set on create — only set on actual edits
                updatedAt: null,
            });

            // Notify admins that a new feedback note was submitted
            const typeLabel = (type === "bug") ? "Bug Report" : (type === "feature") ? "Feature Request" : "General Note";
            const preview = content.trim().slice(0, 80);
            await writeNotif(firestore, {
                type: "team_note",
                message: `New ${typeLabel} from ${authorName || "a team member"}`,
                subMessage: preview + (preview.length === 80 ? "…" : ""),
                actorName: authorName || "Team Member",
                actorPhoto: authorPhoto || "",
                actorUserId: authorId,
                targetAudience: "admin_only",
                resourceId: ref?.id,
            });
            cacheDel("notes");
            return json(201, { id: ref?.id });
        } catch (e) { return json(500, { error: "Failed to create note" }); }
    }

    // ── TRASH ROUTES — checked before noteMatch so /notes/trash isn't caught as /notes/:id ──

    // POST /notes/trash/restore/:id
    const restoreMatch = rawPath.match(/^\/notes\/trash\/restore\/([^/]+)$/);
    if (restoreMatch && method === "POST") {
        const nid = restoreMatch[1];
        try {
            await firestore?.collection("team_notes").doc(nid).update({ deletedAt: null, deletedBy: null });
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to restore note" }); }
    }

    // DELETE /notes/trash/:id — permanently hard-delete single trash item
    const trashItemMatch = rawPath.match(/^\/notes\/trash\/([^/]+)$/);
    if (trashItemMatch && method === "DELETE") {
        const nid = trashItemMatch[1];
        try {
            await firestore?.collection("team_notes").doc(nid).delete();
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to permanently delete note" }); }
    }

    // DELETE /notes/trash — bulk hard-delete by ids, or purge all expired (>15 days)
    if (rawPath === "/notes/trash" && method === "DELETE") {
        const { ids } = body;
        try {
            const batch = firestore?.batch();
            if (ids && Array.isArray(ids) && ids.length > 0) {
                ids.forEach((id: string) => batch?.delete(firestore!.collection("team_notes").doc(id)));
            } else {
                const cutoff = Date.now() - 15 * 24 * 60 * 60 * 1000;
                const snap = await firestore?.collection("team_notes").get();
                snap?.docs.filter(d => {
                    const at = d.data().deletedAt;
                    return at && (at.toDate?.()?.getTime() ?? 0) < cutoff;
                }).forEach(d => batch?.delete(d.ref));
            }
            await batch?.commit();
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to bulk delete" }); }
    }

    // PUT /notes/:id  &  DELETE /notes/:id (soft-delete → moves to trash)
    const noteMatch = rawPath.match(/^\/notes\/([^/]+)$/);
    if (noteMatch) {
        const nid = noteMatch[1];
        if (method === "PUT") {
            const { authorId, content, type, imageData, videoData } = body;
            if (!authorId || !content?.trim()) return json(400, { error: "Missing required fields" });
            // Only the note's own author can edit — not even admin can rewrite someone else's words
            try {
                const doc = await firestore?.collection("team_notes").doc(nid).get();
                if (!doc?.exists) return json(404, { error: "Note not found" });
                if (doc.data()?.authorId !== authorId) return json(403, { error: "You can only edit your own notes" });
                await firestore?.collection("team_notes").doc(nid).update({
                    content: content.trim(), type: type || "general",
                    imageData: imageData ?? doc.data()?.imageData ?? null,
                    videoData: videoData ?? doc.data()?.videoData ?? null,
                    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                });
                return json(200, { success: true });
            } catch (e) { return json(500, { error: "Failed to update note" }); }
        }
        if (method === "DELETE") {
            // Soft delete — move to trash
            const { authorId, userRole } = body;
            if (!authorId) return json(400, { error: "Missing authorId" });
            try {
                const doc = await firestore?.collection("team_notes").doc(nid).get();
                if (!doc?.exists) return json(404, { error: "Note not found" });
                // Allow: own note (any role) OR privileged role (admin / leader / QA)
                const isPrivileged = userRole === "admin" || userRole === "leader" || userRole === "qa_specialist";
                if (doc.data()?.authorId !== authorId && !isPrivileged) return json(403, { error: "Not your note" });
                await firestore?.collection("team_notes").doc(nid).update({
                    deletedAt: admin.firestore.FieldValue.serverTimestamp(),
                    deletedBy: authorId,
                });
                return json(200, { success: true });
            } catch (e) { return json(500, { error: "Failed to delete note" }); }
        }
    }

    // PATCH /notes/:id/react
    const reactMatch = rawPath.match(/^\/notes\/([^/]+)\/react$/);
    if (reactMatch && method === "PATCH") {
        const nid = reactMatch[1];
        const { userId, emoji } = body;
        if (!userId || !emoji) return json(400, { error: "Missing userId or emoji" });
        try {
            const ref = firestore!.collection("team_notes").doc(nid);
            let reactions: Record<string, string[]> = {};
            // runTransaction ensures concurrent fast-clicks each see the latest committed
            // state before applying their toggle — prevents reaction count resets
            await firestore!.runTransaction(async (tx) => {
                const doc = await tx.get(ref);
                if (!doc.exists) throw new Error("not_found");
                reactions = { ...(doc.data()?.reactions || {}) };
                const users: string[] = reactions[emoji] || [];
                const already = users.includes(userId);
                reactions[emoji] = already ? users.filter((u: string) => u !== userId) : [...users, userId];
                tx.update(ref, { reactions });
            });
            return json(200, { success: true, reactions });
        } catch (e: any) {
            if (e?.message === "not_found") return json(404, { error: "Note not found" });
            return json(500, { error: "Failed to react" });
        }
    }

    // PATCH /notes/:id/resolve
    const resolveMatch = rawPath.match(/^\/notes\/([^/]+)\/resolve$/);
    if (resolveMatch && method === "PATCH") {
        const nid = resolveMatch[1];
        const { userId, resolved, resolverName, resolverPhoto } = body;
        if (!userId) return json(400, { error: "Missing userId" });
        try {
            const ref = firestore?.collection("team_notes").doc(nid);
            const doc = await ref?.get();
            if (!doc?.exists) return json(404, { error: "Note not found" });
            const noteData = doc.data() as Record<string, any>;
            await ref?.update({ resolved: !!resolved, resolvedBy: resolved ? userId : null });

            // ── Notify the note author when their report is actioned ────────────
            // Skip: if the author is resolving their own note, or if unresolving
            if (resolved && noteData.authorId && noteData.authorId !== userId) {
                const noteType = noteData.type as string;
                // Type-specific notification content
                const notifType  = noteType === "bug"     ? "note_resolved"
                                 : noteType === "feature" ? "note_done"
                                 : "note_acknowledged";
                const message    = noteType === "bug"     ? "Your bug report has been fixed ✅"
                                 : noteType === "feature" ? "Your feature request has been implemented ✅"
                                 : "Your feedback has been acknowledged 💬";
                const preview = (noteData.content as string || "").slice(0, 60);
                await writeNotif(firestore, {
                    type: notifType,
                    message,
                    subMessage: preview ? `"${preview}${preview.length === 60 ? "…" : ""}"` : "Check your feedback in the panel.",
                    actorName: resolverName || "A team member",
                    actorPhoto: resolverPhoto || "",
                    actorUserId: userId,
                    targetUserId: noteData.authorId,
                    targetAudience: "all",
                    resourceId: nid,
                });
            }

            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to resolve" }); }
    }

    // PATCH /notes/:id/follow-up — non-admin users notify admin they need an update
    const followUpMatch = rawPath.match(/^\/notes\/([^/]+)\/follow-up$/);
    if (followUpMatch && method === "PATCH") {
        const nid = followUpMatch[1];
        const { userId, userName, userPhoto } = body;
        if (!userId) return json(400, { error: "Missing userId" });
        try {
            const ref = firestore?.collection("team_notes").doc(nid);
            const doc = await ref?.get();
            if (!doc?.exists) return json(404, { error: "Note not found" });
            const noteData = doc.data() as Record<string, any>;

            // Throttle: max one follow-up per 24 hours per note
            const lastFollowUp = noteData.lastFollowUpAt;
            if (lastFollowUp) {
                const lastMs = lastFollowUp.toDate ? lastFollowUp.toDate().getTime() : lastFollowUp;
                const COOLDOWN = 24 * 60 * 60 * 1000; // 24 hours
                if (Date.now() - lastMs < COOLDOWN) {
                    const nextAvailableAt = new Date(lastMs + COOLDOWN).toISOString();
                    return json(429, { error: "You can only follow up once per day.", nextAvailableAt });
                }
            }

            await ref?.update({ lastFollowUpAt: admin.firestore.FieldValue.serverTimestamp() });

            const typeLabel = noteData.type === "bug" ? "bug report" : noteData.type === "feature" ? "feature request" : "general note";
            const preview   = (noteData.content as string || "").slice(0, 60);
            await writeNotif(firestore, {
                type: "note_followup",
                message: `📣 ${userName || "A user"} is following up on their ${typeLabel}`,
                subMessage: preview ? `"${preview}${preview.length === 60 ? "…" : ""}"` : "They are waiting for a response.",
                actorName: userName || "Team member",
                actorPhoto: userPhoto || "",
                actorUserId: userId,
                targetAudience: "admin_only",
                resourceId: nid,
            });

            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to send follow-up" }); }
    }

    // PATCH /notes/:id/retype  — Admin / Leader only
    const retypeMatch = rawPath.match(/^\/notes\/([^/]+)\/retype$/);
    if (retypeMatch && method === "PATCH") {
        const nid = retypeMatch[1];
        const { userId, userRole, newType } = body;
        const isAdmin = userRole === "admin" || userRole === "leader" || userRole === "qa_specialist";
        if (!isAdmin) return json(403, { error: "Only admins can reclassify notes" });
        if (!["bug", "feature", "general"].includes(newType)) return json(400, { error: "Invalid note type" });
        try {
            const ref = firestore?.collection("team_notes").doc(nid);
            const doc = await ref?.get();
            if (!doc?.exists) return json(404, { error: "Note not found" });
            await ref?.update({ type: newType });
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to reclassify note" }); }
    }

    // ─── PERSONAL NOTES (private, per-user) ──────────────────────────────────
    // Stored in users/{userId}/personalNotes subcollection — structurally private.

    // GET /personal-notes?userId=...
    if (rawPath === "/personal-notes" && method === "GET") {
        const userId = event.queryStringParameters?.userId;
        if (!userId) return json(400, { error: "userId required" });
        try {
            const snap = await firestore
                .collection("users").doc(userId)
                .collection("personalNotes")
                .orderBy("createdAt", "desc")
                .limit(200)
                .get();
            const notes = snap.docs
                .filter(d => !d.data().deletedAt)
                .map(d => ({ id: d.id, ...d.data() }));
            return json(200, notes);
        } catch (e) { return json(500, { error: "Failed to fetch personal notes" }); }
    }

    // POST /personal-notes
    if (rawPath === "/personal-notes" && method === "POST") {
        const { userId, title, body: noteBody, category } = body || {};
        if (!userId || !title || !noteBody) return json(400, { error: "Missing fields" });
        try {
            const ref = await firestore
                .collection("users").doc(userId)
                .collection("personalNotes")
                .add({
                    title, body: noteBody,
                    category: category || "personal",
                    pinned: false,
                    createdAt: new Date().toISOString(),
                });
            return json(200, { id: ref.id });
        } catch (e) { return json(500, { error: "Failed to create personal note" }); }
    }

    // PUT /personal-notes/:id  (body must include userId)
    const personalNoteEditMatch = rawPath.match(/^\/personal-notes\/([^/]+)$/);
    if (personalNoteEditMatch && method === "PUT") {
        const id = personalNoteEditMatch[1];
        const { userId, title, body: noteBody, category } = body || {};
        if (!userId || !title || !noteBody) return json(400, { error: "Missing fields" });
        try {
            await firestore
                .collection("users").doc(userId)
                .collection("personalNotes").doc(id)
                .update({ title, body: noteBody, category: category || "personal", updatedAt: new Date().toISOString() });
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to update personal note" }); }
    }

    // DELETE /personal-notes/:id  (body must include userId)
    if (personalNoteEditMatch && method === "DELETE") {
        const id = personalNoteEditMatch[1];
        const { userId } = body || {};
        if (!userId) return json(400, { error: "userId required" });
        try {
            await firestore
                .collection("users").doc(userId)
                .collection("personalNotes").doc(id)
                .delete();
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to delete personal note" }); }
    }

    // PATCH /personal-notes/:id/pin  (body must include userId)
    const personalNotePinMatch = rawPath.match(/^\/personal-notes\/([^/]+)\/pin$/);
    if (personalNotePinMatch && method === "PATCH") {
        const id = personalNotePinMatch[1];
        const { userId, pinned } = body || {};
        if (!userId) return json(400, { error: "userId required" });
        try {
            await firestore
                .collection("users").doc(userId)
                .collection("personalNotes").doc(id)
                .update({ pinned: !!pinned });
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to pin/unpin personal note" }); }
    }

    // ─── TEAM NOTES (meeting recaps) ─────────────────────────────────────────
    // GET /team-notes

    if (rawPath === "/team-notes" && method === "GET") {
        try {
            const snap = await firestore.collection("teamNotes")
                .orderBy("createdAt", "desc")
                .limit(100)
                .get();
            const notes = snap.docs
                .filter(d => !d.data().deletedAt)
                .map(d => ({ id: d.id, ...d.data() }));
            return json(200, notes);
        } catch (e) { return json(500, { error: "Failed to fetch team notes" }); }
    }

    // POST /team-notes
    if (rawPath === "/team-notes" && method === "POST") {
        try {
            const { authorId, authorName, authorPhoto, title, body: noteBody, category } = body || {};
            if (!authorId || !title || !noteBody) return json(400, { error: "Missing fields" });
            const ref = await firestore.collection("teamNotes").add({
                authorId, authorName: authorName || "Unknown", authorPhoto: authorPhoto || "",
                title, body: noteBody, category: category || "general",
                pinned: false, createdAt: new Date().toISOString(),
            });
            // ── Notify everyone in the bell ───────────────────────────────────────
            const categoryLabels: Record<string, string> = {
                meeting: "Meeting Recap", announcement: "Announcement",
                decision: "Decision", general: "General Note",
            };
            const catLabel = categoryLabels[category] ?? "Note";
            await writeNotif(firestore, {
                type: "team_note",
                message: `${authorName || "Someone"} posted a Team Note`,
                subMessage: `[${catLabel}] ${title}`,
                actorName: authorName || "Unknown",
                actorPhoto: authorPhoto || "",
                actorUserId: authorId,
                targetAudience: "all",
                resourceId: ref.id,
                resourceType: "team_note",
            });
            return json(200, { id: ref.id });
        } catch (e) { return json(500, { error: "Failed to create team note" }); }
    }

    // PUT /team-notes/:id
    const teamNoteEditMatch = rawPath.match(/^\/team-notes\/([^/]+)$/);
    if (teamNoteEditMatch && method === "PUT") {
        const id = teamNoteEditMatch[1];
        try {
            const { title, body: noteBody, category } = body || {};
            if (!title || !noteBody) return json(400, { error: "Missing fields" });
            await firestore.collection("teamNotes").doc(id).update({
                title, body: noteBody, category: category || "general", updatedAt: new Date().toISOString(),
            });
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to update team note" }); }
    }

    // DELETE /team-notes/:id
    if (teamNoteEditMatch && method === "DELETE") {
        const id = teamNoteEditMatch[1];
        try {
            await firestore.collection("teamNotes").doc(id).delete();
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to delete team note" }); }
    }

    // PATCH /team-notes/:id/pin
    const teamNotePinMatch = rawPath.match(/^\/team-notes\/([^/]+)\/pin$/);
    if (teamNotePinMatch && method === "PATCH") {
        const id = teamNotePinMatch[1];
        try {
            const { pinned } = body || {};
            await firestore.collection("teamNotes").doc(id).update({ pinned: !!pinned });
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to pin/unpin note" }); }
    }

    // PATCH /team-notes/:id/like
    const teamNoteLikeMatch = rawPath.match(/^\/team-notes\/([^/]+)\/like$/);
    if (teamNoteLikeMatch && method === "PATCH") {
        const id = teamNoteLikeMatch[1];
        try {
            const { userId: likeUserId, liked } = body || {};
            if (!likeUserId) return json(400, { error: "userId required" });
            const update = liked
                ? { likes: admin.firestore.FieldValue.arrayUnion(likeUserId) }
                : { likes: admin.firestore.FieldValue.arrayRemove(likeUserId) };
            await firestore.collection("teamNotes").doc(id).update(update);
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to update like" }); }
    }

    // ─── VERSE OF THE DAY ────────────────────────────────────────────────────────

    // GET /verse-of-day?date=YYYY-MM-DD
    if (rawPath === "/verse-of-day" && method === "GET") {
        // Default date: Philippines time (UTC+8) so midnight PH = new verse/reactions
        const phDate = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Manila" }));
        const phKey = `${phDate.getFullYear()}-${String(phDate.getMonth() + 1).padStart(2, "0")}-${String(phDate.getDate()).padStart(2, "0")}`;
        const date = event.queryStringParameters?.date || phKey;
        try {
            const doc = await firestore.collection("verseOfDay").doc(date).get();
            if (!doc.exists) return json(200, { reactions: {}, notes: [] });
            const d = doc.data() as any;
            return json(200, { reactions: d.reactions ?? {}, notes: d.notes ?? [] });
        } catch { return json(200, { reactions: {}, notes: [] }); }
    }

    // PATCH /verse-of-day/react  { date, userId, key }
    if (rawPath === "/verse-of-day/react" && method === "PATCH") {
        const { date, userId, key, verseRef } = body;
        if (!date || !userId || !key) return json(400, { error: "Missing date, userId or key" });
        try {
            const ref = firestore.collection("verseOfDay").doc(date);
            const snap = await ref.get();
            const existing = snap.exists ? (snap.data() as any) : { verse: verseRef || "", reactions: {}, notes: [] };
            const users: string[] = existing.reactions?.[key] || [];
            const already = users.includes(userId);
            const updated = already ? users.filter((u: string) => u !== userId) : [...users, userId];
            if (snap.exists) {
                await ref.update({ [`reactions.${key}`]: updated });
            } else {
                await ref.set({ verse: verseRef || "", reactions: { [key]: updated }, notes: [] });
            }
            return json(200, { success: true, users: updated });
        } catch (e) { return json(500, { error: "Failed to save reaction" }); }
    }

    // POST /verse-of-day/note  { date, note: { uid, name, photo, text, createdAt }, verseRef }
    if (rawPath === "/verse-of-day/note" && method === "POST") {
        const { date, note, verseRef } = body;
        if (!date || !note?.uid || !note?.text) return json(400, { error: "Missing date or note" });
        try {
            const ref = firestore.collection("verseOfDay").doc(date);
            const snap = await ref.get();
            if (snap.exists) {
                await ref.update({ notes: admin.firestore.FieldValue.arrayUnion(note) });
            } else {
                await ref.set({ verse: verseRef || "", reactions: {}, notes: [note] });
            }
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to save note" }); }
    }

    // PATCH /verse-of-day/note/edit  { date, noteId, userId, text }
    if (rawPath === "/verse-of-day/note/edit" && method === "PATCH") {
        const { date, noteId, userId: uid, text } = body;
        if (!date || !noteId || !uid || !text?.trim()) return json(400, { error: "Missing fields" });
        try {
            const ref = firestore.collection("verseOfDay").doc(date);
            const snap = await ref.get();
            if (!snap.exists) return json(404, { error: "Not found" });
            const notes = (snap.data() as any).notes || [];
            const idx = notes.findIndex((n: any) => n.id === noteId);
            if (idx === -1) return json(404, { error: "Comment not found" });
            if (notes[idx].uid !== uid) return json(403, { error: "Not your comment" });
            notes[idx] = { ...notes[idx], text: text.trim(), updatedAt: new Date().toISOString() };
            await ref.update({ notes });
            return json(200, { success: true });
        } catch { return json(500, { error: "Failed to edit comment" }); }
    }

    // DELETE /verse-of-day/note/delete  { date, noteId, userId }
    if (rawPath === "/verse-of-day/note/delete" && method === "DELETE") {
        const { date, noteId, userId: uid } = body;
        if (!date || !noteId || !uid) return json(400, { error: "Missing fields" });
        try {
            const ref = firestore.collection("verseOfDay").doc(date);
            const snap = await ref.get();
            if (!snap.exists) return json(404, { error: "Not found" });
            const notes = ((snap.data() as any).notes || []).filter((n: any) => n.id !== noteId);
            await ref.update({ notes });
            return json(200, { success: true });
        } catch { return json(500, { error: "Failed to delete comment" }); }
    }

    // POST /verse-of-day/note/reply  { date, noteId, reply }
    if (rawPath === "/verse-of-day/note/reply" && method === "POST") {
        const { date, noteId, reply } = body;
        if (!date || !noteId || !reply?.uid || !reply?.text) return json(400, { error: "Missing fields" });
        try {
            const ref = firestore.collection("verseOfDay").doc(date);
            const snap = await ref.get();
            if (!snap.exists) return json(404, { error: "Not found" });
            const notes = (snap.data() as any).notes || [];
            const idx = notes.findIndex((n: any) => n.id === noteId);
            if (idx === -1) return json(404, { error: "Comment not found" });
            notes[idx].replies = [...(notes[idx].replies || []), reply];
            await ref.update({ notes });
            return json(200, { success: true });
        } catch { return json(500, { error: "Failed to add reply" }); }
    }

    // PATCH /verse-of-day/note/reply/edit  { date, noteId, replyId, userId, text }
    if (rawPath === "/verse-of-day/note/reply/edit" && method === "PATCH") {
        const { date, noteId, replyId, userId: uid, text } = body;
        if (!date || !noteId || !replyId || !uid || !text?.trim()) return json(400, { error: "Missing fields" });
        try {
            const ref = firestore.collection("verseOfDay").doc(date);
            const snap = await ref.get();
            if (!snap.exists) return json(404, { error: "Not found" });
            const notes = (snap.data() as any).notes || [];
            const ni = notes.findIndex((n: any) => n.id === noteId);
            if (ni === -1) return json(404, { error: "Comment not found" });
            const replies = notes[ni].replies || [];
            const ri = replies.findIndex((r: any) => r.id === replyId);
            if (ri === -1) return json(404, { error: "Reply not found" });
            if (replies[ri].uid !== uid) return json(403, { error: "Not your reply" });
            replies[ri] = { ...replies[ri], text: text.trim(), updatedAt: new Date().toISOString() };
            notes[ni].replies = replies;
            await ref.update({ notes });
            return json(200, { success: true });
        } catch { return json(500, { error: "Failed to edit reply" }); }
    }

    // DELETE /verse-of-day/note/reply/delete  { date, noteId, replyId, userId }
    if (rawPath === "/verse-of-day/note/reply/delete" && method === "DELETE") {
        const { date, noteId, replyId, userId: uid } = body;
        if (!date || !noteId || !replyId || !uid) return json(400, { error: "Missing fields" });
        try {
            const ref = firestore.collection("verseOfDay").doc(date);
            const snap = await ref.get();
            if (!snap.exists) return json(404, { error: "Not found" });
            const notes = (snap.data() as any).notes || [];
            const ni = notes.findIndex((n: any) => n.id === noteId);
            if (ni === -1) return json(404, { error: "Not found" });
            notes[ni].replies = (notes[ni].replies || []).filter((r: any) => r.id !== replyId);
            await ref.update({ notes });
            return json(200, { success: true });
        } catch { return json(500, { error: "Failed to delete reply" }); }
    }

    // ─── PLAYGROUND TRELLO ─────────────────────────────────────────────────────
    // Boards
    if (rawPath === "/planner/boards" && method === "GET") {
        const wantArch = event.queryStringParameters?.archived === "true";
        const cacheKey = wantArch ? "boards_arch" : "boards";
        const cached = cacheGet(cacheKey);
        if (cached) return json(200, cached);
        try { const s = await firestore.collection("pg_boards").orderBy("createdAt","desc").get(); const all = s.docs.map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? null })) as any[]; const result = all.filter(b => wantArch ? !!b.archived : !b.archived); cacheSet(cacheKey, result); return json(200, result); }
        catch { return json(500, { error: "Failed" }); }
    }
    if (rawPath === "/planner/boards" && method === "POST") {
        const { title, color="#6366f1", description="", createdBy } = body;
        if (!title?.trim()) return json(400, { error: "Title required" });
        try { const r = await firestore.collection("pg_boards").add({ title: title.trim(), color, description, archived: false, customFieldDefs: [], ...(createdBy ? { createdBy } : {}), createdAt: admin.firestore.FieldValue.serverTimestamp() }); cacheDel("boards", "boards_arch"); return json(201, { id: r.id }); }
        catch { return json(500, { error: "Failed" }); }
    }
    const _pgBM = rawPath.match(/^\/planner\/boards\/([^/]+)$/);
    if (_pgBM) {
        const bid = _pgBM[1];
        if (method === "PUT") { try { const { title, color, description, archived, customFieldDefs } = body; await firestore.collection("pg_boards").doc(bid).update({ ...(title!==undefined && {title}), ...(color!==undefined && {color}), ...(description!==undefined && {description}), ...(archived!==undefined && {archived}), ...(customFieldDefs!==undefined && {customFieldDefs}) }); return json(200, { success: true }); } catch { return json(500, { error: "Failed" }); } }
        if (method === "DELETE") { try { const ls = await firestore.collection("pg_lists").where("boardId","==",bid).get(); const cs = await firestore.collection("pg_cards").where("boardId","==",bid).get(); const b = firestore.batch(); ls.docs.forEach(d=>b.delete(d.ref)); cs.docs.forEach(d=>b.delete(d.ref)); b.delete(firestore.collection("pg_boards").doc(bid)); await b.commit(); return json(200, { success: true }); } catch { return json(500, { error: "Failed" }); } }
    }
    // Lists
    const _pgBL = rawPath.match(/^\/planner\/boards\/([^/]+)\/lists$/);
    if (_pgBL && method === "GET") { const bid = _pgBL[1]; const inclArch = event.queryStringParameters?.includeArchived === "true"; try { const s = await firestore.collection("pg_lists").where("boardId","==",bid).get(); const docs = s.docs.map(d=>({id:d.id,...d.data()} as any)).sort((a:any,b:any)=>a.pos-b.pos); return json(200, inclArch ? docs : docs.filter((d:any)=>!d.archived)); } catch { return json(500, { error: "Failed" }); } }
    if (_pgBL && method === "POST") { const bid = _pgBL[1]; const { title } = body; if (!title?.trim()) return json(400, { error: "Title required" }); try { const ex = await firestore.collection("pg_lists").where("boardId","==",bid).get(); const maxPos = ex.docs.reduce((m,d)=>Math.max(m,(d.data().pos??0)),0); const pos = maxPos + 16384; const r = await firestore.collection("pg_lists").add({ boardId: bid, title: title.trim(), pos, archived: false, createdAt: admin.firestore.FieldValue.serverTimestamp() }); return json(201, { id: r.id }); } catch { return json(500, { error: "Failed" }); } }
    const _pgLM = rawPath.match(/^\/planner\/lists\/([^/]+)$/);
    if (_pgLM) {
        const lid = _pgLM[1];
        if (method === "PUT") { try { const { title, archived, pos } = body; await firestore.collection("pg_lists").doc(lid).update({ ...(title!==undefined && {title}), ...(archived!==undefined && {archived}), ...(pos!==undefined && {pos}) }); return json(200, { success: true }); } catch { return json(500, { error: "Failed" }); } }
        if (method === "DELETE") { try { const cs = await firestore.collection("pg_cards").where("listId","==",lid).get(); const b = firestore.batch(); cs.docs.forEach(d=>b.delete(d.ref)); b.delete(firestore.collection("pg_lists").doc(lid)); await b.commit(); return json(200, { success: true }); } catch { return json(500, { error: "Failed" }); } }
    }
    // Cards
    const _pgBC = rawPath.match(/^\/planner\/boards\/([^/]+)\/cards$/);
    if (_pgBC && method === "GET") { const bid = _pgBC[1]; const wantArch = event.queryStringParameters?.archived === "true"; try { const s = await firestore.collection("pg_cards").where("boardId","==",bid).get(); const docs = s.docs.map(d=>({id:d.id,...d.data(), createdAt:(d.data().createdAt?.toDate?.()?.toISOString()??null)} as any)); return json(200, docs.filter((d:any)=>wantArch?!!d.archived:!d.archived).sort((a:any,b:any)=>a.pos-b.pos)); } catch { return json(500, { error: "Failed" }); } }
    if (rawPath === "/planner/cards" && method === "POST") {
        const { boardId, listId, title } = body;
        if (!boardId || !listId || !title?.trim()) return json(400, { error: "boardId, listId, title required" });
        try { const ex = await firestore.collection("pg_cards").where("listId","==",listId).get(); const maxPos = ex.docs.reduce((m,d)=>Math.max(m,(d.data().pos??0)),0); const pos = maxPos + 16384; const r = await firestore.collection("pg_cards").add({ boardId, listId, title: title.trim(), description: "", pos, members: [], labels: [], dueDate: null, checklists: [], customFields: {}, archived: false, createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() }); return json(201, { id: r.id }); }
        catch { return json(500, { error: "Failed" }); }
    }
    const _pgCM = rawPath.match(/^\/planner\/cards\/([^/]+)$/);
    if (_pgCM) {
        const cid = _pgCM[1];
        if (method === "GET") { try { const d = await firestore.collection("pg_cards").doc(cid).get(); return d.exists ? json(200, { id: d.id, ...d.data() }) : json(404, { error: "Not found" }); } catch { return json(500, { error: "Failed" }); } }
        if (method === "PUT") { try { const { title, description, members, labels, dueDate, checklists, customFields, archived, listId, pos } = body; await firestore.collection("pg_cards").doc(cid).update({ ...(title!==undefined&&{title}), ...(description!==undefined&&{description}), ...(members!==undefined&&{members}), ...(labels!==undefined&&{labels}), ...(dueDate!==undefined&&{dueDate}), ...(checklists!==undefined&&{checklists}), ...(customFields!==undefined&&{customFields}), ...(archived!==undefined&&{archived}), ...(listId!==undefined&&{listId}), ...(pos!==undefined&&{pos}), updatedAt: admin.firestore.FieldValue.serverTimestamp() }); return json(200, { success: true }); } catch { return json(500, { error: "Failed" }); } }
        if (method === "DELETE") { try { await firestore.collection("pg_cards").doc(cid).delete(); return json(200, { success: true }); } catch { return json(500, { error: "Failed" }); } }
    }
    // Move card (fractional indexing)
    const _pgMV = rawPath.match(/^\/planner\/cards\/([^/]+)\/move$/);
    if (_pgMV && method === "PATCH") {
        const cid = _pgMV[1];
        const { boardId, listId, position } = body;
        try {
            const s = await firestore.collection("pg_cards").where("listId","==",listId).get();
            const cards = s.docs.filter(d => d.id !== cid && !d.data().archived).sort((a,b)=>a.data().pos-b.data().pos);
            let newPos: number;
            if (position === "top" || cards.length === 0) { newPos = (cards[0]?.data().pos ?? 16384) / 2; }
            else if (position === "bottom") { newPos = (cards[cards.length-1]?.data().pos ?? 0) + 16384; }
            else { const idx = Math.max(0, Math.min(Number(position)-1, cards.length)); if (idx === 0) newPos = (cards[0]?.data().pos ?? 16384) / 2; else if (idx >= cards.length) newPos = (cards[cards.length-1]?.data().pos ?? 0) + 16384; else newPos = (cards[idx-1].data().pos + cards[idx].data().pos) / 2; }
            await firestore.collection("pg_cards").doc(cid).update({ listId, boardId, pos: newPos, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
            return json(200, { success: true, pos: newPos });
        } catch { return json(500, { error: "Failed to move" }); }
    }

    // ── Planner: Comments ────────────────────────────────────────────────────────
    const _pgComm = rawPath.match(/^\/planner\/cards\/([^/]+)\/comments$/);
    if (_pgComm) {
        const cid_c = _pgComm[1];
        if (method === "GET") {
            try { const s = await firestore.collection("pg_cards").doc(cid_c).collection("comments").orderBy("createdAt","asc").get(); return json(200, s.docs.map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString() }))); }
            catch { return json(500, { error: "Failed" }); }
        }
        if (method === "POST") {
            const { authorName, authorPhoto, text, attachments } = body;
            if (!text?.trim() && (!attachments || attachments.length === 0)) return json(400, { error: "text or attachment required" });
            try {
                const ref = await firestore.collection("pg_cards").doc(cid_c).collection("comments").add({ authorName: authorName || "Unknown", authorPhoto: authorPhoto || "", text: text?.trim() || "", attachments: attachments || [], createdAt: admin.firestore.FieldValue.serverTimestamp() });
                firestore.collection("pg_cards").doc(cid_c).collection("activity").add({ type: "comment", actorName: authorName || "Unknown", actorPhoto: authorPhoto || "", text: text?.trim() ? `commented: "${text.trim().slice(0,60)}${text.trim().length > 60 ? "\u2026" : ""}"` : "added an attachment", createdAt: admin.firestore.FieldValue.serverTimestamp() }).catch(() => {});
                return json(201, { id: ref.id });
            } catch { return json(500, { error: "Failed" }); }
        }
    }
    // DELETE /planner/cards/:id/comments/:cid
    const _pgCommDel = rawPath.match(/^\/planner\/cards\/([^/]+)\/comments\/([^/]+)$/);
    if (_pgCommDel && method === "DELETE") {
        try { await firestore.collection("pg_cards").doc(_pgCommDel[1]).collection("comments").doc(_pgCommDel[2]).delete(); return json(200, { success: true }); }
        catch { return json(500, { error: "Failed" }); }
    }
    // PATCH /planner/cards/:id/comments/:cid/reactions
    const _pgReact = rawPath.match(/^\/planner\/cards\/([^/]+)\/comments\/([^/]+)\/reactions$/);
    if (_pgReact && method === "PATCH") {
        const { emoji, userName } = body;
        if (!emoji || !userName) return json(400, { error: "emoji and userName required" });
        try {
            const ref = firestore.collection("pg_cards").doc(_pgReact[1]).collection("comments").doc(_pgReact[2]);
            const snap = await ref.get();
            if (!snap.exists) return json(404, { error: "Comment not found" });
            const reactions: Record<string, string[]> = snap.data()?.reactions ?? {};
            const users = reactions[emoji] ?? [];
            reactions[emoji] = users.includes(userName) ? users.filter((u: string) => u !== userName) : [...users, userName];
            if (reactions[emoji].length === 0) delete reactions[emoji];
            await ref.update({ reactions });
            return json(200, { reactions });
        } catch { return json(500, { error: "Failed" }); }
    }
    // ── Planner: Activity ──────────────────────────────────────────────────────────
    const _pgAct = rawPath.match(/^\/planner\/cards\/([^/]+)\/activity$/);
    if (_pgAct) {
        const cid_a = _pgAct[1];
        if (method === "GET") {
            try { const s = await firestore.collection("pg_cards").doc(cid_a).collection("activity").orderBy("createdAt","desc").limit(50).get(); return json(200, s.docs.map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString() }))); }
            catch { return json(500, { error: "Failed" }); }
        }
        if (method === "POST") {
            const { type: actType, actorName: aName, actorPhoto: aPhoto, text: actText } = body;
            if (!actType || !actText) return json(400, { error: "type and text required" });
            try { const ref = await firestore.collection("pg_cards").doc(cid_a).collection("activity").add({ type: actType, actorName: aName || "Unknown", actorPhoto: aPhoto || "", text: actText, createdAt: admin.firestore.FieldValue.serverTimestamp() }); return json(201, { id: ref.id }); }
            catch { return json(500, { error: "Failed" }); }
        }
    }
    // ── Planner: File Upload (base64 JSON → Firebase Storage via Admin SDK) ─────────
    if (rawPath === "/planner/upload" && method === "POST") {
        const { base64, name: fileName, contentType: cType, cardId: cId } = body;
        if (!base64) return json(400, { error: "Upload failed — file data missing. Try a smaller file (max 5 MB)." });
        if (!fileName || !cId) return json(400, { error: "Upload failed — missing file name or card ID." });
        try {
            const bucket = admin.storage().bucket();
            const destPath = `planner/attachments/${cId}/${Date.now()}_${fileName}`;
            const fileRef = bucket.file(destPath);
            const buffer = Buffer.from(base64, "base64");
            await fileRef.save(buffer, { metadata: { contentType: cType || "application/octet-stream" } });
            await fileRef.makePublic();
            const url = `https://storage.googleapis.com/${bucket.name}/${destPath}`;
            return json(200, { url, name: fileName });
        } catch (e: any) {
            console.error("Storage upload error:", e?.message);
            return json(500, { error: `Upload failed — ${e?.message ?? "storage error"}` });
        }
    }
    // ── Planner: Member Notifications (batch) ────────────────────────────────────────────────
    if (rawPath === "/planner/notify" && method === "POST") {
        const { actorId, actorName: aN, actorPhoto: aP,
                recipientId, recipientIds,          // accept both forms
                type: nType, cardId, cardTitle, boardName } = body;

        if (!actorId || !nType || !cardId) return json(400, { error: "Missing required fields" });

        // Normalise to array — support single recipientId for backward compat
        const targets: string[] = Array.isArray(recipientIds)
            ? recipientIds
            : recipientId ? [String(recipientId)] : [];

        if (!targets.length) return json(400, { error: "No recipients specified" });

        const verbs: Record<string,string> = { planner_assigned: "assigned you to", planner_comment: "commented on", planner_mention: "mentioned you in", planner_due: "updated due date on", planner_moved: "moved" };
        const msgTitle = `${aN || "Someone"} ${verbs[nType] ?? "updated"} "${cardTitle || "a card"}"`.slice(0, 100);

        let sent = 0, skipped = 0;
        await Promise.allSettled(targets.map(async (rId: string) => {
            if (actorId === rId) { skipped++; return; } // self-suppression
            try {
                const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
                const recent = await firestore.collection("notifications").where("recipientId","==",rId).where("resourceId","==",cardId).where("type","==",nType).orderBy("createdAt","desc").limit(1).get().catch(() => null);
                if (recent && !recent.empty) {
                    const lastAt = recent.docs[0].data().createdAt?.toDate?.()?.toISOString() ?? "";
                    if (lastAt > tenMinAgo) { skipped++; return; } // cooldown
                }
            } catch { /* skip cooldown check on error */ }
            try {
                await firestore.collection("notifications").add({ type: nType, message: msgTitle, subMessage: boardName || "Planner", actorName: aN || "Someone", actorPhoto: aP || "", actorUserId: actorId, recipientId: rId, targetAudience: "direct", resourceId: cardId, resourceDate: "", readBy: [], deletedBy: [], createdAt: admin.firestore.FieldValue.serverTimestamp() });
                sent++;
            } catch { skipped++; }
        }));

        return json(200, { ok: true, sent, skipped });
    }

    // ── POST /activity/heartbeat — session tracking for Admin Activity Monitor ──
    if (rawPath === "/activity/heartbeat" && method === "POST") {
        const { userId, sessionId, name, email, role, photo, action } = body;
        if (!userId || !sessionId || !action) return json(400, { error: "Missing fields" });
        if (!firestore) return json(200, { ok: true }); // Silently pass if DB unavailable

        const now = admin.firestore.FieldValue.serverTimestamp();
        const nowIso = new Date().toISOString();

        try {
            if (action === "start") {
                // Write live presence doc (also stores lastLogin so we avoid a
                // separate per-session collection that grows forever)
                await firestore.collection("user_presence").doc(userId).set({
                    userId, sessionId, name: name || email, email, role, photo,
                    isOnline: true,
                    sessionStart: nowIso,
                    lastSeen: nowIso,
                    lastLogin: nowIso,    // upsert — one doc per user, no collection growth
                    lastView: body.lastView || "dashboard",
                }, { merge: false });

            } else if (action === "ping") {
                // Update lastSeen + lastView on every heartbeat
                await firestore.collection("user_presence").doc(userId).set(
                    { isOnline: true, lastSeen: nowIso, lastView: body.lastView || "dashboard" },
                    { merge: true }
                );

            } else if (action === "end") {
                // Mark offline — preserve lastView as the final section they were in
                await firestore.collection("user_presence").doc(userId).set(
                    { isOnline: false, lastSeen: nowIso, lastView: body.lastView || "dashboard" },
                    { merge: true }
                );
            }


            return json(200, { ok: true });
        } catch (e) {
            console.error("[activity/heartbeat] error:", e);
            return json(200, { ok: true }); // Don't break the app if tracking fails
        }
    }

    // ── GET /activity/sessions — Admin Activity Monitor data ────────────────────
    // Only reads user_presence (one doc per user, bounded) — no more growing user_sessions log.
    if (rawPath === "/activity/sessions" && method === "GET") {
        if (!firestore) return json(200, { online: [], lastLogins: [] });
        try {
            // Auto-expire presence docs whose lastSeen is > 2 min ago
            const twoMinAgo = new Date(Date.now() - 2 * 60 * 1000).toISOString();

            const presenceSnap = await firestore.collection("user_presence").get();

            // Mark stale presence docs as offline (fire-and-forget batch)
            const batch = firestore.batch();
            let hasStaleDocs = false;
            presenceSnap.docs.forEach(doc => {
                const lastSeen = doc.data().lastSeen as string | undefined;
                if (lastSeen && lastSeen < twoMinAgo && doc.data().isOnline) {
                    batch.update(doc.ref, { isOnline: false });
                    hasStaleDocs = true;
                }
            });
            if (hasStaleDocs) batch.commit().catch(() => {});

            const allPresence = presenceSnap.docs.map(d => d.data());

            const online = allPresence
                .filter(d => d.isOnline && (d.lastSeen || "") >= twoMinAgo)
                .sort((a, b) => (a.sessionStart || "").localeCompare(b.sessionStart || ""));

            // lastLogins — OFFLINE users only, sorted by lastLogin desc
            // Online users are already shown in the "Live Now" section above.
            // Including them here too is redundant and confusing.
            const lastLogins = allPresence
                .filter(d => !d.isOnline && (d.lastLogin || d.lastSeen))
                .sort((a, b) => ((b.lastLogin || b.lastSeen) || "").localeCompare((a.lastLogin || a.lastSeen) || ""));

            return json(200, { online, lastLogins });
        } catch (e) {
            console.error("[activity/sessions] error:", e);
            return json(200, { online: [], lastLogins: [] });
        }
    }

    // ─── FREEDOM WALL ─────────────────────────────────────────────────────────

    // GET /freedom-wall
    if (rawPath === "/freedom-wall" && method === "GET") {
        try {
            const snap = await firestore.collection("freedomWall").orderBy("createdAt", "desc").limit(200).get();
            const notes = snap.docs.map(d => ({
                id: d.id,
                ...d.data(),
                createdAt: d.data().createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
            }));
            return json(200, notes);
        } catch (e) { return json(500, { error: "Failed to fetch freedom wall notes" }); }
    }

    // POST /freedom-wall
    if (rawPath === "/freedom-wall" && method === "POST") {
        const { message, color, rotation, x, y, authorSessionToken } = body;
        if (!message?.trim()) return json(400, { error: "message required" });
        try {
            const ref = await firestore.collection("freedomWall").add({
                message: message.trim(),
                color: color || "#fef9c3",
                rotation: typeof rotation === "number" ? rotation : 0,
                x: typeof x === "number" ? x : 10,
                y: typeof y === "number" ? y : 10,
                reactions: {},
                userReactions: [],
                authorSessionToken: authorSessionToken || "",
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
            });
            return json(201, { id: ref.id });
        } catch (e) { return json(500, { error: "Failed to create note" }); }
    }

    // PATCH /freedom-wall/:id/react
    const fwReactMatch = rawPath.match(/^\/freedom-wall\/([^/]+)\/react$/);
    if (fwReactMatch && method === "PATCH") {
        const nid = fwReactMatch[1];
        const { emoji, sessionToken: st } = body;
        if (!emoji || !st) return json(400, { error: "emoji and sessionToken required" });
        try {
            const ref = firestore.collection("freedomWall").doc(nid);
            const doc = await ref.get();
            if (!doc.exists) return json(404, { error: "Note not found" });
            const data = doc.data()!;
            const reactions: Record<string, number> = { ...(data.reactions || {}) };
            const userReactions: string[] = [...(data.userReactions || [])];
            const reactionKey = `${st}:${emoji}`;
            const alreadyReacted = userReactions.includes(reactionKey);
            if (alreadyReacted) {
                reactions[emoji] = Math.max(0, (reactions[emoji] ?? 1) - 1);
                if (reactions[emoji] === 0) delete reactions[emoji];
                await ref.update({ reactions, userReactions: userReactions.filter(r => r !== reactionKey) });
            } else {
                reactions[emoji] = (reactions[emoji] ?? 0) + 1;
                userReactions.push(reactionKey);
                await ref.update({ reactions, userReactions });
            }
            return json(200, { success: true, reactions });
        } catch (e) { return json(500, { error: "Failed to react" }); }
    }

    // PATCH /freedom-wall/:id/move — anyone can reposition notes (drag is open to all)
    const fwMoveMatch = rawPath.match(/^\/freedom-wall\/([^/]+)\/move$/);
    if (fwMoveMatch && method === "PATCH") {
        const nid = fwMoveMatch[1];
        const { x: nx, y: ny } = body;
        if (typeof nx !== "number" || typeof ny !== "number") return json(400, { error: "x and y are required numbers" });
        try {
            const doc = await firestore.collection("freedomWall").doc(nid).get();
            if (!doc.exists) return json(404, { error: "Note not found" });
            await firestore.collection("freedomWall").doc(nid).update({ x: nx, y: ny });
            return json(200, { success: true });
        } catch { return json(500, { error: "Failed to move note" }); }
    }

    // PATCH /freedom-wall/:id  (edit message — author only)
    const fwEditMatch = rawPath.match(/^\/freedom-wall\/([^/]+)$/);
    if (fwEditMatch && method === "PATCH") {
        const nid = fwEditMatch[1];
        const { message: newMsg, sessionToken: st } = body;
        if (!newMsg?.trim()) return json(400, { error: "message required" });
        try {
            const ref = firestore.collection("freedomWall").doc(nid);
            const doc = await ref.get();
            if (!doc.exists) return json(404, { error: "Note not found" });
            const isAuthor = st && doc.data()?.authorSessionToken && doc.data()?.authorSessionToken === st;
            if (!isAuthor) return json(403, { error: "Not authorised to edit this note" });
            await ref.update({ message: newMsg.trim(), editedAt: new Date().toISOString() });
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to update note" }); }
    }

    // DELETE /freedom-wall/:id  (admin OR author)
    if (fwEditMatch && method === "DELETE") {
        const nid = fwEditMatch[1];
        const { isAdmin: callerIsAdmin, sessionToken: st } = body;
        try {
            const doc = await firestore.collection("freedomWall").doc(nid).get();
            if (!doc.exists) return json(404, { error: "Note not found" });
            const isAuthor = st && doc.data()?.authorSessionToken && doc.data()?.authorSessionToken === st;
            if (!callerIsAdmin && !isAuthor) return json(403, { error: "Not authorised to delete this note" });
            await firestore.collection("freedomWall").doc(nid).delete();
            return json(200, { success: true });
        } catch (e) { return json(500, { error: "Failed to delete note" }); }
    }

    // ── GET /planner/my-cards?userEmail=...&memberName=... — calendar integration
    // Normalise any dueDate value to a plain "YYYY-MM-DD" string.
    const normalizeDueDate = (d: any): string | null => {
        if (!d) return null;
        if (typeof d === "object" && typeof d.toDate === "function") return d.toDate().toISOString().slice(0, 10);
        if (typeof d === "string") {
            if (/^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
            const p = new Date(d);
            if (!isNaN(p.getTime())) return p.toISOString().slice(0, 10);
        }
        return null;
    };
    if (rawPath === "/planner/my-cards" && method === "GET") {
        const userEmail  = (event.queryStringParameters?.userEmail  || "").trim().toLowerCase();
        const memberName = (event.queryStringParameters?.memberName || "").trim();
        if (!userEmail && !memberName) return json(400, { error: "userEmail or memberName is required" });
        try {
            // Cards store members as display names. Run both queries and merge.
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
            // Merge and deduplicate
            const seenIds = new Set<string>();
            const allDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
            for (const snap of snaps) {
                for (const doc of snap.docs) {
                    if (!seenIds.has(doc.id)) { seenIds.add(doc.id); allDocs.push(doc); }
                }
            }
            const cards = allDocs
                .map(d => ({ id: d.id, ...d.data(), createdAt: (d.data().createdAt as any)?.toDate?.()?.toISOString() ?? null } as any))
                .filter((c: any) => !c.archived)
                .map((c: any) => ({
                    ...c,
                    dueDate: normalizeDueDate(c.dueDate),
                    startDate: normalizeDueDate(c.startDate ?? null),
                }))
                // Keep cards that have at least one of: dueDate or startDate
                .filter((c: any) => !!c.dueDate || !!c.startDate);

            if (cards.length === 0) return json(200, []);

            const boardIds = [...new Set<string>(cards.map((c: any) => c.boardId as string))];
            const boardSnaps = await Promise.all(boardIds.map((bid: string) => firestore.collection("pg_boards").doc(bid).get()));
            const boardTitleMap: Record<string, string> = {};
            boardSnaps.forEach(bs => { if (bs.exists) boardTitleMap[bs.id] = (bs.data() as any).title || "Board"; });

            const listIds = [...new Set<string>(cards.map((c: any) => c.listId as string))];
            const listSnaps = await Promise.all(listIds.map((lid: string) => firestore.collection("pg_lists").doc(lid).get()));
            const listTitleMap: Record<string, string> = {};
            listSnaps.forEach(ls => { if (ls.exists) listTitleMap[ls.id] = (ls.data() as any).title || ""; });

            const result = cards.map((c: any) => {
                const listTitle = listTitleMap[c.listId] || "";
                const isDoneList = /done|complete/i.test(listTitle);
                return ({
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
                });
            });
            return json(200, result);
        } catch (e: any) {
            console.error("[GET /planner/my-cards]", e?.message);
            return json(500, { error: "Failed to fetch assigned cards" });
        }
    }


    // ─── PREACHING DRAFTS ──────────────────────────────────────────────────────

    // GET /preaching-drafts?userId=...
    if (rawPath === "/preaching-drafts" && method === "GET") {
        const userId = event.queryStringParameters?.userId;
        if (!userId) return json(400, { error: "userId required" });
        try {
            // No orderBy — avoids composite index requirement; sort in-memory
            const snap = await firestore.collection("preachingDrafts")
                .where("authorId", "==", userId)
                .limit(100)
                .get();
            const docs = snap.docs.map(d => ({ id: d.id, ...d.data() })) as any[];
            docs.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
            return json(200, docs);
        } catch (e: any) {
            console.error("[preaching-drafts GET]", e?.message ?? e);
            return json(500, { error: "Failed to fetch drafts", detail: e?.message });
        }
    }

    // POST /preaching-drafts — create new draft
    if (rawPath === "/preaching-drafts" && method === "POST") {
        try {
            const { id, ...rest } = body;
            const now = new Date().toISOString();
            if (id) {
                await firestore.collection("preachingDrafts").doc(id).set({ ...rest, id, createdAt: now, updatedAt: now });
                return json(200, { id });
            } else {
                const ref = await firestore.collection("preachingDrafts").add({ ...rest, createdAt: now, updatedAt: now });
                return json(200, { id: ref.id });
            }
        } catch (e) { return json(500, { error: "Failed to create draft" }); }
    }

    // PUT /preaching-drafts/:id — update existing draft
    const preachingDraftMatch = rawPath.match(/^\/preaching-drafts\/([^/]+)$/);
    if (preachingDraftMatch && method === "PUT") {
        const draftId = preachingDraftMatch[1];
        try {
            const ref = firestore.collection("preachingDrafts").doc(draftId);
            const snap = await ref.get();
            if (!snap.exists) return json(404, { error: "Draft not found" });
            await ref.update({ ...body, updatedAt: new Date().toISOString() });
            return json(200, { ok: true });
        } catch (e) { return json(500, { error: "Failed to update draft" }); }
    }

    // DELETE /preaching-drafts/:id — soft-delete to Trash (or permanent if ?permanent=true)
    if (preachingDraftMatch && method === "DELETE") {
        const draftId = preachingDraftMatch[1];
        const permanent = event.queryStringParameters?.permanent === "true" || event.queryStringParameters?.permanent === "1";
        try {
            const ref = firestore.collection("preachingDrafts").doc(draftId);
            if (permanent) {
                await ref.delete();
            } else {
                await ref.update({
                    deletedAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                });
            }
            return json(200, { ok: true });
        } catch (e) { return json(500, { error: "Failed to delete draft" }); }
    }

    // PATCH /preaching-drafts/:id/status — submit or recall
    const preachingStatusMatch = rawPath.match(/^\/preaching-drafts\/([^/]+)\/status$/);
    if (preachingStatusMatch && method === "PATCH") {
        const draftId = preachingStatusMatch[1];
        try {
            const ref = firestore.collection("preachingDrafts").doc(draftId);
            const snap = await ref.get();
            if (!snap.exists) return json(404, { error: "Draft not found" });
            const { status, submittedBy, submittedByName } = body as {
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

                // 🔔 Notify Audio/Tech + Admin + Leaders that a new design request is ready
                const draftTitle = (snap.data()?.title as string) || "Untitled Sermon";
                const preacherName = submittedByName || "A preacher";
                const isResubmission = prevVersion >= 1;
                writeNotif(firestore, {
                    type: "new_design_request",
                    message: isResubmission
                        ? `📋 Updated sermon from ${preacherName}`
                        : `🎨 New Design Request from ${preacherName}`,
                    subMessage: isResubmission
                        ? `"${draftTitle}" has been updated — please check Design Requests for the latest version.`
                        : `"${draftTitle}" is ready for slides. Head to Design Requests to volunteer!`,
                    actorName: preacherName,
                    actorPhoto: "",
                    actorUserId: submittedBy ?? "",
                    targetAudience: "non_member", // Audio/Tech + Admin + Leader; not basic Members
                    resourceId: draftId,
                }); // fire-and-forget — don't await
            } else {
                // recalled back to draft — clear metadata but keep version counter
                updateData.submittedAt = null;
                updateData.submittedBy = null;
                updateData.submittedByName = null;
                await ref.update(updateData);
            }
            return json(200, { ok: true, submissionVersion: updateData.submissionVersion });
        } catch (e: any) {
            return json(500, { error: "Failed to update status" });
        }
    }

    // PATCH /preaching-drafts/:id/claim — Audio/Tech member volunteers to design
    const preachingClaimMatch = rawPath.match(/^\/preaching-drafts\/([^/]+)\/claim$/);
    if (preachingClaimMatch && method === "PATCH") {
        const draftId = preachingClaimMatch[1];
        try {
            const { designerId, designerName, designerPhoto = "" } = body as {
                designerId: string; designerName: string; designerPhoto?: string;
            };
            if (!designerId || !designerName) return json(400, { error: "designerId and designerName required" });

            const ref = firestore.collection("preachingDrafts").doc(draftId);
            // Firestore transaction to guarantee first-claim-wins atomically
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
                return { ok: true, authorId: data.authorId, authorName: data.authorName, title: data.title };
            });

            if (result.error === "not_found") return json(404, { error: "Draft not found" });
            if (result.error === "already_claimed") return json(409, { error: "already_claimed", existingDesigner: result.existingDesigner });

            // Notify the preacher
            if (result.authorId) {
                writeNotif(firestore, {
                    type: "design_claimed",
                    message: "Your slides are being designed! 🎨",
                    subMessage: `${designerName} has volunteered to design the slides for "${result.title || "your sermon"}".`,
                    actorName: designerName,
                    actorPhoto: designerPhoto,
                    actorUserId: designerId,
                    targetAudience: "direct",
                    targetUserId: result.authorId,
                    resourceId: draftId,
                });
            }

            return json(200, { ok: true });
        } catch (e: any) {
            console.error("[claim]", e?.message);
            return json(500, { error: "Failed to claim" });
        }
    }

    // PATCH /preaching-drafts/:id/complete — designer marks slides as done
    const preachingCompleteMatch = rawPath.match(/^\/preaching-drafts\/([^/]+)\/complete$/);
    if (preachingCompleteMatch && method === "PATCH") {
        const draftId = preachingCompleteMatch[1];
        try {
            const { designerId, designerName, designerPhoto = "", designLink = "" } = body as {
                designerId: string; designerName: string; designerPhoto?: string; designLink?: string;
            };
            const ref = firestore.collection("preachingDrafts").doc(draftId);
            const snap = await ref.get();
            if (!snap.exists) return json(404, { error: "Draft not found" });
            const data = snap.data() as Record<string, any>;
            // Only the assigned designer (or no designer yet) can mark done
            if (data.designerId && data.designerId !== designerId) {
                return json(403, { error: "Only the assigned designer can mark this as done" });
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
            // Notify the preacher via in-app + FCM
            if (data.authorId) {
                writeNotif(firestore, {
                    type: "design_done",
                    message: "Slides are ready! ✅",
                    subMessage: `${designerName} has finished designing the slides for "${data.title || "your sermon"}". You're all set for Sunday!`,
                    actorName: designerName,
                    actorPhoto: designerPhoto,
                    actorUserId: designerId,
                    targetAudience: "direct",
                    targetUserId: data.authorId,
                    resourceId: draftId,
                });
            }
            return json(200, { ok: true });
        } catch (e: any) {
            console.error("[complete]", e?.message);
            return json(500, { error: "Failed to mark complete" });
        }
    }

    // PATCH /preaching-drafts/:id/design-link — attach or update clickable design link
    const preachingDesignLinkMatch = rawPath.match(/^\/preaching-drafts\/([^/]+)\/design-link$/);
    if (preachingDesignLinkMatch && method === "PATCH") {
        const draftId = preachingDesignLinkMatch[1];
        const designLink = String((body as any)?.designLink || "").trim();
        try {
            await firestore.collection("preachingDrafts").doc(draftId).update({
                designLink,
                updatedAt: new Date().toISOString(),
            });
            return json(200, { ok: true, designLink });
        } catch (e: any) {
            return json(500, { error: "Failed to save design link" });
        }
    }

    // PATCH /preaching-drafts/:id/restore — restore trashed submission
    const preachingRestoreMatch = rawPath.match(/^\/preaching-drafts\/([^/]+)\/restore$/);
    if (preachingRestoreMatch && method === "PATCH") {
        const draftId = preachingRestoreMatch[1];
        try {
            await firestore.collection("preachingDrafts").doc(draftId).update({
                deletedAt: admin.firestore.FieldValue.delete(),
                updatedAt: new Date().toISOString(),
            });
            return json(200, { ok: true });
        } catch (e: any) {
            return json(500, { error: "Failed to restore" });
        }
    }

    // GET /preaching-drafts/submitted — all submitted drafts (Audio/Tech + Admin) with lifecycle rules
    if (rawPath === "/preaching-drafts/submitted" && method === "GET") {
        const includeTrashed = event.queryStringParameters?.includeTrashed === "1" || event.queryStringParameters?.includeTrashed === "true";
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
                await batch.commit().catch(() => {});
            }

            docs.sort((a, b) => (b.submittedAt ?? b.updatedAt ?? "").localeCompare(a.submittedAt ?? a.updatedAt ?? ""));
            return json(200, docs);
        } catch (e: any) {
            return json(500, { error: "Failed to fetch submitted drafts" });
        }
    }

    // DELETE /preaching-drafts (bulk) — body: { ids: string[], permanent?: boolean }
    if (rawPath === "/preaching-drafts" && method === "DELETE") {
        const { ids, permanent } = body as { ids?: string[]; permanent?: boolean };
        if (!ids || !Array.isArray(ids) || ids.length === 0) return json(400, { error: "ids array required" });
        try {
            const batch = firestore.batch();
            const nowIso = new Date().toISOString();
            ids.forEach(id => {
                const ref = firestore.collection("preachingDrafts").doc(id);
                if (permanent) batch.delete(ref);
                else batch.update(ref, { deletedAt: nowIso, updatedAt: nowIso });
            });
            await batch.commit();
            return json(200, { ok: true, deleted: ids.length });
        } catch (e: any) {
            return json(500, { error: "Failed to bulk delete" });
        }
    }

    // ─── PREACHING SHARES ──────────────────────────────────────────────────────

    // Helper — short random slug
    function genShareId(): string {
        return "s_" + Math.random().toString(36).slice(2, 10);
    }

    // POST /preaching-shares — create a new shareable link (authenticated)
    if (rawPath === "/preaching-shares" && method === "POST") {
        const { createdBy, createdByName: rawName, serviceType = "", scheduledDate = "", instructions = "" } = body;
        const createdByName = (rawName ?? "").toString().trim() || "WorshipFlow Team";
        if (!createdBy) return json(400, { error: "createdBy required" });
        try {
            const shareId = genShareId();
            const now = new Date().toISOString();
            await firestore.collection("preachingShares").doc(shareId).set({
                id: shareId, createdBy, createdByName,
                serviceType, scheduledDate, instructions,
                active: true, createdAt: now,
            });
            return json(200, { ok: true, shareId });
        } catch (e: any) {
            console.error("[preaching-shares POST]", e?.message ?? e);
            return json(500, { error: "Failed to create share link" });
        }
    }

    // GET /preaching-shares?userId=... — list user's active share links
    if (rawPath === "/preaching-shares" && method === "GET") {
        const userId = event.queryStringParameters?.userId;
        if (!userId) return json(200, []);
        try {
            const snap = await firestore.collection("preachingShares")
                .where("createdBy", "==", userId)
                .where("active", "==", true)
                .get();
            const docs = snap.docs.map(d => ({ id: d.id, ...d.data() })) as any[];
            docs.sort((a: any, b: any) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
            return json(200, docs);
        } catch (e: any) {
            console.error("[preaching-shares GET]", e?.message ?? e);
            return json(500, { error: "Failed to list share links" });
        }
    }

    // DELETE /preaching-shares/:id — revoke a share link
    const preachingShareMatch = rawPath.match(/^\/preaching-shares\/([^/]+)$/);
    if (preachingShareMatch && method === "DELETE") {
        const shareId = preachingShareMatch[1];
        try {
            await firestore.collection("preachingShares").doc(shareId).delete();
            return json(200, { ok: true });
        } catch (e: any) {
            return json(500, { error: "Failed to delete share link" });
        }
    }

    // GET /preaching-shares/public/:id — no auth, resolve link details
    const preachingPublicMatch = rawPath.match(/^\/preaching-shares\/public\/([^/]+)$/);
    if (preachingPublicMatch && method === "GET") {
        const shareId = preachingPublicMatch[1];
        try {
            const doc = await firestore.collection("preachingShares").doc(shareId).get();
            if (!doc.exists) return json(404, { error: "Link not found" });
            const data = doc.data() as Record<string, any>;
            if (!data.active) return json(410, { error: "Link inactive" });
            return json(200, {
                id: doc.id,
                createdByName: data.createdByName ?? "",
                serviceType: data.serviceType ?? "",
                scheduledDate: data.scheduledDate ?? "",
                instructions: data.instructions ?? "",
            });
        } catch (e: any) {
            console.error("[preaching-shares/public GET]", e?.message ?? e);
            return json(500, { error: "Failed to load link" });
        }
    }

    // POST /preaching-shares/public/:id/submit — guest submits sermon request (no auth)
    const preachingSubmitMatch = rawPath.match(/^\/preaching-shares\/public\/([^/]+)\/submit$/);
    if (preachingSubmitMatch && method === "POST") {
        const shareId = preachingSubmitMatch[1];
        const {
            preacherName, title, scheduledDate: sd, serviceType: st,
            notes, link, fileUrl, fileName, fileType, files,
        } = body;
        if (!preacherName?.trim() || !title?.trim()) {
            return json(400, { error: "preacherName and title are required" });
        }
        try {
            const shareDoc = await firestore.collection("preachingShares").doc(shareId).get();
            if (!shareDoc.exists) return json(404, { error: "Link not found" });
            const shareData = shareDoc.data() as Record<string, any>;
            if (!shareData.active) return json(410, { error: "Link has been deactivated" });

            const now = new Date().toISOString();
            const ref = await firestore.collection("preachingDrafts").add({
                title: title.trim(),
                authorName: preacherName.trim(),
                authorId: `guest_${shareId}`,
                scheduledDate: sd ?? shareData.scheduledDate ?? "",
                serviceType: st ?? shareData.serviceType ?? "",
                status: "submitted",
                submittedAt: now,
                submittedByName: preacherName.trim(),
                isExternal: true,
                shareId,
                externalNotes: notes?.trim() ?? "",
                externalLink: link?.trim() ?? "",
                externalFileUrl: fileUrl ?? "",
                externalFileName: fileName ?? "",
                externalFileType: fileType ?? "",
                externalFiles: Array.isArray(files) ? files : [],
                createdAt: now,
                updatedAt: now,
                keyPoints: [],
                scriptures: [],
                freeNotes: "",
                designStatus: "pending",
            });

            // Notify Audio/Tech + Admin that a guest submitted
            writeNotif(firestore, {
                type: "new_design_request",
                message: `🎤 New request from ${preacherName.trim()}`,
                subMessage: `"${title.trim()}" has been submitted via the preaching share link.`,
                actorName: preacherName.trim(),
                actorPhoto: "",
                actorUserId: `guest_${shareId}`,
                targetAudience: "non_member",
                resourceId: ref.id,
            });

            return json(200, { ok: true, id: ref.id });
        } catch (e: any) {
            console.error("[preaching-shares/public/submit]", e?.message ?? e);
            return json(500, { error: "Failed to submit request" });
        }
    }

    // ─── BIBLE GATEWAY PROXY ───────────────────────────────────────────────────
    // GET /bible/gateway?book=John&chapter=3&version=NIV
    if (rawPath === "/bible/gateway" && method === "GET") {
        const book    = event.queryStringParameters?.book;
        const chapter = event.queryStringParameters?.chapter;
        const version = event.queryStringParameters?.version ?? "NIV";
        if (!book || !chapter) return json(400, { error: "Missing book or chapter" });

        try {
            const search = encodeURIComponent(`${book} ${chapter}`);
            const ver    = version.replace(/[^A-Z0-9]/gi, "");
            const url    = `https://www.biblegateway.com/passage/?search=${search}&version=${ver}&interface=print`;

            const bgRes = await fetch(url, {
                headers: {
                    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36",
                    "Accept": "text/html,application/xhtml+xml",
                    "Accept-Language": "en-US,en;q=0.9,tl;q=0.8",
                },
            });
            if (!bgRes.ok) return json(502, { error: "BibleGateway unavailable" });

            let html = await bgRes.text();

            // Strip footnotes, cross-references
            html = html.replace(/<sup[^>]*class="footnote"[^>]*>[\s\S]*?<\/sup>/gi, "");
            html = html.replace(/<sup[^>]*data-fn[^>]*>[\s\S]*?<\/sup>/gi, "");
            html = html.replace(/<sup[^>]*class="crossreference"[^>]*>[\s\S]*?<\/sup>/gi, "");

            // Mark verse 1 (chapter number span)
            html = html.replace(/<span[^>]*class="chapternum"[^>]*>\d+\s*<\/span>/gi, "||VERSE_1||");

            // Mark verse numbers
            html = html.replace(/<sup[^>]*class="versenum"[^>]*>(\d+)\s*<\/sup>/gi, "||VERSE_$1||");

            // Strip all remaining tags
            html = html.replace(/<[^>]+>/g, " ");

            // Decode HTML entities
            html = html
                .replace(/&amp;/g, "&").replace(/&nbsp;/g, " ")
                .replace(/&ldquo;/g, "\u201c").replace(/&rdquo;/g, "\u201d")
                .replace(/&lsquo;/g, "\u2018").replace(/&rsquo;/g, "\u2019")
                .replace(/&mdash;/g, "\u2014").replace(/&ndash;/g, "\u2013")
                .replace(/&#039;/g, "'").replace(/&quot;/g, '"');

            // Remove orphaned cross-reference letters like (A), (B), (AB)
            html = html.replace(/\s*\(\s*[A-Z]+\s*\)\s*/g, " ");

            // Split by verse markers and collect verses
            const parts = html.split(/\|\|VERSE_(\d+)\|\|/);
            const verses: { verse: number; text: string }[] = [];
            for (let i = 1; i < parts.length; i += 2) {
                const verseNum = parseInt(parts[i], 10);
                const text     = (parts[i + 1] || "").replace(/\s+/g, " ").trim();
                if (text) verses.push({ verse: verseNum, text });
            }

            if (verses.length === 0) return json(404, { error: "No verses parsed" });
            verses.sort((a, b) => a.verse - b.verse);
            return json(200, { verses });
        } catch (e: any) {
            console.error("[bible/gateway]", e?.message ?? e);
            return json(500, { error: "Proxy error" });
        }
    }

    // GET /bible/search?q=born+again&version=NIV&page=1
    if (rawPath === "/bible/search" && method === "GET") {
        const q       = event.queryStringParameters?.q;
        const version = event.queryStringParameters?.version ?? "NIV";
        const pageNum = Math.max(1, parseInt(event.queryStringParameters?.page ?? "1", 10));
        if (!q || q.trim().length < 2) return json(400, { error: "Query too short" });
        try {
            const searchUrl = `https://www.biblegateway.com/quicksearch/?quicksearch=${encodeURIComponent(q.trim())}&version=${version}&limit=25&interface=print&startnumber=${(pageNum - 1) * 25 + 1}`;
            const bgRes = await fetch(searchUrl, {
                headers: {
                    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36",
                    "Accept": "text/html,application/xhtml+xml",
                    "Accept-Language": "en-US,en;q=0.9",
                },
            });
            if (!bgRes.ok) return json(502, { error: "BibleGateway search unavailable" });
            const html = await bgRes.text();
            const totalMatch = html.match(/of\s+([\d,]+)\s+results?/i) || html.match(/([\d,]+)\s+results?/i);
            const total = totalMatch ? parseInt(totalMatch[1].replace(/,/g, ""), 10) : 0;
            const results: { reference: string; text: string }[] = [];
            const liReg = /<li[^>]*class="[^"]*bible-item[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
            let liMatch;
            while ((liMatch = liReg.exec(html)) !== null) {
                const cell = liMatch[1];
                const refMatch = cell.match(/<a[^>]*bible-item-title[^>]*>([^<]+)<\/a>/i);
                const reference = refMatch ? refMatch[1].trim() : "";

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

            return json(200, { results, total, page: pageNum, perPage: 25 });
        } catch (e: any) {
            console.error("[bible/search]", e?.message ?? e);
            return json(500, { error: "Search proxy error" });
        }
    }

    // ── Team Chat ─────────────────────────────────────────────────────────────
    // rawPath already strips /api prefix, so match /chat/... not /api/chat/...

    // GET /chat/messages?channelId=xxx
    if (method === "GET" && rawPath === "/chat/messages") {
        const channelId = event.queryStringParameters?.channelId;
        if (!channelId) return json(400, { error: "channelId required" });
        if (!firestore) return json(503, { error: "DB unavailable" });
        try {
            const snap = await firestore
                .collection("chat_channels").doc(channelId)
                .collection("messages")
                .orderBy("createdAt", "asc")
                .limitToLast(50)
                .get();
            const messages = snap.docs.map((d) => {
                const data = d.data();
                return { id: d.id, ...data, createdAt: data.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString() };
            });
            return json(200, messages);
        } catch (e: any) {
            console.error("[chat/messages GET]", e?.message);
            return json(500, { error: "Failed to fetch messages" });
        }
    }

    // POST /chat/message
    if (method === "POST" && rawPath === "/chat/message") {
        if (!firestore) return json(503, { error: "DB unavailable" });
        const { channelId, userId, userName, userPhoto, userRole, text, replyTo, imageUrl, mentionUserIds } = body;
        if (!channelId || (!text?.trim() && !imageUrl) || !userId) return json(400, { error: "Missing required fields" });
        try {
            const mentions = (text?.match(/@(\S+)/g) ?? []).map((m: string) => m.slice(1));
            const ref = await firestore
                .collection("chat_channels").doc(channelId).collection("messages").add({
                userId, userName: userName || "", userPhoto: userPhoto || "",
                text: text?.trim() || "", mentions,
                ...(replyTo  ? { replyTo }  : {}),
                ...(imageUrl ? { imageUrl } : {}),
                createdAt: admin.firestore.FieldValue.serverTimestamp(),
            });

            // ── @everyone broadcast (Admin/Leader only, rate-limited server-side) ──────────
            const isEveryoneCommand = (text || "").toLowerCase().includes("@everyone");
            if (isEveryoneCommand && firestore) {
                Promise.resolve().then(async () => {
                    try {
                        const ALLOWED_ROLES = ["admin", "leader"];
                        const senderRole = (userRole || "").toLowerCase();
                        if (!ALLOWED_ROLES.includes(senderRole)) return; // silently skip — wrong role

                        const ONE_HOUR  = 60 * 60 * 1000;
                        const ONE_DAY   = 24 * 60 * 60 * 1000;
                        const MAX_DAILY = 3;
                        const now       = Date.now();

                        const rlRef  = firestore.collection("chat_rate_limits").doc(userId);
                        const rlSnap = await rlRef.get();
                        let everyoneCount = 0;
                        let lastEveryoneAt = 0;
                        let countResetAt   = 0;

                        if (rlSnap.exists) {
                            const d = rlSnap.data()!;
                            everyoneCount  = d.everyoneCount  || 0;
                            lastEveryoneAt = d.lastEveryoneAt || 0;
                            countResetAt   = d.countResetAt   || 0;
                            // Reset daily counter after 24 h
                            if (now - countResetAt > ONE_DAY) everyoneCount = 0;
                        }

                        if (now - lastEveryoneAt < ONE_HOUR) return;  // within cooldown, skip
                        if (everyoneCount >= MAX_DAILY) return;         // daily cap reached, skip

                        // Update rate-limit doc
                        await rlRef.set({
                            everyoneCount:  everyoneCount + 1,
                            lastEveryoneAt: now,
                            countResetAt:   everyoneCount === 0 ? now : countResetAt,
                        }, { merge: true });

                        // Fan out — in-app notification for every approved user (skip sender)
                        const usersSnap = await firestore.collection("approved_users").get();
                        await Promise.allSettled(usersSnap.docs.map(async (uDoc) => {
                            if (uDoc.id === userId) return;
                            await writeNotif(firestore!, {
                                type: "chat_everyone",
                                message: `📢 ${userName || "Someone"} sent an @everyone`,
                                subMessage: (text || "").slice(0, 100),
                                actorName: userName || "",
                                actorPhoto: userPhoto || "",
                                actorUserId: userId,
                                targetAudience: "direct",
                                targetUserId: uDoc.id,
                                resourceId: channelId,
                            });
                        }));
                    } catch (e) { console.error("[chat @everyone]", e); }
                });
            }

            // ── @mention push for specific users (unchanged logic) ──────────────────────
            if (!isEveryoneCommand && mentions.length > 0 && firestore) {
                Promise.resolve().then(async () => {
                    try {
                        const targetIds: string[] = Array.isArray(mentionUserIds) ? mentionUserIds : [];
                        // If client provided explicit user IDs, use them; else fall back to name matching
                        let mentionedUids = targetIds.filter(id => id && id !== userId);
                        if (mentionedUids.length === 0 && mentions.length > 0) {
                            const usersSnap = await firestore!.collection("approved_users").get();
                            usersSnap.docs.forEach(doc => {
                                if (doc.id === userId) return;
                                const uData = doc.data();
                                const uFull  = (uData.name || "").toLowerCase().replace(/\s+/g, "");
                                const uFirst = (uData.name || "").trim().split(/\s+/)[0]?.toLowerCase() || "";
                                const hit = mentions.some((h: string) => {
                                    const t = h.toLowerCase();
                                    return t === uFull || (uFirst.length >= 2 && t === uFirst) ||
                                           uFull.startsWith(t) || (uFirst.length >= 2 && t.startsWith(uFirst));
                                });
                                if (hit) mentionedUids.push(doc.id);
                            });
                        }
                        for (const uid of mentionedUids) {
                            // 5-minute cooldown per user per channel
                            const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
                            const recent = await firestore!.collection("notifications")
                                .where("targetUserId", "==", uid)
                                .where("type", "==", "chat_mention")
                                .where("resourceId", "==", channelId)
                                .orderBy("createdAt", "desc").limit(1).get().catch(() => null);
                            if (recent && !recent.empty) {
                                const lastAt: Date | null = recent.docs[0].data().createdAt?.toDate?.() ?? null;
                                if (lastAt && lastAt > fiveMinAgo) continue;
                            }
                            await writeNotif(firestore, {
                                type: "chat_mention",
                                message: `💬 ${userName || "Someone"} mentioned you`,
                                subMessage: (text || "").slice(0, 100),
                                actorName: userName || "",
                                actorPhoto: userPhoto || "",
                                actorUserId: userId,
                                targetAudience: "direct",
                                targetUserId: uid,
                                resourceId: channelId,
                            });
                        }
                    } catch (e) { console.error("[chat mention notify]", e); }
                });
            }
            return json(200, { id: ref.id });
        } catch (e: any) {
            console.error("[chat/message POST]", e?.message);
            return json(500, { error: "Failed to send message" });
        }
    }


    // PATCH /chat/message/:id — edit a message (owner only)
    if (method === "PATCH" && rawPath.startsWith("/chat/message/")) {
        if (!firestore) return json(503, { error: "DB unavailable" });
        const msgId = rawPath.split("/chat/message/")[1];
        const { channelId, text, userId } = body;
        if (!msgId || !channelId || !text?.trim() || !userId) return json(400, { error: "Missing required fields" });
        try {
            const msgRef = firestore.collection("chat_channels").doc(channelId).collection("messages").doc(msgId);
            const snap = await msgRef.get();
            if (!snap.exists) return json(404, { error: "Message not found" });
            if (snap.data()?.userId !== userId) return json(403, { error: "Cannot edit another user's message" });
            await msgRef.update({ text: text.trim(), editedAt: admin.firestore.FieldValue.serverTimestamp() });
            return json(200, { ok: true });
        } catch (e: any) {
            console.error("[chat/message PATCH]", e?.message);
            return json(500, { error: "Failed to edit message" });
        }
    }

    // DELETE /chat/message/:id
    if (method === "DELETE" && rawPath.startsWith("/chat/message/")) {
        if (!firestore) return json(503, { error: "DB unavailable" });
        const msgId = rawPath.split("/chat/message/")[1];
        const { channelId } = body;
        if (!msgId || !channelId) return json(400, { error: "Missing id or channelId" });
        try {
            await firestore
                .collection("chat_channels").doc(channelId)
                .collection("messages").doc(msgId).delete();
            return json(200, { ok: true });
        } catch (e: any) {
            console.error("[chat/message DELETE]", e?.message);
            return json(500, { error: "Failed to delete message" });
        }
    }

    // POST /chat/reaction — toggle emoji reaction
    if (method === "POST" && rawPath === "/chat/reaction") {
        if (!firestore) return json(503, { error: "DB unavailable" });
        const { channelId, messageId, emoji, userId, action } = body;
        if (!channelId || !messageId || !emoji || !userId || !action) return json(400, { error: "Missing required fields" });
        try {
            await firestore
                .collection("chat_channels").doc(channelId)
                .collection("messages").doc(messageId)
                .update({
                    [`reactions.${emoji}`]: action === "remove"
                        ? admin.firestore.FieldValue.arrayRemove(userId)
                        : admin.firestore.FieldValue.arrayUnion(userId),
                });
            return json(200, { ok: true });
        } catch (e: any) {
            console.error("[chat/reaction]", e?.message);
            return json(500, { error: "Failed to toggle reaction" });
        }
    }

    // POST /chat/pin — toggle pin flag
    if (method === "POST" && rawPath === "/chat/pin") {
        if (!firestore) return json(503, { error: "DB unavailable" });
        const { channelId, messageId, pinned } = body;
        if (!channelId || !messageId) return json(400, { error: "Missing fields" });
        try {
            await firestore
                .collection("chat_channels").doc(channelId)
                .collection("messages").doc(messageId)
                .update({ pinned: !!pinned });
            return json(200, { ok: true });
        } catch (e: any) {
            console.error("[chat/pin]", e?.message);
            return json(500, { error: "Failed to toggle pin" });
        }
    }

    // ── GET /public-playlist/:slug ——————————————————————————————————————————————
    // No auth required. Returns the published playlist + song snapshots.
    const publicPlaylistMatch = rawPath.match(/^\/public-playlist\/([^/]+)$/);
    if (publicPlaylistMatch && method === "GET") {
        const slug = publicPlaylistMatch[1];
        if (!firestore) return json(500, { error: "DB unavailable" });
        try {
            const doc = await firestore.collection("sharedPlaylists").doc(slug).get();
            if (!doc.exists) return json(404, { error: "Playlist not found" });
            const data = doc.data() as Record<string, any>;
            const storedSongs: any[] = data.songs ?? [];

            // Live-enrich songs with current video_url from the songs collection.
            // This ensures playback works even if the playlist was published before
            // YouTube URLs were added to the songs in Song Management.
            if (storedSongs.length > 0) {
                const songIds = storedSongs.map((s: any) => s.id).filter(Boolean);
                const chunks: string[][] = [];
                for (let i = 0; i < songIds.length; i += 30) chunks.push(songIds.slice(i, i + 30));

                const liveMap: Record<string, string> = {};
                await Promise.all(chunks.map(async (chunk: string[]) => {
                    const snap = await firestore!.collection("songs")
                        .where(admin.firestore.FieldPath.documentId(), "in", chunk).get();
                    snap.docs.forEach((d: any) => {
                        const v = (d.data() as any).video_url ?? "";
                        if (v) liveMap[d.id] = v;
                    });
                }));

                data.songs = storedSongs.map((s: any) => ({
                    ...s,
                    youtubeUrl: liveMap[s.id] ?? s.youtubeUrl ?? "",
                }));
            }

            return json(200, data, {
                "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
                "Access-Control-Allow-Origin": "*",
            });
        } catch (e: any) {
            console.error("[public-playlist/get]", e?.message);
            return json(500, { error: "Failed to load playlist" });
        }
    }

    // ── GET /public-playlist/check-slug?slug=... ———————————————————————————————
    if (rawPath === "/public-playlist/check-slug" && method === "GET") {
        const slugToCheck = event.queryStringParameters?.slug ?? "";
        if (!slugToCheck) return json(400, { error: "slug required" });
        if (!firestore) return json(500, { error: "DB unavailable" });
        try {
            const doc = await firestore.collection("sharedPlaylists").doc(slugToCheck).get();
            return json(200, { available: !doc.exists });
        } catch { return json(200, { available: true }); }
    }

    // ── POST /public-playlist/sync-name ————————————————————————————————————————
    // Lightweight name/emoji sync — called on every playlist rename in the app.
    if (rawPath === "/public-playlist/sync-name" && method === "POST") {
        if (!firestore) return json(500, { error: "DB unavailable" });
        const { slug, name, emoji } = body as { slug: string; name: string; emoji?: string };
        if (!slug || !name) return json(400, { error: "slug and name required" });
        try {
            const ref = firestore.collection("sharedPlaylists").doc(slug);
            const snap = await ref.get();
            if (!snap.exists) return json(404, { error: "Playlist not found" });
            await ref.update({ name, emoji: emoji ?? "🎵", updatedAt: new Date().toISOString() });
            return json(200, { success: true });
        } catch (e: any) {
            console.error("[public-playlist/sync-name]", e?.message);
            return json(500, { error: "Failed to sync name" });
        }
    }

    // ── POST /public-playlist/publish ——————————————————————————————————————————
    if (rawPath === "/public-playlist/publish" && method === "POST") {
        if (!firestore) return json(500, { error: "DB unavailable" });
        const { slug, playlist: pl, songs, unpublish } = body as {
            slug: string;
            playlist: { name: string; emoji: string; description?: string; bannerUrl?: string; accentColor?: string };
            songs: Array<{ id: string; title: string; artist?: string; youtubeUrl?: string; lyrics?: string; chords?: string }>;
            unpublish?: boolean;
        };
        if (!slug) return json(400, { error: "slug required" });
        if (!/^[a-z0-9-]{3,80}$/.test(slug))
            return json(400, { error: "Invalid slug. Use only lowercase letters, numbers and hyphens (3–80 chars)." });
        try {
            const ref = firestore.collection("sharedPlaylists").doc(slug);
            if (unpublish) { await ref.delete(); return json(200, { success: true, unpublished: true }); }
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
            return json(200, { success: true, slug });
        } catch (e: any) {
            console.error("[public-playlist/publish]", e?.message);
            return json(500, { error: "Failed to publish playlist" });
        }
    }

    // ── GET /playlist-manifest/:slug ————————————————————————————————————————————
    // No auth required. Returns a PWA manifest scoped to /p/:slug so that iOS/Android
    // "Add to Home Screen" pins the specific playlist URL, not the root "/".
    const manifestMatch = rawPath.match(/^\/playlist-manifest\/([^/]+)$/);
    if (manifestMatch && method === "GET") {
        const slug = manifestMatch[1];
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
        return {
            statusCode: 200,
            headers: {
                "Content-Type": "application/manifest+json",
                "Cache-Control": "no-store",
            },
            body: JSON.stringify(manifest),
        };
    }
    // ── LEAVES ──────────────────────────────────────────────────────────────────
    // ── LEAVES ──────────────────────────────────────────────────────────────────
    if (rawPath === "/leaves" && method === "GET") {
        try {
            let leaves: any[] | null = cacheGet("leaves");
            if (!leaves) {
                const snapshot = await firestore.collection("leaves").get();
                leaves = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                leaves.sort((a: any, b: any) => {
                    const aTime = typeof a.createdAt === "number" ? a.createdAt : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
                    const bTime = typeof b.createdAt === "number" ? b.createdAt : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
                    return bTime - aTime;
                });
                cacheSet("leaves", leaves);
            }
            return json(200, leaves);
        } catch (e: any) {
            console.error("Failed to fetch leaves:", e?.message);
            return json(500, { error: "Failed to fetch leaves" });
        }
    }
    if (rawPath === "/leaves" && method === "POST") {
        try {
            const data = { ...body };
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
            cacheDel("leaves");

            if (notifyAdmin && data.status === "pending") {
                await firestore.collection("notifications").add({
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
                    readBy: [],
                    deletedBy: [],
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                }).catch(err => console.error("Failed to add leave notification:", err));
            }

            return json(200, { id: docRef.id, ...data });
        } catch (e: any) {
            console.error("Failed to create leave:", e?.message);
            return json(500, { error: "Failed to create leave" });
        }
    }
    const leaveMatch = rawPath.match(/^\/leaves\/([^/]+)$/);
    if (leaveMatch) {
        const id = leaveMatch[1];
        if (method === "PATCH" || method === "PUT") {
            try {
                const data = { ...body };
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
                cacheDel("leaves");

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

                // 2. Send notification to the member whose leave was approved/rejected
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
                                    cacheDel("members");
                                    console.log(`[leaves] Backfilled userId=${targetUserId} on member ${leaveData.memberId}`);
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
                                console.log(`[leaves] Notification sent to userId=${targetUserId} for leave ${id} status=${data.status}`);
                            } else {
                                console.warn(`[leaves] Member ${leaveData.memberId} has no userId and no email — notification skipped`);
                            }
                        }
                    } catch (notifErr: any) {
                        console.error("[leaves] Failed to send status notification:", notifErr?.message);
                    }
                }

                return json(200, { ok: true });
            } catch (e: any) {
                console.error("Failed to update leave:", e?.message);
                return json(500, { error: "Failed to update leave" });
            }
        }
        if (method === "DELETE") {
            try {
                const leaveDoc = await firestore.collection("leaves").doc(id).get();
                const leaveData = leaveDoc.data();

                await firestore.collection("leaves").doc(id).delete();
                cacheDel("leaves");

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

                return json(200, { ok: true });
            } catch (e: any) {
                console.error("Failed to delete leave:", e?.message);
                return json(500, { error: "Failed to delete leave" });
            }
        }
    }

    return json(404, { error: "Not found" });

};

// ─── PLAYGROUND TRELLO (appended below closing brace intentionally via script) ─
