import React, { useState, useEffect, useRef, useCallback } from "react";
import {
    ChevronLeft, ChevronRight, Music, Headphones,
    Minus, Plus, Pencil, Check, X, Undo2, Redo2, Loader2, ImagePlus,
    ZoomIn, ZoomOut, Maximize2, Minimize2,
} from "lucide-react";
import { createPortal } from "react-dom";
import { Song, Schedule } from "./types";
import { LineupTrack } from "./LineupPlayer";

// ── Chord transposer ──────────────────────────────────────────────────────────
const CHROMATIC = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const ENHARMONIC: Record<string, string> = {
    'Db': 'C#', 'Eb': 'D#', 'Fb': 'E', 'Gb': 'F#', 'Ab': 'G#', 'Bb': 'A#', 'Cb': 'B',
};
function transposeChords(text: string, steps: number): string {
    if (!steps || !text) return text;
    const n = ((steps % 12) + 12) % 12;
    return text.replace(
        /(?<![A-Za-z])([A-G][#b]?)(m(?:aj\d*)?|maj\d*|min\d*|dim\d*|aug\d*|sus[24]?\d*|add\d+|\d+)?(?![a-z])/g,
        (_: string, root: string, quality: string | undefined) => {
            const normalized = ENHARMONIC[root] ?? root;
            const idx = CHROMATIC.indexOf(normalized);
            if (idx === -1) return _;
            return CHROMATIC[(idx + n) % 12] + (quality ?? '');
        }
    );
}


// ── Helpers ───────────────────────────────────────────────────────────────────
/** Returns ALL upcoming events that have at least one song in their lineup, sorted by date. */
function getUpcomingEventsWithLineup(schedules: Schedule[]): Schedule[] {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return schedules
        .filter(s => {
            const d = new Date(s.date + "T00:00:00");
            return d >= today && (s.songLineup?.joyful || s.songLineup?.solemn);
        })
        .sort((a, b) => a.date.localeCompare(b.date));
}

// ── useEditColumn — per-column edit state with undo/redo stack ────────────────
function useEditColumn(initialValue: string) {
    const [isEditing, setIsEditing] = useState(false);
    const [draft, setDraft] = useState(initialValue);
    const [history, setHistory] = useState<string[]>([initialValue]);
    const [historyIdx, setHistoryIdx] = useState(0);
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Reset when initialValue changes (song switch)
    useEffect(() => {
        setDraft(initialValue);
        setHistory([initialValue]);
        setHistoryIdx(0);
        setIsEditing(false);
    }, [initialValue]);

    const pushHistory = useCallback((val: string) => {
        setHistory(prev => {
            const base = prev.slice(0, historyIdx + 1);
            return [...base, val];
        });
        setHistoryIdx(prev => prev + 1);
    }, [historyIdx]);

    const onChange = useCallback((val: string) => {
        setDraft(val);
        // Debounce history push — create a new checkpoint every 500ms of inactivity
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => pushHistory(val), 500);
    }, [pushHistory]);

    const undo = useCallback(() => {
        if (debounceRef.current) { clearTimeout(debounceRef.current); debounceRef.current = null; }
        setHistoryIdx(prev => {
            const next = Math.max(0, prev - 1);
            setDraft(history[next] ?? "");
            return next;
        });
    }, [history]);

    const redo = useCallback(() => {
        setHistoryIdx(prev => {
            const next = Math.min(history.length - 1, prev + 1);
            setDraft(history[next] ?? "");
            return next;
        });
    }, [history]);

    const canUndo = historyIdx > 0;
    const canRedo = historyIdx < history.length - 1;
    const isDirty = draft !== initialValue;

    const startEdit = () => {
        setDraft(initialValue);
        setHistory([initialValue]);
        setHistoryIdx(0);
        setIsEditing(true);
    };

    const cancelEdit = () => {
        setDraft(initialValue);
        setIsEditing(false);
    };

    return { isEditing, draft, onChange, undo, redo, canUndo, canRedo, isDirty, startEdit, cancelEdit, setIsEditing };
}

interface ConfirmDialogProps {
    open: boolean;
    title: string;
    message: string;
    songTitle?: string;
    detail?: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

// Bottom sheet on phones, centred on desktop — same style as the delete note popup
function ConfirmDialog({ open, title, message, songTitle, detail, confirmLabel, danger, onConfirm, onCancel }: ConfirmDialogProps) {
    if (!open) return null;
    return createPortal(
        <div className="fixed inset-0 z-[9000] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4">
            <div role="alertdialog" aria-label={title}
                className="w-full sm:max-w-sm max-h-[94dvh] overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl">
                <h2 className="text-[19px] font-extrabold text-gray-900 dark:text-white mb-1.5">{title}</h2>
                <p className="text-[13.5px] leading-relaxed text-gray-500 dark:text-gray-400 mb-4">{message}</p>
                {songTitle && (
                    <div className="flex items-center gap-2.5 p-3 mb-4 rounded-2xl border border-gray-200 dark:border-gray-700">
                        <Music size={18} className="shrink-0 text-gray-500 dark:text-gray-400" />
                        <div className="min-w-0">
                            <p className="text-sm font-bold text-gray-900 dark:text-white line-clamp-2 break-words">{songTitle}</p>
                            {detail && <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{detail}</p>}
                        </div>
                    </div>
                )}
                <div className="flex gap-2">
                    <button type="button" onClick={onCancel}
                        className="flex-1 min-h-[46px] rounded-2xl text-sm font-bold bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200">
                        Keep editing
                    </button>
                    <button type="button" onClick={onConfirm}
                        className={`flex-1 min-h-[46px] rounded-2xl text-sm font-bold text-white ${danger ? "bg-red-500 hover:bg-red-600" : "bg-indigo-600 hover:bg-indigo-700"}`}>
                        {confirmLabel}
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );
}

// ── Props ─────────────────────────────────────────────────────────────────────
interface RehearsalViewProps {
    allSchedules: Schedule[];
    allSongs: Song[];
    lineupTracks: LineupTrack[];
    onOpenLineup: () => void;
    isLineupOpen?: boolean;
    isLibraryOpen?: boolean;
    currentUser?: { displayName?: string | null; photoURL?: string | null } | null;
    canEditSong?: boolean;
    onSongUpdated?: (updatedSong: Song) => void;
    showToast?: (type: string, message: string) => void;
    onFullscreenChange?: (isFullscreen: boolean) => void;
}

// ── Main Component ────────────────────────────────────────────────────────────
// A line made only of chord names (and bar marks) is highlighted on the phone screen
const CHORD_TOKEN = /^[A-G](#|b)?(maj|min|m|dim|aug|sus|add)?\d*((sus|add|maj)\d+)?(\/[A-G](#|b)?)?$/;
const isChordLine = (line: string) => {
    const tokens = line.trim().split(/[\s|()\-–]+/).filter(t => t && !/^x?\d+x?$/i.test(t));
    return tokens.length > 0 && tokens.every(t => CHORD_TOKEN.test(t));
};

export default function RehearsalView({
    allSchedules, allSongs, lineupTracks, onOpenLineup, isLineupOpen = false, isLibraryOpen = false,
    currentUser, canEditSong = false, onSongUpdated, showToast, onFullscreenChange,
}: RehearsalViewProps) {

    const [selectedEventIdx, setSelectedEventIdx] = useState(0);
    const [activeSong, setActiveSong] = useState<"joyful" | "solemn">("joyful");
    const [transpose, setTranspose] = useState<{ joyful: number; solemn: number }>({ joyful: 0, solemn: 0 });
    const [chordsOnTop, setChordsOnTop] = useState<boolean>(() => {
        try { return localStorage.getItem("wf_rehearsal_row_order") === "chords_top"; } catch { return false; }
    });
    // Mobile tab: which panel is shown (Lyrics or Chords)
    const [mobileTab, setMobileTab] = useState<"lyrics" | "chords">("lyrics");
    // Mobile fullscreen overlay — notify parent when it changes so top header can be hidden
    const [mobileFullscreen, setMobileFullscreen] = useState<boolean>(false);
    // Phone "more" panel: service, text size, edit and lineup
    const [mobileMenu, setMobileMenu] = useState(false);
    useEffect(() => { onFullscreenChange?.(mobileFullscreen); }, [mobileFullscreen, onFullscreenChange]);

    // ── Font-size zoom (11 → 24 px, step 1, persisted) ───────────────────────
    const FONT_SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 22, 24];
    const [fontSizeIdx, setFontSizeIdx] = useState<number>(() => {
        try {
            const raw = localStorage.getItem("wf_rehearsal_font_idx");
            const saved = raw === null ? NaN : Number(raw); // nothing saved yet → 14px
            if (!isNaN(saved) && saved >= 0 && saved < FONT_SIZES.length) return saved;
        } catch { /* noop */ }
        return 3; // default → 14px
    });
    const fontSize = FONT_SIZES[fontSizeIdx];

    const zoomIn  = () => setFontSizeIdx(prev => { const next = Math.min(FONT_SIZES.length - 1, prev + 1); try { localStorage.setItem("wf_rehearsal_font_idx", String(next)); } catch { /* noop */ } return next; });
    const zoomOut = () => setFontSizeIdx(prev => { const next = Math.max(0, prev - 1); try { localStorage.setItem("wf_rehearsal_font_idx", String(next)); } catch { /* noop */ } return next; });

    const zoomControls = (
        <div className="flex items-center gap-1">
            <button onClick={zoomOut} disabled={fontSizeIdx === 0} title="Decrease text size"
                className="w-9 h-9 md:w-7 md:h-7 flex items-center justify-center rounded-xl md:rounded-lg disabled:opacity-20 disabled:cursor-not-allowed transition-all active:scale-95"
                style={{ color: "rgba(255,255,255,0.4)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(99,102,241,0.9)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(255,255,255,0.4)")}>
                <ZoomOut size={18} className="md:hidden" />
                <ZoomOut size={14} className="hidden md:block" />
            </button>
            <span className="min-w-[36px] md:min-w-[28px] text-center text-xs md:text-[10px] font-bold tabular-nums select-none"
                style={{ color: "rgba(255,255,255,0.35)" }}>{fontSize}px</span>
            <button onClick={zoomIn} disabled={fontSizeIdx === FONT_SIZES.length - 1} title="Increase text size"
                className="w-9 h-9 md:w-7 md:h-7 flex items-center justify-center rounded-xl md:rounded-lg disabled:opacity-20 disabled:cursor-not-allowed transition-all active:scale-95"
                style={{ color: "rgba(255,255,255,0.4)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(99,102,241,0.9)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(255,255,255,0.4)")}>
                <ZoomIn size={18} className="md:hidden" />
                <ZoomIn size={14} className="hidden md:block" />
            </button>
        </div>
    );

    // Swipe gesture tracking
    const touchStartX = useRef<number>(0);
    const touchStartY = useRef<number>(0);

    // OCR screenshot upload
    const ocrFileRef = useRef<HTMLInputElement>(null);
    const ocrColRef = useRef<"lyrics" | "chords">("chords"); // tracks which column triggered the upload
    const [isOcrLoading, setIsOcrLoading] = useState(false);

    const handleOcrUpload = async (file: File) => {
        if (!file) return;

        // Pre-flight size check — 8 MB keeps base64 well under Netlify's body limit
        const MAX_MB = 8;
        if (file.size > MAX_MB * 1024 * 1024) {
            showToast?.("error", `Image is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Please use a screenshot under ${MAX_MB} MB.`);
            if (ocrFileRef.current) ocrFileRef.current.value = "";
            return;
        }

        setIsOcrLoading(true);
        try {
            const reader = new FileReader();
            const base64 = await new Promise<string>((resolve, reject) => {
                reader.onload = () => {
                    const result = reader.result as string;
                    resolve(result.split(",")[1] ?? "");
                };
                reader.onerror = reject;
                reader.readAsDataURL(file);
            });
            const res = await fetch("/api/ocr", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ base64Data: base64, mimeType: file.type, type: ocrColRef.current }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "OCR failed");
            const extractedText = (data.text ?? "").replace(/\*\*/g, "");
            if (extractedText.trim()) {
                // Route to the correct column
                if (ocrColRef.current === "lyrics") lyricsEdit.onChange(extractedText);
                else chordsEdit.onChange(extractedText);
                showToast?.("success", `${ocrColRef.current === "lyrics" ? "Lyrics" : "Chords"} extracted from image!`);
            } else {
                showToast?.("warning", "No text could be read from that image. Try a clearer, well-lit screenshot.");
            }
        } catch (err: any) {
            showToast?.("error", err?.message || "Could not extract text from image. Try a clearer photo.");
        } finally {
            setIsOcrLoading(false);
            if (ocrFileRef.current) ocrFileRef.current.value = "";
        }
    };

    const upcomingEvents = getUpcomingEventsWithLineup(allSchedules);
    // Clamp selectedEventIdx so it's never out-of-range after a data refresh
    const clampedEventIdx = Math.min(selectedEventIdx, Math.max(0, upcomingEvents.length - 1));
    const event = upcomingEvents[clampedEventIdx] ?? null;

    const songs: ("joyful" | "solemn")[] = [];
    if (event?.songLineup?.joyful) songs.push("joyful");
    if (event?.songLineup?.solemn) songs.push("solemn");

    // ── Fix: if activeSong ("joyful") isn't available for this event (e.g. Midweek
    // only has "solemn"), fall back to the first song the event actually has.
    // This prevents showing "No lyrics/chords" on first load without any tab navigation.
    const safeActiveSong: "joyful" | "solemn" = songs.includes(activeSong)
        ? activeSong
        : (songs[0] ?? "joyful");

    const joyfulSong = event?.songLineup?.joyful ? allSongs.find(s => s.id === event.songLineup!.joyful) : null;
    const solemnSong = event?.songLineup?.solemn ? allSongs.find(s => s.id === event.songLineup!.solemn) : null;
    const currentSong = safeActiveSong === "joyful" ? joyfulSong : solemnSong;

    const canPrev = songs.indexOf(safeActiveSong) > 0;
    const canNext = songs.indexOf(safeActiveSong) < songs.length - 1;

    const goNext = useCallback(() => {
        const idx = songs.indexOf(safeActiveSong);
        if (idx < songs.length - 1) setActiveSong(songs[idx + 1]);
    }, [safeActiveSong, songs]);

    const goPrev = useCallback(() => {
        const idx = songs.indexOf(safeActiveSong);
        if (idx > 0) setActiveSong(songs[idx - 1]);
    }, [safeActiveSong, songs]);

    const onTouchStart = (e: React.TouchEvent) => {
        touchStartX.current = e.touches[0].clientX;
        touchStartY.current = e.touches[0].clientY;
    };
    const onTouchEnd = (e: React.TouchEvent) => {
        const dx = e.changedTouches[0].clientX - touchStartX.current;
        const dy = Math.abs(e.changedTouches[0].clientY - touchStartY.current);
        if (Math.abs(dx) > 60 && dy < 40) {
            if (dx < 0) goNext(); else goPrev();
        }
    };

    const toggleRowOrder = () => {
        setChordsOnTop(v => {
            const next = !v;
            try { localStorage.setItem("wf_rehearsal_row_order", next ? "chords_top" : "lyrics_top"); } catch { /* noop */ }
            return next;
        });
    };

    const adjustTranspose = (delta: number) => {
        setTranspose(prev => ({ ...prev, [safeActiveSong]: prev[safeActiveSong] + delta }));
    };
    const resetTranspose = () => {
        setTranspose(prev => ({ ...prev, [safeActiveSong]: 0 }));
    };

    const transposedChords = currentSong?.chords
        ? transposeChords(currentSong.chords, transpose[safeActiveSong])
        : "";
    const currentTranspose = transpose[safeActiveSong];

    // ── Per-column edit state ─────────────────────────────────────────────────
    const lyricsEdit = useEditColumn(currentSong?.lyrics ?? "");
    const chordsEdit = useEditColumn(currentSong?.chords ?? "");

    // Saving state
    const [isSavingLyrics, setIsSavingLyrics] = useState(false);
    const [isSavingChords, setIsSavingChords] = useState(false);

    // Dialogs
    const [confirmSave, setConfirmSave] = useState<"lyrics" | "chords" | null>(null);
    const [confirmDiscard, setConfirmDiscard] = useState<"lyrics" | "chords" | null>(null);

    // Request to exit edit — show discard dialog if dirty, else exit immediately
    const requestExitEdit = (col: "lyrics" | "chords") => {
        const edit = col === "lyrics" ? lyricsEdit : chordsEdit;
        if (edit.isDirty) {
            setConfirmDiscard(col);
        } else {
            edit.cancelEdit();
        }
    };

    // Attempt save — show confirm dialog first
    const requestSave = (col: "lyrics" | "chords") => {
        setConfirmSave(col);
    };

    // Actually perform the save after confirmation
    const performSave = async (col: "lyrics" | "chords") => {
        if (!currentSong) return;
        const edit = col === "lyrics" ? lyricsEdit : chordsEdit;
        const setIsSaving = col === "lyrics" ? setIsSavingLyrics : setIsSavingChords;
        const label = col === "lyrics" ? "Lyrics" : "Chords";

        setConfirmSave(null);
        setIsSaving(true);
        try {
            // Use PATCH — partial update, only the edited field.
            // No need to send tags/title/artist — the server only touches what's provided.
            const payload: Record<string, string> = {
                [col]: edit.draft,
                actorName: currentUser?.displayName ?? "Rehearsal Edit",
                actorPhoto: currentUser?.photoURL ?? "",
            };

            const res = await fetch(`/api/songs/${currentSong.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error ?? "Failed to save");
            }

            // Reflect changes locally immediately
            const updatedSong: Song = {
                ...currentSong,
                lyrics: col === "lyrics" ? edit.draft : (currentSong.lyrics ?? ""),
                chords: col === "chords" ? edit.draft : (currentSong.chords ?? ""),
                updated_at: new Date().toISOString(),
                updated_by_name: currentUser?.displayName ?? undefined,
                updated_by_photo: currentUser?.photoURL ?? undefined,
            };
            onSongUpdated?.(updatedSong);
            edit.setIsEditing(false);
            showToast?.("success", `${label} saved for "${currentSong.title}"`);
        } catch (err: any) {
            showToast?.("error", `Save failed: ${err.message}`);
        } finally {
            setIsSaving(false);
        }
    };


    // ── Transpose controls ────────────────────────────────────────────────────
    const transposeControls = (
        <div className="flex items-center gap-1">
            <button onClick={() => adjustTranspose(-1)}
                className="w-10 h-10 md:w-7 md:h-7 flex items-center justify-center rounded-xl md:rounded-lg transition-all active:scale-95"
                style={{ color: "rgba(168,85,247,0.8)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(192,132,252,1)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(168,85,247,0.8)")}
                title="Transpose down">
                <Minus size={18} className="md:hidden" />
                <Minus size={14} className="hidden md:block" />
            </button>
            <button
                onClick={resetTranspose}
                className="min-w-[36px] text-center text-xs font-bold rounded-lg px-1.5 py-1 transition-all"
                style={currentTranspose === 0 ? {
                    color: "rgba(255,255,255,0.3)"
                } : {
                    color: "rgba(192,132,252,0.95)",
                    background: "rgba(168,85,247,0.18)",
                }}
                title="Reset transpose"
            >
                {currentTranspose > 0 ? `+${currentTranspose}` : currentTranspose === 0 ? "0" : currentTranspose}
            </button>
            <button onClick={() => adjustTranspose(1)}
                className="p-1.5 rounded-lg transition-all"
                style={{ color: "rgba(168,85,247,0.8)" }}
                onMouseEnter={e => (e.currentTarget.style.color = "rgba(192,132,252,1)")}
                onMouseLeave={e => (e.currentTarget.style.color = "rgba(168,85,247,0.8)")}
                title="Transpose up">
                <Plus size={14} />
            </button>
        </div>
    );

    // ── Empty states ──────────────────────────────────────────────────────────
    if (upcomingEvents.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center text-center h-full py-24 px-6">
                <div className="w-16 h-16 rounded-[22px] bg-indigo-100 dark:bg-indigo-500/15 flex items-center justify-center mb-4">
                    <Music size={28} className="text-indigo-500 dark:text-indigo-400" />
                </div>
                <h2 className="text-[19px] font-extrabold text-gray-900 dark:text-white mb-1.5">No upcoming lineup</h2>
                <p className="max-w-xs text-[13.5px] leading-relaxed text-gray-500 dark:text-gray-400">
                    Add a song lineup to an upcoming event in Scheduling to use Rehearsal.
                </p>
            </div>
        );
    }

    if (songs.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center h-full py-24 gap-3 text-gray-400">
                <Music size={32} className="opacity-30" />
                <p className="text-sm">No songs assigned to the selected event's lineup yet.</p>
            </div>
        );
    }

    const phoneEdit = mobileTab === "lyrics" ? lyricsEdit : chordsEdit;
    const nameOf = (ev: any) => ev.eventName || (ev.serviceType === "sunday" ? "Sunday Service" : "Midweek Service");
    const shortDate = (date: string) => new Date(date + "T00:00:00").toLocaleDateString("en", { month: "short", day: "numeric" });
    const PHONE_BTN = "shrink-0 w-10 h-10 flex items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 disabled:opacity-30";
    const lineupBusy = isLineupOpen || isLibraryOpen;

    const songHeader = (
        <div className="shrink-0 flex items-center gap-2 px-3 py-2.5 border-b border-gray-200 dark:border-gray-800">
            <button type="button" onClick={goPrev} disabled={!canPrev} aria-label="Previous song" className={PHONE_BTN}>
                <ChevronLeft size={20} />
            </button>
            <div className="flex-1 min-w-0 text-center">
                <p className="text-base font-extrabold text-gray-900 dark:text-white truncate">
                    {currentSong?.title ?? (safeActiveSong === "joyful" ? "Joyful" : "Solemn")}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                    {safeActiveSong === "joyful" ? "Joyful" : "Solemn"}
                    {songs.length > 1 && ` ${songs.indexOf(safeActiveSong) + 1}/${songs.length}`}
                    {` · ${nameOf(event)}, ${shortDate(event.date)}`}
                </p>
            </div>
            <button type="button" onClick={goNext} disabled={!canNext} aria-label="Next song" className={PHONE_BTN}>
                <ChevronRight size={20} />
            </button>
            <button type="button" onClick={() => setMobileMenu(v => !v)} aria-label="More" aria-expanded={mobileMenu}
                className={`${PHONE_BTN} text-base font-extrabold`}>
                ⋯
            </button>
        </div>
    );

    const serviceChips = (
        <>
            {upcomingEvents.length > 1 && (
                    <div className="flex gap-1.5 overflow-x-auto no-scrollbar" role="group" aria-label="Service">
                        {upcomingEvents.map((ev, idx) => (
                            <button key={ev.id ?? idx} type="button" aria-pressed={idx === clampedEventIdx}
                                onClick={() => { setSelectedEventIdx(idx); setActiveSong(ev.songLineup?.joyful ? "joyful" : "solemn"); setMobileMenu(false); }}
                                className={`shrink-0 min-h-[34px] px-3 rounded-full border text-xs font-bold ${idx === clampedEventIdx
                                    ? "bg-indigo-600 border-indigo-600 text-white"
                                    : "border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200"}`}>
                                {nameOf(ev)} · {shortDate(ev.date)}
                            </button>
                        ))}
                    </div>
                )}
        </>
    );
    const songInfo = (
        <>
            {currentSong && (currentSong.artist || currentSong.updated_by_name) && (
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                        {[currentSong.artist, currentSong.updated_by_name && `edited by ${currentSong.updated_by_name}`].filter(Boolean).join(" · ")}
                    </p>
                )}
        </>
    );
    const lineupButton = (
        <>
            {lineupTracks.length > 0 && (
                    <button type="button" disabled={lineupBusy} onClick={() => { onOpenLineup(); setMobileMenu(false); }}
                        className="w-full min-h-[42px] flex items-center justify-center gap-2 rounded-xl text-[13px] font-bold bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-100 disabled:opacity-50">
                        <Headphones size={15} /> {isLineupOpen ? "Now playing" : isLibraryOpen ? "Close Library Player first" : "Play lineup"}
                    </button>
                )}
        </>
    );

    // ── Lyrics or chords: the text, or the box for editing it ─────────────────
    const columnBody = (col: "lyrics" | "chords", readOnly = false) => {
        const edit = col === "lyrics" ? lyricsEdit : chordsEdit;
        const text = col === "lyrics" ? (currentSong?.lyrics ?? "") : transposedChords;
        if (edit.isEditing && !readOnly) {
            return (
                <textarea
                    autoFocus
                    aria-label={`Edit ${col}`}
                    className="flex-1 w-full min-h-0 font-mono leading-[1.75] resize-none px-4 py-3 outline-none bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100"
                    style={{ fontSize }}
                    value={edit.draft}
                    onChange={e => edit.onChange(e.target.value)}
                    spellCheck={false}
                    placeholder={`Enter ${col} here…`}
                />
            );
        }
        if (!text.trim()) {
            return (
                <div className="flex flex-col items-center justify-center py-16 gap-2 text-gray-400">
                    <Music size={28} className="opacity-40" />
                    <p className="text-sm">{col === "lyrics" ? "No lyrics available." : "No chords available."}</p>
                </div>
            );
        }
        return (
            <pre className="font-mono leading-[1.75] px-4 py-3 whitespace-pre-wrap break-words w-full text-gray-900 dark:text-gray-100" style={{ fontSize }}>
                {col === "chords"
                    ? text.split("\n").map((line, i) => (
                        <React.Fragment key={i}>
                            {i > 0 && "\n"}
                            {isChordLine(line) ? <span className="font-extrabold text-indigo-600 dark:text-indigo-300">{line}</span> : line}
                        </React.Fragment>
                    ))
                    : text}
            </pre>
        );
    };

    const editTools = (col: "lyrics" | "chords") => {
        const edit = col === "lyrics" ? lyricsEdit : chordsEdit;
        const saving = col === "lyrics" ? isSavingLyrics : isSavingChords;
        return (
            <>
                <button type="button" onClick={edit.undo} disabled={!edit.canUndo} aria-label="Undo" title="Undo" className={PHONE_BTN}><Undo2 size={17} /></button>
                <button type="button" onClick={edit.redo} disabled={!edit.canRedo} aria-label="Redo" title="Redo" className={PHONE_BTN}><Redo2 size={17} /></button>
                <button type="button" onClick={() => { ocrColRef.current = col; ocrFileRef.current?.click(); }} disabled={isOcrLoading}
                    aria-label="Upload a screenshot" title="Upload a screenshot — AI will extract the text" className={PHONE_BTN}>
                    {isOcrLoading ? <Loader2 size={17} className="animate-spin" /> : <ImagePlus size={17} />}
                </button>
                <button type="button" onClick={() => requestExitEdit(col)}
                    className="ml-auto h-10 px-3 rounded-xl text-[13px] font-bold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200">
                    Cancel
                </button>
                <button type="button" onClick={() => requestSave(col)} disabled={!edit.isDirty || saving}
                    className="h-10 px-4 flex items-center gap-1.5 rounded-xl text-[13px] font-bold bg-indigo-600 text-white disabled:opacity-40">
                    {saving && <Loader2 size={14} className="animate-spin" />} Save
                </button>
            </>
        );
    };

    const keyStepper = (
        <div className="shrink-0 flex items-center rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-100">
            <button type="button" onClick={() => adjustTranspose(-1)} aria-label="Transpose down" className="w-8 h-11 flex items-center justify-center"><Minus size={16} /></button>
            <button type="button" onClick={resetTranspose} aria-label="Reset transpose" title="Reset transpose"
                className={`min-w-[32px] h-11 text-xs font-extrabold ${currentTranspose !== 0 ? "text-indigo-600 dark:text-indigo-300" : ""}`}>
                {currentTranspose > 0 ? `+${currentTranspose}` : currentTranspose === 0 ? "Key" : currentTranspose}
            </button>
            <button type="button" onClick={() => adjustTranspose(1)} aria-label="Transpose up" className="w-8 h-11 flex items-center justify-center"><Plus size={16} /></button>
        </div>
    );
    const textSize = (
        <div className="flex items-center gap-1.5">
            <button type="button" onClick={zoomOut} disabled={fontSizeIdx === 0} aria-label="Decrease text size" className={PHONE_BTN}><ZoomOut size={17} /></button>
            <span className="w-11 text-center text-xs font-bold tabular-nums text-gray-500 dark:text-gray-400">{fontSize}px</span>
            <button type="button" onClick={zoomIn} disabled={fontSizeIdx === FONT_SIZES.length - 1} aria-label="Increase text size" className={PHONE_BTN}><ZoomIn size={17} /></button>
        </div>
    );

    const tabSwitch = (
        <div className="flex-1 min-w-0 grid grid-cols-2 gap-1 p-1 rounded-2xl bg-gray-100 dark:bg-gray-800">
            {(["lyrics", "chords"] as const).map(t => (
                <button key={t} type="button" onClick={() => setMobileTab(t)} aria-pressed={mobileTab === t}
                    className={`min-h-[36px] rounded-xl text-[13px] font-bold ${mobileTab === t ? "bg-indigo-600 text-white" : "text-gray-600 dark:text-gray-300"}`}>
                    {t === "lyrics" ? "Lyrics" : "Chords"}
                </button>
            ))}
        </div>
    );

    // ── Desktop: the phone design, with lyrics and chords side by side ────────
    const desktopLayout = (
        <div
            className="hidden md:flex flex-col h-full overflow-hidden bg-white dark:bg-gray-900"
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
        >
            <div className="relative shrink-0">
                {songHeader}
                {mobileMenu && (
                    <div className="absolute right-3 top-full z-20 w-80 max-h-[60vh] overflow-y-auto no-scrollbar p-3 space-y-2.5 rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl">
                        {serviceChips}
                        {songInfo}
                        {lineupButton}
                    </div>
                )}
            </div>

            <div className="flex-1 min-h-0 grid grid-cols-2 gap-3 p-3">
                {(["lyrics", "chords"] as const).map(col => {
                    const edit = col === "lyrics" ? lyricsEdit : chordsEdit;
                    const label = col === "lyrics" ? "Lyrics" : "Chords";
                    return (
                        <section key={col} aria-label={label} className="min-h-0 min-w-0 flex flex-col overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-800">
                            <div className="shrink-0 flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-gray-200 dark:border-gray-800">
                                <h3 className="mr-auto text-[13px] font-extrabold text-gray-900 dark:text-white">{label}</h3>
                                {edit.isEditing ? editTools(col) : canEditSong && currentSong && (
                                    <button type="button" onClick={edit.startEdit} aria-label={`Edit ${col}`} title={`Edit ${col}`} className={PHONE_BTN}>
                                        <Pencil size={16} />
                                    </button>
                                )}
                            </div>
                            <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar">{columnBody(col)}</div>
                        </section>
                    );
                })}
            </div>

            <div className="shrink-0 flex items-center justify-center gap-3 px-3 py-2.5 border-t border-gray-200 dark:border-gray-800">
                {textSize}
                {keyStepper}
            </div>
        </div>
    );

    // ── Mobile: words first, with everything else under ⋯ ─────────────────────
    const mobileLayout = (
        <div
            className="flex md:hidden flex-col h-full overflow-hidden bg-white dark:bg-gray-900"
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
        >
            {songHeader}

            {mobileMenu && (
                <div className="shrink-0 max-h-[60%] overflow-y-auto no-scrollbar px-3 py-3 space-y-2.5 border-b border-gray-200 dark:border-gray-800">
                    {serviceChips}
                    <div className="flex items-center justify-between">
                        <span className="text-[13px] font-bold text-gray-900 dark:text-white">Text size</span>
                        {textSize}
                    </div>
                    {songInfo}
                    {canEditSong && currentSong && !phoneEdit.isEditing && (
                        <button type="button" onClick={() => { phoneEdit.startEdit(); setMobileMenu(false); }}
                            className="w-full min-h-[42px] flex items-center justify-center gap-2 rounded-xl text-[13px] font-bold bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-100">
                            <Pencil size={15} /> Edit {mobileTab}
                        </button>
                    )}
                    {lineupButton}
                </div>
            )}

            <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar">
                {columnBody(mobileTab)}
            </div>

            {/* Editing tools */}
            {phoneEdit.isEditing && (
                <div className="shrink-0 flex items-center gap-1.5 px-3 py-2 border-t border-gray-200 dark:border-gray-800">
                    {editTools(mobileTab)}
                </div>
            )}

            {/* Bottom bar: lyrics or chords, key, full screen */}
            <div className="shrink-0 flex items-center gap-1.5 px-3 py-2.5 border-t border-gray-200 dark:border-gray-800">
                {tabSwitch}
                {!phoneEdit.isEditing && mobileTab === "chords" && keyStepper}
                {!phoneEdit.isEditing && (
                    <button type="button" onClick={() => setMobileFullscreen(true)} aria-label="Full screen" title="Full screen" className={PHONE_BTN}>
                        <Maximize2 size={17} />
                    </button>
                )}
            </div>
        </div>
    );

    // ── Mobile fullscreen overlay ───────────────────────────────────────────
    // Covers the full viewport (z-50) when mobileFullscreen is true.
    const SIDE_ARROW = "absolute top-1/2 -translate-y-1/2 z-10 w-10 h-11 flex items-center justify-center rounded-full border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 opacity-60";
    const fullscreenOverlay = mobileFullscreen ? (
        <div className="md:hidden fixed inset-0 z-50 flex flex-col bg-white dark:bg-gray-900"
            style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>

            {/* Text size, song, exit */}
            <div className="shrink-0 flex items-center gap-2 px-3 py-2.5 border-b border-gray-200 dark:border-gray-800">
                <div className="flex items-center gap-1">
                    <button type="button" onClick={zoomOut} disabled={fontSizeIdx === 0} aria-label="Decrease text size" className={PHONE_BTN}><ZoomOut size={17} /></button>
                    <button type="button" onClick={zoomIn} disabled={fontSizeIdx === FONT_SIZES.length - 1} aria-label="Increase text size" className={PHONE_BTN}><ZoomIn size={17} /></button>
                </div>
                <div className="flex-1 min-w-0 text-center">
                    <p className="text-[15px] font-extrabold text-gray-900 dark:text-white truncate">
                        {currentSong?.title ?? (safeActiveSong === "joyful" ? "Joyful" : "Solemn")}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                        {safeActiveSong === "joyful" ? "Joyful" : "Solemn"}
                        {songs.length > 1 && ` ${songs.indexOf(safeActiveSong) + 1}/${songs.length}`}
                    </p>
                </div>
                {/* spacer keeps the title centred against the two size buttons */}
                <div className="w-[84px] shrink-0 flex justify-end">
                    <button type="button" onClick={() => setMobileFullscreen(false)} aria-label="Exit full screen" title="Exit full screen" className={PHONE_BTN}>
                        <Minimize2 size={18} />
                    </button>
                </div>
            </div>

            {/* The words, with song arrows on the sides */}
            <div className="flex-1 relative overflow-hidden min-h-0">
                {canPrev && (
                    <button type="button" onClick={goPrev} aria-label="Previous song" className={`${SIDE_ARROW} left-2`}>
                        <ChevronLeft size={22} />
                    </button>
                )}
                {canNext && (
                    <button type="button" onClick={goNext} aria-label="Next song" className={`${SIDE_ARROW} right-2`}>
                        <ChevronRight size={22} />
                    </button>
                )}
                {/* padded so the words don't run under the arrows */}
                <div key={`${safeActiveSong}-${mobileTab}`} className="h-full flex flex-col overflow-y-auto no-scrollbar px-9">
                    {columnBody(mobileTab, true)}
                </div>
            </div>

            {/* Lyrics or chords, and key */}
            <div className="shrink-0 flex items-center gap-1.5 px-3 py-2.5 border-t border-gray-200 dark:border-gray-800">
                {tabSwitch}
                {mobileTab === "chords" && keyStepper}
            </div>
        </div>
    ) : null;

    return (
        <div className="flex flex-col h-full overflow-hidden -m-4 sm:-m-6">
            {/* Content area */}
            <div className="flex-1 overflow-hidden min-h-0">
                {desktopLayout}
                {mobileLayout}
            </div>

            {/* Mobile fullscreen overlay — rendered above everything else */}
            {fullscreenOverlay}

            {/* ── Dialogs ─── */}

            {/* Save confirmation */}
            <ConfirmDialog
                open={confirmSave !== null}
                title={`Save ${confirmSave}?`}
                message={`This updates the ${confirmSave} of this song across the whole app.`}
                songTitle={currentSong?.title}
                detail={`${confirmSave === "lyrics" ? "Lyrics" : "Chords"} · ${safeActiveSong === "joyful" ? "Joyful" : "Solemn"}`}
                confirmLabel={`Save ${confirmSave}`}
                onConfirm={() => confirmSave && performSave(confirmSave)}
                onCancel={() => setConfirmSave(null)}
            />

            {/* Discard confirmation */}
            <ConfirmDialog
                open={confirmDiscard !== null}
                title="Discard changes?"
                message="Your unsaved changes will be lost."
                songTitle={currentSong?.title}
                detail={`${confirmDiscard === "lyrics" ? "Lyrics" : "Chords"} · ${safeActiveSong === "joyful" ? "Joyful" : "Solemn"}`}
                confirmLabel="Discard"
                danger
                onConfirm={() => {
                    if (confirmDiscard === "lyrics") lyricsEdit.cancelEdit();
                    else chordsEdit.cancelEdit();
                    setConfirmDiscard(null);
                }}
                onCancel={() => setConfirmDiscard(null)}
            />
            {/* Hidden input for OCR chord screenshot upload */}
            <input
                ref={ocrFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) handleOcrUpload(f); }}
            />
        </div>

    );
}
