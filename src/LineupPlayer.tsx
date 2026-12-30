import { pollWhileVisible } from "./pollWhileVisible";
import React, { useState, useEffect, useRef, useCallback } from "react";
import { useKeepScreenOn } from "./useKeepScreenOn";
import { createPortal } from "react-dom";
import { X, ListMusic, Shuffle, Repeat, Repeat1, Music2, Play, Pause, ChevronLeft, ChevronRight, Volume2 } from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────
export interface LineupTrack {
  songId: string;
  title: string;
  artist: string;
  videoUrl: string;
  mood: "joyful" | "solemn";
  eventName: string;
  eventDate: string;
  serviceType?: string;
}

export interface CurrentUser {
  uid: string;
  name: string;
  photo: string;
  email: string;
}

interface ListenEntry {
  userId: string;
  name: string;
  photo: string;
  email: string;
  listenedAt: string;
}

type LoopMode = "none" | "all" | "one";
type PlayerMode = "full" | "medium" | "mini";

declare global { interface Window { YT: any; } }

const MINI_W = 288, MEDIUM_W = 360;

// ── Helpers ───────────────────────────────────────────────────────────────────
function trackKey(t: LineupTrack) { return `${t.eventDate}_${t.songId}_${t.mood}`; }

function extractVideoId(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname === "youtu.be") return u.pathname.slice(1).split("?")[0];
    if (u.hostname.includes("youtube.com"))
      return u.searchParams.get("v") ?? u.pathname.split("/").filter(Boolean).pop() ?? "";
  } catch { /**/ }
  return "";
}

const ytThumb = (id: string) => `https://img.youtube.com/vi/${id}/mqdefault.jpg`;

function fmtDate(d: string) {
  try { return new Date(d + "T00:00:00").toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" }); }
  catch { return d; }
}

// ── Sub-components ────────────────────────────────────────────────────────────
function DragDots() {
  return (
    <div className="grid grid-cols-3 gap-[3px] pointer-events-none shrink-0">
      {Array.from({ length: 9 }).map((_, i) => <div key={i} className="w-[3px] h-[3px] rounded-full bg-gray-400 dark:bg-gray-500" />)}
    </div>
  );
}

function MarqueeText({ text, className = "" }: { text: string; className?: string }) {
  return (
    <div className="overflow-hidden min-w-0 flex-1">
      <div className="flex whitespace-nowrap" style={{ animation: "lpMarquee 7s linear infinite" }}>
        <span className={`shrink-0 pr-14 ${className}`}>{text}</span>
        <span className={`shrink-0 pr-14 ${className}`} aria-hidden="true">{text}</span>
      </div>
    </div>
  );
}

function MoodPill({ mood }: { mood: "joyful" | "solemn" }) {
  return mood === "joyful"
    ? <span className="px-2 py-0.5 rounded-full text-[10.5px] font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-400">Joyful</span>
    : <span className="px-2 py-0.5 rounded-full text-[10.5px] font-extrabold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">Solemn</span>;
}

function Avatar({ name, photo, size = 16 }: { name: string; photo: string; size?: number }) {
  const [err, setErr] = useState(false);
  const init = (name || "?").split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase();
  const ok = photo?.startsWith("http") && !err;
  return ok
    ? <img src={photo} alt={name} title={name} onError={() => setErr(true)} style={{ width: size, height: size }} className="rounded-full object-cover border border-white dark:border-gray-800 shrink-0" />
    : <div title={name} style={{ width: size, height: size }} className="rounded-full bg-indigo-600 border border-white dark:border-gray-800 flex items-center justify-center text-[7px] font-bold text-white shrink-0">{init}</div>;
}

// ── Props ─────────────────────────────────────────────────────────────────────
interface Props {
  tracks: LineupTrack[];
  currentUser: CurrentUser;
  onClose: () => void;
}

// ── LineupPlayer ──────────────────────────────────────────────────────────────
export default function LineupPlayer({ tracks, currentUser, onClose }: Props) {
  const [currentIdx, setCurrentIdx] = useState(0);
  // Mobile starts in mini — floats bottom-right, fully draggable (same as desktop)
  const [mode, setMode] = useState<PlayerMode>(() =>
    typeof window !== "undefined" && window.innerWidth < 640 ? "mini" : "full"
  );
  const [isShuffled, setIsShuffled] = useState(false);
  const [loopMode, setLoopMode] = useState<LoopMode>("all");
  const [isPlaying, setIsPlaying] = useState(false);
  useKeepScreenOn(isPlaying);
  const [playerReady, setPlayerReady] = useState(false);
  const [needsSound, setNeedsSound] = useState(false); // playing muted because the browser refused sound
  const soundChecks = useRef<ReturnType<typeof setTimeout>[]>([]);
  const stopSoundChecks = () => { soundChecks.current.forEach(clearTimeout); soundChecks.current = []; };
  const [thumbErr, setThumbErr] = useState(false);
  const [listens, setListens] = useState<Record<string, ListenEntry[]>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});

  // Drag state
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ dragging: boolean; startPX: number; startPY: number; startX: number; startY: number }>(
    { dragging: false, startPX: 0, startPY: 0, startX: 0, startY: 0 }
  );
  const shellRef = useRef<HTMLDivElement>(null);
  const prevMode = useRef<PlayerMode>("full");

  useEffect(() => {
    if (prevMode.current === "full" && mode !== "full") setDragPos(null);
    prevMode.current = mode;
  }, [mode]);

  const vw = () => window.visualViewport?.width ?? window.innerWidth;
  const vh = () => window.visualViewport?.height ?? window.innerHeight;
  const shellW = () => Math.min(mode === "mini" ? MINI_W : MEDIUM_W, vw() - 16);

  const onDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode === "full") return;
    if ((e.target as HTMLElement).closest("button, input, select, textarea, a")) return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    const rect = shellRef.current?.getBoundingClientRect(); const W = shellW();
    const startX = rect?.left ?? (vw() - W - 16), startY = rect?.top ?? (vh() - (rect?.height ?? 260) - 16);
    dragRef.current = { dragging: true, startPX: e.clientX, startPY: e.clientY, startX, startY };
    setDragPos({ x: startX, y: startY });
  };
  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.dragging) return;
    const W = shellW(), shellH = shellRef.current?.offsetHeight ?? 260;
    const dx = e.clientX - dragRef.current.startPX, dy = e.clientY - dragRef.current.startPY;
    setDragPos({ x: Math.max(0, Math.min(vw() - W, dragRef.current.startX + dx)), y: Math.max(0, Math.min(vh() - shellH, dragRef.current.startY + dy)) });
  };
  const onDragEnd = (e?: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.dragging) return; dragRef.current.dragging = false;
    if (e && e.clientX >= vw() / 2 && e.clientY >= vh() / 2) setDragPos(null);
  };

  // Refs for YT closure
  const currentIdxRef = useRef(0); currentIdxRef.current = currentIdx;
  const loopRef = useRef(loopMode); loopRef.current = loopMode;
  const isShuffledRef = useRef(false); isShuffledRef.current = isShuffled;
  const shufflePool = useRef<number[]>([]);
  const loadedId = useRef<string | null>(null);
  const playerRef = useRef<any>(null);
  const autoMarkListenedRef = useRef<(track: LineupTrack | undefined) => void>(() => {});
  const playerDivId = useRef("lp-yt-" + Math.random().toString(36).slice(2)).current;

  const current = tracks[currentIdx];
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx < tracks.length - 1;

  const buildPool = (total: number, excludeIdx: number): number[] => {
    const arr = Array.from({ length: total }, (_, i) => i).filter(i => i !== excludeIdx);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  const toggleShuffle = () => {
    setIsShuffled(prev => {
      const next = !prev;
      shufflePool.current = next ? buildPool(tracks.length, currentIdxRef.current) : [];
      return next;
    });
  };

  const playNext = useCallback(() => {
    const lm = loopRef.current, idx = currentIdxRef.current;
    if (isShuffledRef.current) {
      if (shufflePool.current.length === 0) {
        if (lm === "none") return;
        shufflePool.current = buildPool(tracks.length, idx);
      }
      setCurrentIdx(shufflePool.current.pop()!);
    } else {
      if (idx < tracks.length - 1) setCurrentIdx(idx + 1);
      else if (lm === "all") setCurrentIdx(0);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks.length]);

  const playPrev = () => setCurrentIdx(i => Math.max(0, i - 1));
  const cycleLoop = () => setLoopMode(m => m === "none" ? "all" : m === "all" ? "one" : "none");
  const turnSoundOn = () => {
    const p = playerRef.current; if (!p) return;
    p.unMute(); p.setVolume(100); p.playVideo(); setNeedsSound(false);
  };
  const togglePlay = () => { if (!playerRef.current) return; stopSoundChecks(); isPlaying ? playerRef.current.pauseVideo() : playerRef.current.playVideo(); };

  // ── Create YT Player (once) ───────────────────────────────────────────────
  useEffect(() => {
    let poll: ReturnType<typeof setInterval>;
    const create = () => {
      if (playerRef.current) return;
      const vid = extractVideoId(tracks[0]?.videoUrl ?? "");
      if (!vid || !document.getElementById(playerDivId)) return;
      loadedId.current = vid; // already loading, so the track effect must not load it again
      playerRef.current = new window.YT.Player(playerDivId, {
        videoId: vid,
        playerVars: { autoplay: 1, mute: 1, playsinline: 1, rel: 0, modestbranding: 1 },
        events: {
          onReady: (ev: any) => {
            const p = ev.target;
            p.unMute(); p.setVolume(100); p.playVideo(); setPlayerReady(true);
            // Some browsers (phones especially) stop a video that starts with sound.
            // If it is not playing shortly after, start it muted and offer to turn sound on.
            soundChecks.current = [1000, 2500].map(ms => setTimeout(() => {
              if (![-1, 2, 5].includes(p.getPlayerState())) return; // playing or still loading
              stopSoundChecks(); p.mute(); p.playVideo(); setNeedsSound(true);
            }, ms));
          },
          onStateChange: (ev: any) => {
            if (ev.data === 1) setIsPlaying(true);
            if (ev.data === 2) setIsPlaying(false);
            if (ev.data === 0) {
              setIsPlaying(false);
              // Auto-mark the finished track as listened
              autoMarkListenedRef.current(tracks[currentIdxRef.current]);
              const lm = loopRef.current, idx = currentIdxRef.current;
              if (lm === "one") { playerRef.current?.seekTo(0); playerRef.current?.playVideo(); return; }
              if (isShuffledRef.current) {
                if (shufflePool.current.length === 0) {
                  if (lm === "none") return;
                  shufflePool.current = buildPool(tracks.length, idx);
                }
                setCurrentIdx(shufflePool.current.pop()!);
              } else {
                if (idx < tracks.length - 1) setCurrentIdx(idx + 1);
                else if (lm === "all") setCurrentIdx(0);
              }
            }
          },
        },
      });
    };
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; document.head.appendChild(s);
    }
    if (window.YT?.Player) create();
    else poll = setInterval(() => { if (window.YT?.Player) { clearInterval(poll); create(); } }, 200);
    return () => { clearInterval(poll); stopSoundChecks(); playerRef.current?.destroy(); playerRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load new video when currentIdx changes
  useEffect(() => {
    if (!playerRef.current || !playerReady) return;
    const track = tracks[currentIdx];
    const vid = extractVideoId(track?.videoUrl ?? "");
    if (!vid || vid === loadedId.current) return;
    loadedId.current = vid; setThumbErr(false);
    playerRef.current.loadVideoById(vid);
    setTimeout(() => { try { playerRef.current?.playVideo(); } catch { /**/ } }, 100);
  }, [currentIdx, playerReady, tracks]);

  // Fetch listens
  const fetchListens = useCallback(async () => {
    const keys = tracks.map(trackKey);
    try {
      const res = await fetch("/api/lineup-listens?" + keys.map(k => `key=${encodeURIComponent(k)}`).join("&"));
      if (res.ok) setListens(await res.json());
    } catch { /**/ }
  }, [tracks]);

  useEffect(() => {
    fetchListens();
    return pollWhileVisible(fetchListens, 60_000);
  }, [fetchListens]);

  // ESC: full → medium → mini → close
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (mode === "full") setMode("medium"); else if (mode === "medium") setMode("mini"); else onClose();
    };
    document.addEventListener("keydown", h); return () => document.removeEventListener("keydown", h);
  }, [mode, onClose]);

  // Toggle listened (used internally for auto-mark; can also toggle off if already listened)
  const toggleListened = useCallback(async (track: LineupTrack) => {
    const key = trackKey(track);
    const existing = listens[key] ?? [];
    const iListened = existing.some(e => e.userId === currentUser.uid);
    const entry: ListenEntry = {
      userId: currentUser.uid,
      name: currentUser.name || "Team Member",
      photo: currentUser.photo || "",
      email: currentUser.email || "",
      listenedAt: new Date().toISOString(),
    };
    setSaving(prev => ({ ...prev, [key]: true }));
    const optimistic = iListened ? existing.filter(e => e.userId !== currentUser.uid) : [...existing, entry];
    setListens(prev => ({ ...prev, [key]: optimistic }));
    try {
      await fetch("/api/lineup-listens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, action: iListened ? "remove" : "add", entry, songId: track.songId, songTitle: track.title, mood: track.mood, eventName: track.eventName, eventDate: track.eventDate }),
      });
      await fetchListens();
    } catch {
      setListens(prev => ({ ...prev, [key]: existing }));
    } finally {
      setSaving(prev => ({ ...prev, [key]: false }));
    }
  }, [listens, currentUser, fetchListens]);

  // Keep autoMarkListenedRef synced — add-only (never removes)
  useEffect(() => {
    autoMarkListenedRef.current = (track: LineupTrack | undefined) => {
      if (!track) return;
      const key = trackKey(track);
      const existing = listens[key] ?? [];
      if (existing.some(e => e.userId === currentUser.uid)) return; // already marked
      toggleListened(track);
    };
  }, [toggleListened, listens, currentUser.uid]);

  if (!current) return null;
  const currentKey = trackKey(current);
  const currentEntries = listens[currentKey] ?? [];
  const videoId = extractVideoId(current.videoUrl);

  // ── Shared UI helpers ─────────────────────────────────────────────────────
  // Songs grouped under their service; the list already arrives in date order
  const groups: { key: string; name: string; date: string; items: { t: LineupTrack; i: number }[] }[] = [];
  tracks.forEach((t, i) => {
    const key = `${t.eventDate}_${t.eventName}`;
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push({ t, i });
    else groups.push({ key, name: t.eventName, date: t.eventDate, items: [{ t, i }] });
  });

  const btnCls = "w-10 h-10 flex items-center justify-center rounded-xl text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 hover:text-gray-900 dark:hover:text-white transition-colors";
  const cycleBtn = () => (
    <button onClick={() => setMode(m => m === "full" ? "medium" : m === "medium" ? "mini" : "full")} title="Cycle size" aria-label="Change size" className={btnCls}>
      <svg width="16" height="16" viewBox="0 0 19 19" fill="none">
        <path d="M13.7 0.5H5.3C3.61984 0.5 2.77976 0.5 2.13803 0.82698C1.57354 1.1146 1.1146 1.57354 0.82698 2.13803C0.5 2.77976 0.5 3.61984 0.5 5.3V13.7C0.5 15.3802 0.5 16.2202 0.82698 16.862C1.1146 17.4265 1.57354 17.8854 2.13803 18.173C2.77976 18.5 3.61984 18.5 5.3 18.5H13.7C15.3802 18.5 16.2202 18.5 16.862 18.173C17.4265 17.8854 17.8854 17.4265 18.173 16.862C18.5 16.2202 18.5 15.3802 18.5 13.7V5.3M13.7 0.5C15.3802 0.5 16.2202 0.5 16.862 0.82698C17.4265 1.1146 17.8854 1.57354 18.173 2.13803C18.5 2.77976 18.5 3.61984 18.5 5.3M13.7 0.5H12.7C11.5799 0.5 11.0198 0.5 10.592 0.717987C10.2157 0.909734 9.90973 1.21569 9.71799 1.59202C9.5 2.01984 9.5 2.57989 9.5 3.7V6.3C9.5 7.4201 9.5 7.98016 9.71799 8.40798C9.90973 8.78431 10.2157 9.09027 10.592 9.28201C11.0198 9.5 11.5799 9.5 12.7 9.5H15.3C16.4201 9.5 16.9802 9.5 17.408 9.28201C17.7843 9.09027 18.0903 8.78431 18.282 8.40798C18.5 7.98016 18.5 7.42011 18.5 6.3V5.3M10 9L4.5 14.5M4.5 14.5H9.5M4.5 14.5L4.5 9.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </button>
  );
  const closeBtn = () => <button onClick={onClose} title="Close" aria-label="Close player" className={btnCls}><X size={17} /></button>;

  const toggleCls = (on: boolean) => `w-11 h-11 flex items-center justify-center rounded-xl transition-colors shrink-0 ${on ? "bg-indigo-100 dark:bg-indigo-900/50 text-indigo-600 dark:text-indigo-300" : "text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"}`;
  const stepCls = "w-11 h-11 flex items-center justify-center rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-30 transition-colors shrink-0";
  const loopLabel = loopMode === "none" ? "No Loop" : loopMode === "all" ? "Loop All" : "Loop One";
  const shuffleBtn = () => <button onClick={toggleShuffle} title="Shuffle" aria-label="Shuffle" aria-pressed={isShuffled} className={toggleCls(isShuffled)}><Shuffle size={18} /></button>;
  const loopBtn = () => <button onClick={cycleLoop} title={loopLabel} aria-label={loopLabel} className={toggleCls(loopMode !== "none")}>{loopMode === "one" ? <Repeat1 size={18} /> : <Repeat size={18} />}</button>;
  const prevBtn = () => <button onClick={playPrev} disabled={!hasPrev} title="Previous" aria-label="Previous" className={stepCls}><ChevronLeft size={20} /></button>;
  const nextBtn = () => <button onClick={playNext} disabled={!hasNext} title="Next" aria-label="Next" className={stepCls}><ChevronRight size={20} /></button>;
  const playBtn = (size: number) => (
    <button onClick={togglePlay} title={isPlaying ? "Pause" : "Play"} aria-label={isPlaying ? "Pause" : "Play"}
      className="flex items-center justify-center rounded-full bg-indigo-600 hover:bg-indigo-700 text-white active:scale-95 transition-all shrink-0" style={{ width: size, height: size }}>
      {isPlaying ? <Pause size={size * 0.38} fill="currentColor" /> : <Play size={size * 0.38} fill="currentColor" />}
    </button>
  );
  const transport = (size: number) => (
    <div className="flex items-center justify-center gap-3">
      {shuffleBtn()}{prevBtn()}{playBtn(size)}{nextBtn()}{loopBtn()}
    </div>
  );

  const listened = (entries: ListenEntry[]) => entries.length > 0 && (
    <span className="inline-flex items-center gap-1">
      <span className="flex -space-x-1">
        {entries.slice(0, 5).map((e, ei) => <span key={e.userId + ei}><Avatar name={e.name} photo={e.photo} size={15} /></span>)}
      </span>
      <span className="text-[10.5px] font-bold text-gray-500 dark:text-gray-400">
        {entries.length === 1 ? `${entries[0].name.split(" ")[0]} listened` : `${entries.length} listened`}
      </span>
    </span>
  );

  const thumb = () => (
    <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-gray-200 dark:bg-gray-700">
      {videoId && !thumbErr
        ? <img src={ytThumb(videoId)} alt={current.title} className="w-full h-full object-cover" onError={() => setThumbErr(true)} />
        : <div className="w-full h-full flex items-center justify-center"><Music2 size={18} className="text-gray-400" /></div>}
    </div>
  );
  const nowTitle = () => (
    <div className="flex-1 min-w-0 overflow-hidden">
      <MarqueeText text={current.title} className="text-sm font-bold text-gray-900 dark:text-white" />
      {current.artist && <MarqueeText text={current.artist} className="text-xs text-gray-500 dark:text-gray-400" />}
    </div>
  );

  const trackRow = (t: LineupTrack, i: number) => {
    const vid = extractVideoId(t.videoUrl);
    const isActive = i === currentIdx;
    return (
      <button
        key={`${t.songId}-${t.mood}-${i}`}
        onClick={() => setCurrentIdx(i)}
        aria-current={isActive}
        className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors ${isActive ? "bg-indigo-100 dark:bg-indigo-900/40" : "hover:bg-gray-100 dark:hover:bg-gray-700/60"}`}
      >
        <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-gray-200 dark:bg-gray-700">
          {vid
            ? <img src={ytThumb(vid)} alt={t.title} className="w-full h-full object-cover" />
            : <div className="w-full h-full flex items-center justify-center"><Music2 size={16} className="text-gray-400" /></div>}
          {isActive && (
            <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
              <div className="flex gap-0.5 items-end h-4">
                <span className="w-[3px] bg-white animate-bounce rounded-sm" style={{ height: "100%", animationDelay: "0ms" }} />
                <span className="w-[3px] bg-white animate-bounce rounded-sm" style={{ height: "65%", animationDelay: "150ms" }} />
                <span className="w-[3px] bg-white animate-bounce rounded-sm" style={{ height: "85%", animationDelay: "300ms" }} />
              </div>
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-semibold truncate leading-tight ${isActive ? "text-indigo-700 dark:text-indigo-300" : "text-gray-900 dark:text-white"}`}>{t.title}</p>
          {t.artist && <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">{t.artist}</p>}
          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            <MoodPill mood={t.mood} />
            {listened(listens[trackKey(t)] ?? [])}
          </div>
        </div>
      </button>
    );
  };

  const songList = () => groups.map(g => (
    <section key={g.key}>
      <div className="flex items-baseline justify-between gap-2 px-2.5 pt-3 pb-1.5">
        <p className="min-w-0 truncate text-xs font-extrabold text-gray-900 dark:text-white">{g.name}</p>
        <p className="shrink-0 text-[11.5px] font-bold text-gray-500 dark:text-gray-400">{fmtDate(g.date)}</p>
      </div>
      {g.items.map(({ t, i }) => trackRow(t, i))}
    </section>
  ));

  // Draggable style — mobile snaps to bottom by default, becomes free-floating after first drag.
  // Desktop always floats bottom-right and is draggable from the start.
  const isMobileView = (window.visualViewport?.width ?? window.innerWidth) < 640;
  const mobileDefaultStyle = {
    bottom: 0, left: 0, right: 0, width: "100%",
    borderRadius: "16px 16px 0 0",
    touchAction: "none" as const,
    maxHeight: mode === "medium" ? "60vh" : undefined,
  };
  const draggableStyle = dragPos
    ? { left: dragPos.x, top: dragPos.y, right: "auto", bottom: "auto", touchAction: "none" as const, cursor: dragRef.current.dragging ? "grabbing" : "grab", transition: dragRef.current.dragging ? "none" : "left 0.15s, top 0.15s" }
    : isMobileView
      ? mobileDefaultStyle  // snap to bottom until first drag
      : { right: 16, bottom: 16, left: "auto", top: "auto", touchAction: "none" as const, cursor: dragRef.current.dragging ? "grabbing" : "grab" };

  const playerUI = (
    <>
      <style>{`@keyframes lpMarquee { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }`}</style>

      {mode === "full" && <div className="fixed inset-0 z-[9998] bg-black/70 backdrop-blur-sm" onClick={() => setMode("medium")} />}

      <div
        ref={shellRef}
        className={`fixed z-[9999] bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-[0_8px_40px_rgba(0,0,0,0.35)] rounded-2xl overflow-hidden flex flex-col ${
          mode === "full" ? "h-[min(95vh,660px)] md:h-auto md:max-h-[95vh]" : ""
        }`}
        style={mode === "full"
          ? { top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: "min(95vw,960px)" }
          : dragPos
            ? { ...draggableStyle, width: mode === "medium" ? `min(${MEDIUM_W}px, calc(100vw - 16px))` : `min(${MINI_W}px, calc(100vw - 16px))` }
            : isMobileView
              ? draggableStyle
              : { ...draggableStyle, width: mode === "medium" ? MEDIUM_W : MINI_W }}
        onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd}
      >
        {/* ── FULL HEADER ─────────────────────────────────────────────── */}
        {mode === "full" && (
          <div className="flex items-center justify-between pl-4 pr-2 py-1.5 border-b border-gray-200 dark:border-gray-700 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <ListMusic size={16} className="text-indigo-500 shrink-0" />
              <span className="text-sm font-bold text-gray-900 dark:text-white">Lineup Playlist</span>
              <span className="text-xs text-gray-500 dark:text-gray-400 shrink-0">{tracks.length} song{tracks.length !== 1 ? "s" : ""}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">{cycleBtn()}{closeBtn()}</div>
          </div>
        )}

        {/* ── MEDIUM HEADER ───────────────────────────────────────────── */}
        {mode === "medium" && (
          <div className="flex items-center gap-3 pl-4 pr-2 py-2 shrink-0 select-none border-b border-gray-200 dark:border-gray-700">
            <DragDots />
            <span className="text-sm font-bold text-gray-900 dark:text-white flex-1 truncate">Lineup Playlist</span>
            <div className="flex items-center gap-0.5">{cycleBtn()}{closeBtn()}</div>
          </div>
        )}

        {/* ── MINI HEADER ─────────────────────────────────────────────── */}
        {mode === "mini" && (
          <div className="flex items-center gap-2 pl-3 pr-1.5 pt-1 select-none shrink-0">
            <DragDots />
            <span className="flex-1 min-w-0 truncate text-xs font-semibold text-gray-500 dark:text-gray-400">
              {currentIdx + 1}/{tracks.length} in {current.eventName}
            </span>
            <div className="flex items-center shrink-0">{cycleBtn()}{closeBtn()}</div>
          </div>
        )}

        {/* Full size puts the video and the list side by side on wide screens.
            The video stays at this spot in the tree in every size, so it is never
            reloaded and audio keeps playing when it is hidden. */}
        <div className={mode === "full" ? "flex-1 min-h-0 flex flex-col md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]" : "shrink-0"}>
          <div className={mode === "full" ? "shrink-0 md:min-h-0 md:overflow-y-auto" : ""}>
            <div
              className="relative w-full bg-black overflow-hidden"
              style={mode === "full" ? { paddingBottom: "56.25%" } : { height: 0 }}
            >
              <div id={playerDivId} className="absolute inset-0 w-full h-full" />
            </div>
            {mode === "full" && (
              <div className="px-4 py-3 space-y-3 md:space-y-0 md:flex md:items-center md:gap-3">
                <div className="min-w-0 md:flex-1">
                  <p className="text-base font-bold text-gray-900 dark:text-white truncate leading-tight">{current.title}</p>
                  {current.artist && <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">{current.artist}</p>}
                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                    <MoodPill mood={current.mood} />
                    <span className="text-[10.5px] font-bold text-gray-500 dark:text-gray-400">{current.eventName}, {fmtDate(current.eventDate)}</span>
                    {listened(currentEntries)}
                  </div>
                </div>
                {transport(56)}
              </div>
            )}
          </div>

          {mode === "full" && (
            <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden border-t md:border-t-0 md:border-l border-gray-200 dark:border-gray-700">
              {/* On wide screens the list takes the height of the video column and scrolls inside it */}
              <div className="flex-1 min-h-0 overflow-y-auto px-1.5 pb-1.5 md:absolute md:inset-0" style={{ WebkitOverflowScrolling: "touch", scrollbarWidth: "thin" }}>
                {songList()}
              </div>
            </div>
          )}
        </div>

        {needsSound && (
          <button type="button" onClick={turnSoundOn}
            className="shrink-0 mx-3 my-2 min-h-[40px] flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-bold">
            <Volume2 size={15} /> Tap for sound
          </button>
        )}

        {/* ── MEDIUM: playlist on top, controls below ─────────────────── */}
        {mode === "medium" && (
          <>
            <div className="min-h-0 overflow-y-auto px-1.5 pb-1.5" style={{ maxHeight: 340, WebkitOverflowScrolling: "touch", scrollbarWidth: "thin" }}>
              {songList()}
            </div>
            <div className="shrink-0 px-3 py-2.5 space-y-1.5 border-t border-gray-200 dark:border-gray-700">
              <div className="flex items-center gap-3">{thumb()}{nowTitle()}</div>
              {transport(48)}
            </div>
          </>
        )}

        {/* ── MINI: song with play button, other controls below ────────── */}
        {mode === "mini" && (
          <div className="px-3 pb-2 shrink-0">
            <div className="flex items-center gap-3">{thumb()}{nowTitle()}{playBtn(48)}</div>
            <div className="flex items-center justify-around pt-1">
              {shuffleBtn()}{prevBtn()}{nextBtn()}{loopBtn()}
            </div>
          </div>
        )}
      </div>
    </>
  );

  return createPortal(playerUI, document.body);
}
