import React, { useState, useEffect, useRef, useCallback } from "react";
import { useKeepScreenOn } from "./useKeepScreenOn";
import { createPortal } from "react-dom";
import { X, ListMusic, Shuffle, Repeat, Repeat1, Music2, Play, Pause, ChevronLeft, ChevronRight, Check } from "lucide-react";

export interface LibraryTrack { id: string; title: string; artist: string; videoUrl: string; isFutureLineup?: boolean; }
interface Props { tracks: LibraryTrack[]; futureLineupSongs?: LibraryTrack[]; startIndex?: number; onClose: () => void; }
declare global { interface Window { YT: any; } }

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


type LoopMode = "none" | "all" | "one";
type PlayerMode = "full" | "medium" | "mini";
const MINI_W = 288, MEDIUM_W = 360;

function DragDots() {
  return (
    <div className="grid grid-cols-3 gap-[3px] pointer-events-none shrink-0">
      {Array.from({ length: 9 }).map((_, i) => <div key={i} className="w-[3px] h-[3px] rounded-full bg-gray-400" />)}
    </div>
  );
}
function MarqueeText({ text, className = "" }: { text: string; className?: string }) {
  return (
    <div className="overflow-hidden min-w-0 flex-1">
      <div className="flex whitespace-nowrap" style={{ animation: "slpMarquee 7s linear infinite" }}>
        <span className={`shrink-0 pr-14 ${className}`}>{text}</span>
        <span className={`shrink-0 pr-14 ${className}`} aria-hidden="true">{text}</span>
      </div>
    </div>
  );
}

export default function SongsLibraryPlayer({ tracks, futureLineupSongs, startIndex = 0, onClose }: Props) {
  const [queue, setQueue] = useState<LibraryTrack[]>(() => {
    if (startIndex <= 0) return tracks;
    return [tracks[startIndex], ...tracks.slice(0, startIndex), ...tracks.slice(startIndex + 1)];
  });
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isShuffled, setIsShuffled] = useState(false);
  const [loopMode, setLoopMode]     = useState<LoopMode>("all");
  const [playerReady, setPlayerReady] = useState(false);
  const [isPlaying, setIsPlaying]     = useState(false);
  useKeepScreenOn(isPlaying);
  const [thumbErr, setThumbErr]       = useState(false);
  const [showFutureOnly, setShowFutureOnly] = useState(false);

  // futureLineupSongs from parent = ALL tagged songs (with or without video URL).
  // futurePlayableTracks = only those with a video URL (for the actual playback queue).
  const allFutureDisplayTracks = futureLineupSongs ?? tracks.filter(t => t.isFutureLineup);
  const futurePlayableTracks   = allFutureDisplayTracks.filter(t => !!t.videoUrl);

  // The active playback queue:
  //   • showFutureOnly ON  → only future lineup songs that HAVE a video URL
  //   • showFutureOnly OFF → full library (songs with video URLs)
  const activeQueue = showFutureOnly && futurePlayableTracks.length > 0
    ? futurePlayableTracks
    : tracks;
  // On mobile, start in mini so the bottom-snap appears immediately (no backdrop tap-through bug)
  const [mode, setMode] = useState<PlayerMode>(() =>
    typeof window !== "undefined" && window.innerWidth < 640 ? "mini" : "full"
  );

  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ dragging: boolean; startPX: number; startPY: number; startX: number; startY: number }>
    ({ dragging: false, startPX: 0, startPY: 0, startX: 0, startY: 0 });
  const shellRef = useRef<HTMLDivElement>(null);
  const prevMode = useRef<PlayerMode>("full");
  const isMobileRef = useRef(typeof window !== "undefined" && window.innerWidth < 640);

  useEffect(() => { if (prevMode.current === "full" && mode !== "full") setDragPos(null); prevMode.current = mode; }, [mode]);

  const vw = () => window.visualViewport?.width  ?? window.innerWidth;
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

  const currentIdxRef = useRef(0); currentIdxRef.current = currentIdx;
  const queueRef      = useRef(queue); queueRef.current = queue;
  const loopRef       = useRef(loopMode); loopRef.current = loopMode;
  const isShuffledRef = useRef(false); isShuffledRef.current = isShuffled;
  // Remaining indices to play in shuffle mode (pre-randomised, consumed one by one)
  const shufflePool   = useRef<number[]>([]);
  const loadedId      = useRef<string | null>(null);
  const playerRef     = useRef<any>(null);
  const playerDivId   = useRef("slp-yt-" + Math.random().toString(36).slice(2)).current;

  useEffect(() => {
    let poll: ReturnType<typeof setInterval>;
    const create = () => {
      if (playerRef.current) return;
      const vid = extractVideoId(queue[0]?.videoUrl ?? "");
      if (!vid || !document.getElementById(playerDivId)) return;
      playerRef.current = new window.YT.Player(playerDivId, {
        videoId: vid,
        playerVars: { autoplay: 1, mute: 1, playsinline: 1, rel: 0, modestbranding: 1 },
        events: {
          onReady: (ev: any) => { ev.target.unMute(); ev.target.setVolume(100); ev.target.playVideo(); setIsPlaying(true); setPlayerReady(true); },
          onStateChange: (ev: any) => {
            if (ev.data === 1) setIsPlaying(true);
            if (ev.data === 2) setIsPlaying(false);
            if (ev.data === 0) {
              setIsPlaying(false);
              const lm = loopRef.current, idx = currentIdxRef.current, q = queueRef.current;
              if (lm === "one") { playerRef.current?.seekTo(0); playerRef.current?.playVideo(); return; }
              if (isShuffledRef.current) {
                if (shufflePool.current.length === 0) {
                  if (lm === "none") return; // all played, done
                  // refill pool for loop-all
                  shufflePool.current = buildPool(q.length, idx);
                }
                const next = shufflePool.current.pop()!;
                setCurrentIdx(next);
              } else {
                if (idx < q.length - 1) setCurrentIdx(idx + 1);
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
    return () => { clearInterval(poll); playerRef.current?.destroy(); playerRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!playerRef.current || !playerReady) return;
    const track = queue[currentIdx];
    if (!track || track.id === loadedId.current) return;
    loadedId.current = track.id; setThumbErr(false);
    const vid = extractVideoId(track.videoUrl); if (!vid) return;
    playerRef.current.loadVideoById(vid);
    setTimeout(() => { try { playerRef.current?.playVideo(); } catch { /**/ } }, 100);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIdx, playerReady]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (mode === "full") setMode("medium"); else if (mode === "medium") setMode("mini"); else onClose();
    };
    document.addEventListener("keydown", h); return () => document.removeEventListener("keydown", h);
  }, [mode, onClose]);

  // Sync the playback queue when the showFutureOnly filter changes.
  // Display list (shown in the library panel) uses allFutureDisplayTracks (all tagged songs).
  // Playback queue only uses songs that actually have a video URL.
  useEffect(() => {
    const newQueue = showFutureOnly && futurePlayableTracks.length > 0
      ? futurePlayableTracks
      : tracks;
    setQueue(newQueue);
    setCurrentIdx(0);
    loadedId.current = null;

    // Force the player to load track[0] of the NEW queue immediately.
    // We can't rely on the currentIdx effect because currentIdx may already
    // be 0, so React won't see a change and the load effect won't re-fire.
    const firstTrack = newQueue[0];
    if (firstTrack && playerRef.current && playerReady) {
      const vid = extractVideoId(firstTrack.videoUrl);
      if (vid) {
        loadedId.current = firstTrack.id;
        setThumbErr(false);
        playerRef.current.loadVideoById(vid);
        setTimeout(() => { try { playerRef.current?.playVideo(); } catch { /**/ } }, 100);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showFutureOnly]);


  // Build a Fisher-Yates-shuffled pool of all indices except the current one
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
      if (next) {
        // Build a randomised pool of remaining songs (excluding current)
        shufflePool.current = buildPool(queueRef.current.length, currentIdxRef.current);
      } else {
        shufflePool.current = [];
      }
      return next;
    });
  };

  // Advance to the next track respecting shuffle/loop
  const playNext = () => {
    const lm = loopRef.current, idx = currentIdxRef.current, q = queueRef.current;
    if (isShuffledRef.current) {
      if (shufflePool.current.length === 0) {
        if (lm === "none") return;
        shufflePool.current = buildPool(q.length, idx);
      }
      setCurrentIdx(shufflePool.current.pop()!);
    } else {
      if (idx < q.length - 1) setCurrentIdx(idx + 1);
      else if (lm === "all") setCurrentIdx(0);
    }
  };

  const playPrev = () => setCurrentIdx(i => Math.max(0, i - 1));

  const cycleLoop  = () => setLoopMode(m => m === "none" ? "all" : m === "all" ? "one" : "none");
  const togglePlay = () => { if (!playerRef.current) return; isPlaying ? playerRef.current.pauseVideo() : playerRef.current.playVideo(); };

  const current = queue[currentIdx] ?? queue[0] ?? null;
  const videoId = current ? extractVideoId(current.videoUrl) : "";
  const hasPrev = currentIdx > 0, hasNext = currentIdx < queue.length - 1;

  const btnCls = "w-10 h-10 flex items-center justify-center rounded-xl text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 hover:text-gray-900 dark:hover:text-white transition-colors";
  const CycleBtn = () => (
    <button onClick={() => setMode(m => m === "full" ? "medium" : m === "medium" ? "mini" : "full")} title="Cycle size" className={btnCls}>
      <svg width="16" height="16" viewBox="0 0 19 19" fill="none">
        <path d="M13.7 0.5H5.3C3.61984 0.5 2.77976 0.5 2.13803 0.82698C1.57354 1.1146 1.1146 1.57354 0.82698 2.13803C0.5 2.77976 0.5 3.61984 0.5 5.3V13.7C0.5 15.3802 0.5 16.2202 0.82698 16.862C1.1146 17.4265 1.57354 17.8854 2.13803 18.173C2.77976 18.5 3.61984 18.5 5.3 18.5H13.7C15.3802 18.5 16.2202 18.5 16.862 18.173C17.4265 17.8854 17.8854 17.4265 18.173 16.862C18.5 16.2202 18.5 15.3802 18.5 13.7V5.3M13.7 0.5C15.3802 0.5 16.2202 0.5 16.862 0.82698C17.4265 1.1146 17.8854 1.57354 18.173 2.13803C18.5 2.77976 18.5 3.61984 18.5 5.3M13.7 0.5H12.7C11.5799 0.5 11.0198 0.5 10.592 0.717987C10.2157 0.909734 9.90973 1.21569 9.71799 1.59202C9.5 2.01984 9.5 2.57989 9.5 3.7V6.3C9.5 7.4201 9.5 7.98016 9.71799 8.40798C9.90973 8.78431 10.2157 9.09027 10.592 9.28201C11.0198 9.5 11.5799 9.5 12.7 9.5H15.3C16.4201 9.5 16.9802 9.5 17.408 9.28201C17.7843 9.09027 18.0903 8.78431 18.282 8.40798C18.5 7.98016 18.5 7.42011 18.5 6.3V5.3M10 9L4.5 14.5M4.5 14.5H9.5M4.5 14.5L4.5 9.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </button>
  );
  const CloseBtn = () => <button onClick={onClose} title="Close" className={btnCls}><X size={mode === "mini" ? 13 : 15} /></button>;

  const PlayPauseBtn = ({ size }: { size: number }) => (
    <button onClick={togglePlay} title={isPlaying ? "Pause" : "Play"} aria-label={isPlaying ? "Pause" : "Play"}
      className="flex items-center justify-center rounded-full bg-indigo-600 hover:bg-indigo-700 text-white active:scale-95 transition-all shrink-0" style={{ width: size, height: size }}>
      {isPlaying ? <Pause size={size * 0.38} fill="currentColor" /> : <Play size={size * 0.38} fill="currentColor" />}
    </button>
  );

  const toggleCls = (on: boolean) => `w-11 h-11 flex items-center justify-center rounded-xl transition-colors shrink-0 ${on ? "bg-indigo-100 dark:bg-indigo-900/50 text-indigo-600 dark:text-indigo-300" : "text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"}`;
  const stepCls = "w-11 h-11 flex items-center justify-center rounded-xl text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-30 transition-colors shrink-0";
  const loopLabel = loopMode === "none" ? "No Loop" : loopMode === "all" ? "Loop All" : "Loop One";
  const ShuffleBtn = () => <button onClick={toggleShuffle} title="Shuffle" aria-label="Shuffle" aria-pressed={isShuffled} className={toggleCls(isShuffled)}><Shuffle size={18} /></button>;
  const LoopBtn = () => <button onClick={cycleLoop} title={loopLabel} aria-label={loopLabel} className={toggleCls(loopMode !== "none")}>{loopMode === "one" ? <Repeat1 size={18} /> : <Repeat size={18} />}</button>;
  const PrevBtn = () => <button onClick={playPrev} disabled={!hasPrev} title="Previous" aria-label="Previous" className={stepCls}><ChevronLeft size={20} /></button>;
  const NextBtn = () => <button onClick={playNext} disabled={!hasNext} title="Next" aria-label="Next" className={stepCls}><ChevronRight size={20} /></button>;

  const Transport = () => (
    <div className="flex items-center justify-center gap-3">
      <ShuffleBtn /><PrevBtn /><PlayPauseBtn size={56} /><NextBtn /><LoopBtn />
    </div>
  );

  const Thumb = () => (
    <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-gray-200 dark:bg-gray-700">
      {videoId && !thumbErr ? <img src={ytThumb(videoId)} alt={current.title} className="w-full h-full object-cover" onError={() => setThumbErr(true)} /> : <div className="w-full h-full flex items-center justify-center"><Music2 size={18} className="text-gray-400" /></div>}
    </div>
  );

  const nowTitle = () => (
    <div className="flex-1 min-w-0 overflow-hidden">
      <MarqueeText text={current.title} className="text-sm font-bold text-gray-900 dark:text-white" />
      {current.artist && <MarqueeText text={current.artist} className="text-xs text-gray-500 dark:text-gray-400" />}
    </div>
  );

  const TrackRow = ({ t, i, isDisplayOnly }: { t: LibraryTrack; i: number; isDisplayOnly?: boolean }) => {
    const vid = extractVideoId(t.videoUrl), isActive = !isDisplayOnly && i === currentIdx;
    const hasVideo = !!t.videoUrl;
    return (
      <button
        onClick={() => { if (isDisplayOnly && !hasVideo) return; if (!isDisplayOnly) setCurrentIdx(i); }}
        disabled={isDisplayOnly && !hasVideo}
        className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors ${
          isActive
            ? "bg-indigo-100 dark:bg-indigo-900/40"
            : isDisplayOnly && !hasVideo
              ? "opacity-50 cursor-not-allowed"
              : "hover:bg-gray-100 dark:hover:bg-gray-700/60"
        }`}
      >
        <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-gray-200 dark:bg-gray-700">
          {vid ? <img src={ytThumb(vid)} alt={t.title} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center"><Music2 size={16} className="text-gray-400" /></div>}
          {isActive && (
            <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
              <div className="flex gap-0.5 items-end h-4">
                <span className="w-[3px] bg-white animate-bounce rounded-sm" style={{ height: "100%", animationDelay: "0ms" }} />
                <span className="w-[3px] bg-white animate-bounce rounded-sm" style={{ height: "65%",  animationDelay: "150ms" }} />
                <span className="w-[3px] bg-white animate-bounce rounded-sm" style={{ height: "85%",  animationDelay: "300ms" }} />
              </div>
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-semibold truncate leading-tight ${isActive ? "text-indigo-700 dark:text-indigo-300" : "text-gray-900 dark:text-white"}`}>{t.title}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">{t.artist || "—"}</p>
          {isDisplayOnly && !hasVideo && (
            <span className="inline-block mt-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded">No video link</span>
          )}
        </div>
      </button>
    );
  };

  // Mobile snap: mini & medium both anchor to the bottom full-width
  const isMobile = isMobileRef.current;
  const mobileSnap = isMobile && (mode === "mini" || mode === "medium");

  const draggableStyle = dragPos
    ? { left: dragPos.x, top: dragPos.y, right: "auto", bottom: "auto", touchAction: "none" as const, cursor: dragRef.current.dragging ? "grabbing" : "grab", transition: dragRef.current.dragging ? "none" : "left 0.15s, top 0.15s" }
    : { right: 16, bottom: 16, left: "auto", top: "auto", touchAction: "none" as const, cursor: dragRef.current.dragging ? "grabbing" : "grab" };

  const playerUI = (
    <>
      <style>{`@keyframes slpMarquee { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }`}</style>

      {mode === "full" && <div className="fixed inset-0 z-[9998] bg-black/70 backdrop-blur-sm" onClick={() => setMode("medium")} />}

      <div
        ref={shellRef}
        className={`fixed z-[9999] border border-gray-200 dark:border-gray-700 shadow-[0_8px_40px_rgba(0,0,0,0.35)] rounded-2xl overflow-hidden flex flex-col ${
          mode === "full" ? "h-[min(95vh,660px)] md:h-auto md:max-h-[95vh]" : ""
        } ${
          mode === "mini" ? "bg-gradient-to-br from-indigo-100 to-white dark:from-indigo-950 dark:to-gray-800" : "bg-white dark:bg-gray-800"
        }`}
        style={mode === "full"
          ? { top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: "min(95vw,960px)" }
          : mobileSnap
            ? {
                bottom: 0, left: 0, right: 0, width: "100%",
                borderRadius: "16px 16px 0 0",
                touchAction: "none" as const,
                maxHeight: mode === "medium" ? "60vh" : undefined,
              }
            : { ...draggableStyle, width: mode === "medium" ? `min(${MEDIUM_W}px, calc(100vw - 16px))` : `min(${MINI_W}px, calc(100vw - 16px))` }}
        onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd}
      >

        {/* ── FULL HEADER ─────────────────────────────────────────────── */}
        {mode === "full" && (
          <div className="flex items-center justify-between pl-4 pr-2 py-1.5 border-b border-gray-200 dark:border-gray-700 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <ListMusic size={16} className="text-indigo-500 shrink-0" />
              <span className="text-sm font-bold text-gray-900 dark:text-white">Song Library</span>
              <span className="text-xs text-gray-500 dark:text-gray-400 shrink-0">{queue.length} songs</span>
            </div>
            <div className="flex items-center gap-1 shrink-0"><CycleBtn /><CloseBtn /></div>
          </div>
        )}

        {/* ── MEDIUM HEADER ───────────────────────────────────────────── */}
        {mode === "medium" && (
          <div className="flex items-center gap-3 pl-4 pr-2 py-2 shrink-0 select-none border-b border-gray-200 dark:border-gray-700">
            <DragDots />
            <span className="text-sm font-bold text-gray-900 dark:text-white flex-1 truncate">Song Library</span>
            <div className="flex items-center gap-0.5"><CycleBtn /><CloseBtn /></div>
          </div>
        )}

        {/* ── MINI HEADER ─────────────────────────────────────────────── */}
        {mode === "mini" && (
          <div className="flex items-center gap-2 pl-3 pr-1.5 pt-1 select-none shrink-0">
            <DragDots />
            <span className="flex-1 min-w-0 truncate text-xs font-semibold text-gray-500 dark:text-gray-400">
              {currentIdx + 1}/{queue.length} in {showFutureOnly ? "Future Line-Up" : "Library"}
            </span>
            <div className="flex items-center shrink-0"><CycleBtn /><CloseBtn /></div>
          </div>
        )}

        {/* Full size puts the video and the list side by side on wide screens,
            only as tall as the video and its control bar.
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
                </div>
                <Transport />
              </div>
            )}
          </div>

          {mode === "full" && (
            <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden border-t md:border-t-0 md:border-l border-gray-200 dark:border-gray-700">
              {/* On wide screens the list takes the height of the video column and scrolls inside it */}
              <div className="flex-1 min-h-0 flex flex-col md:absolute md:inset-0">
              <button
                onClick={() => {
                  setShowFutureOnly(v => !v);
                  setCurrentIdx(0);
                  setIsShuffled(false);
                  shufflePool.current = [];
                }}
                aria-pressed={showFutureOnly}
                className="w-full min-h-[48px] shrink-0 flex items-center gap-3 px-4 border-b border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/40 transition-colors"
              >
                <span className={`w-5 h-5 rounded-md flex items-center justify-center border-2 shrink-0 ${showFutureOnly ? "bg-indigo-600 border-indigo-600 text-white" : "border-gray-400"}`}>
                  {showFutureOnly && <Check size={13} strokeWidth={3} />}
                </span>
                <span className="text-sm font-semibold flex-1 text-left text-gray-900 dark:text-white">All Future Line-Up</span>
                {futurePlayableTracks.length > 0 && (
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full shrink-0 bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400">
                    {futurePlayableTracks.length} song{futurePlayableTracks.length !== 1 ? "s" : ""}
                  </span>
                )}
              </button>
              <div className="flex-1 min-h-0 overflow-y-auto p-1.5" style={{ WebkitOverflowScrolling: "touch", scrollbarWidth: "thin" }}>
                {showFutureOnly && allFutureDisplayTracks.length === 0 && (
                  <p className="px-3 py-4 text-sm text-amber-600 dark:text-amber-400">No songs tagged for the Future Line-Up yet.</p>
                )}
                {showFutureOnly
                  ? allFutureDisplayTracks.map((t, i) => <React.Fragment key={t.id + i}><TrackRow t={t} i={i} isDisplayOnly={true} /></React.Fragment>)
                  : queue.map((t, i) => <React.Fragment key={t.id + i}><TrackRow t={t} i={i} /></React.Fragment>)
                }
              </div>
              </div>
            </div>
          )}
        </div>

        {/* ── MEDIUM: playlist on top, controls below ─────────────────── */}
        {mode === "medium" && (
          <>
            <div className="min-h-0 overflow-y-auto p-1.5" style={{ maxHeight: 340, WebkitOverflowScrolling: "touch", scrollbarWidth: "thin" }}>
              {queue.map((t, i) => <React.Fragment key={t.id + i}><TrackRow t={t} i={i}/></React.Fragment>)}
            </div>
            <div className="shrink-0 px-3 py-2.5 space-y-1.5 border-t border-gray-200 dark:border-gray-700">
              <div className="flex items-center gap-3"><Thumb />{nowTitle()}</div>
              <div className="flex items-center justify-center gap-3">
                <ShuffleBtn /><PrevBtn /><PlayPauseBtn size={48} /><NextBtn /><LoopBtn />
              </div>
            </div>
          </>
        )}

        {/* ── MINI: song with play button, other controls below ────────── */}
        {mode === "mini" && (
          <div className="px-3 pb-2 shrink-0">
            <div className="flex items-center gap-3"><Thumb />{nowTitle()}<PlayPauseBtn size={48} /></div>
            <div className="flex items-center justify-around pt-1">
              <ShuffleBtn /><PrevBtn /><NextBtn /><LoopBtn />
            </div>
          </div>
        )}
      </div>
    </>
  );

  // If there's nothing to play yet (queue initialising), render nothing gracefully.
  // Do NOT return null before hooks — that violates React's rules.
  if (!current || queue.length === 0) return null;

  return createPortal(playerUI, document.body);
}
