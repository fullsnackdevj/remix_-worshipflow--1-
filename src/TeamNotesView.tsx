import React, { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  Plus, X, Pin, PinOff, Trash2, Pencil, Check, 
  FileText, Users, Megaphone, NotebookPen, Loader2, Search, Lock, Heart, Copy,
} from "lucide-react";
import AutoTextarea from "./AutoTextarea";
import PersonalNotesTab from "./PersonalNotesTab";
import { renderTextWithLinks } from "./utils/linkify";

// ── Types ─────────────────────────────────────────────────────────────────────
export interface TeamNoteEntry {
  id: string;
  title: string;
  body: string;
  category: "meeting" | "announcement" | "decision" | "general";
  authorId: string;
  authorName: string;
  authorPhoto: string;
  pinned: boolean;
  createdAt: string;
  updatedAt?: string | null;
  likes?: string[]; // array of userIds who liked this note
}

interface TeamNotesViewProps {
  userId: string;
  userName: string;
  userPhoto: string;
  userRole?: string;
  onToast?: (type: "success" | "error" | "info" | "warning", message: string) => void;
  initialTab?: "personal" | "team";
  /** If set, auto-navigate to this note's view modal (from notification deep-link) */
  pendingNoteId?: string;
  onPendingNoteHandled?: () => void;
}

// ── Constants ─────────────────────────────────────────────────────────────────
const CATEGORIES = [
  { value: "meeting",      label: "Meeting Recap",  icon: <Users size={13} />,      cls: "bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-700" },
  { value: "announcement", label: "Announcement",   icon: <Megaphone size={13} />,  cls: "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-700" },
  { value: "decision",     label: "Decision",       icon: <Check size={13} />,       cls: "bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300 border-green-200 dark:border-green-700" },
  { value: "general",      label: "General",        icon: <FileText size={13} />,    cls: "bg-gray-100 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600" },
] as const;

type CategoryValue = typeof CATEGORIES[number]["value"];

function catConfig(cat: string) {
  return CATEGORIES.find(c => c.value === cat) ?? CATEGORIES[3];
}

function relTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1)  return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7)  return `${d}d ago`;
  return new Date(iso).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" });
}

function likesText(likes: string[] | undefined, userId: string, userName: string): string {
  if (!likes || likes.length === 0) return "";
  const iLiked = likes.includes(userId);
  const othersCount = likes.length - (iLiked ? 1 : 0);
  if (iLiked && othersCount === 0) return "You like this";
  if (iLiked && othersCount === 1) return `You and 1 other like this`;
  if (iLiked && othersCount > 1)  return `You and ${othersCount} others like this`;
  if (!iLiked && likes.length === 1) return `${userName ? userName.split(" ")[0] : "Someone"} likes this`;
  return `${likes.length} people like this`;
}

// ── Full Note View Modal ──────────────────────────────────────────────────────────
function TeamNoteViewModal({
  note, userId, userRole, onClose, onEdit, onDelete, onPin, onLike,
}: {
  note: TeamNoteEntry;
  userId: string;
  userRole?: string;
  onClose: () => void;
  onEdit: (n: TeamNoteEntry) => void;
  onDelete: (id: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onLike: (id: string, liked: boolean) => void;
}) {
  const cfg      = catConfig(note.category);
  const isAuthor = note.authorId === userId;
  const isAdmin  = userRole === "admin" || userRole === "leader";
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.body.style.overscrollBehavior = "none";
    window.addEventListener("keydown", handler);
    return () => {
      document.body.style.overscrollBehavior = "";
      window.removeEventListener("keydown", handler);
    };
  }, [onClose]);
  const [copied, setCopied] = useState(false);
  const modal = (
    <div className="fixed inset-0 z-[600] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="w-full max-w-lg bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-white/10 overflow-hidden" onClick={e => e.stopPropagation()}>
        {/* Header — gradient strip + avatar + meta */}
        <div className="bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 px-5 py-4 flex items-center gap-3">
          {/* Avatar */}
          {note.authorPhoto ? (
            <img src={note.authorPhoto} className="w-10 h-10 rounded-full object-cover shrink-0 ring-2 ring-white/40 ring-offset-1 ring-offset-indigo-600" alt="" />
          ) : (
            <div className="w-10 h-10 rounded-full shrink-0 bg-white/20 flex items-center justify-center text-white text-xs font-bold">
              {note.authorName?.[0]?.toUpperCase()}
            </div>
          )}

          {/* Name + date — takes remaining space, truncate on narrow screens */}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-white leading-tight truncate">{note.authorName}</p>
            <p className="text-[11px] text-white/70 mt-0.5 truncate">
              {relTime(note.createdAt)}
              {note.updatedAt && (new Date(note.updatedAt).getTime() - new Date(note.createdAt).getTime() > 2000) ? " · edited" : ""}
            </p>
          </div>

          {/* Tags — icon-only pills, pushed right */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span title={cfg.label} className="shrink-0 aspect-square flex items-center justify-center w-7 h-7 rounded-full bg-white/20 text-white border border-white/20">
              {cfg.icon}
            </span>
            {note.pinned && (
              <span title="Pinned" className="shrink-0 aspect-square flex items-center justify-center w-7 h-7 rounded-full bg-white/20 text-white border border-white/20">
                <Pin size={12} />
              </span>
            )}
          </div>

          {/* Close — breathing space from tags */}
          <button onClick={onClose} className="ml-auto w-7 h-7 flex items-center justify-center rounded-lg bg-white/20 hover:bg-white/30 text-white transition-all shrink-0" title="Close">
            <X size={15} />
          </button>
        </div>
        {/* Body */}
        <div className="px-5 py-4 overflow-y-auto max-h-[60vh]" style={{ scrollbarWidth: "thin" }}>
          <h2 className="text-lg font-extrabold text-gray-900 dark:text-white mb-3 leading-snug tracking-tight">{note.title}</h2>
          <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words leading-relaxed">{renderTextWithLinks(note.body)}</p>
        </div>
        {/* Footer — icon-only, bigger on mobile: [❤️ count] spacer [copy][pin][edit][delete] */}
        <div className="flex items-center gap-1 px-4 py-3 border-t border-gray-100 dark:border-white/10 bg-gray-50 dark:bg-white/5">
          {/* Like button — icon + count only, no text */}
          <button
            onClick={() => onLike(note.id, !(note.likes ?? []).includes(userId))}
            title={(note.likes ?? []).includes(userId) ? "Unlike" : "Like this note"}
            className={`flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border transition-all shrink-0 ${
              (note.likes ?? []).includes(userId)
                ? "text-rose-600 bg-rose-50 dark:bg-rose-900/20 border-rose-200 dark:border-rose-700"
                : "text-gray-500 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 border-gray-200 dark:border-gray-700"
            }`}
          >
            <Heart size={18} className={(note.likes ?? []).includes(userId) ? "fill-rose-500 text-rose-500" : ""} />
            {(note.likes ?? []).length > 0 && (
              <span className="text-sm font-bold">{(note.likes ?? []).length}</span>
            )}
          </button>
          <div className="flex-1" />
          {/* Copy */}
          <button
            onClick={() => {
              navigator.clipboard.writeText(`${note.title}\n\n${note.body}`);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            title={copied ? "Copied!" : "Copy note"}
            className={`p-2 rounded-xl transition-all ${
              copied
                ? "text-green-500 bg-green-50 dark:bg-green-900/20"
                : "text-gray-400 hover:text-indigo-500 hover:bg-indigo-50 dark:hover:bg-white/10"
            }`}
          >
            <Copy size={18} />
          </button>
          {/* Pin/Unpin */}
          {(isAuthor || isAdmin) && (
            <button onClick={() => { onPin(note.id, !note.pinned); onClose(); }}
              title={note.pinned ? "Unpin" : "Pin to top"}
              className="p-2 text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-xl transition-all">
              {note.pinned ? <PinOff size={18} /> : <Pin size={18} />}
            </button>
          )}
          {/* Edit */}
          {(isAuthor || isAdmin) && (
            <button onClick={() => { onClose(); onEdit(note); }}
              title="Edit"
              className="p-2 text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-xl transition-all">
              <Pencil size={18} />
            </button>
          )}
          {/* Delete */}
          {(isAuthor || isAdmin) && (
            <button onClick={() => { onDelete(note.id); onClose(); }}
              title="Delete"
              className="p-2 text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-all">
              <Trash2 size={18} />
            </button>
          )}
        </div>

      </div>
    </div>
  );
  return createPortal(modal, document.body);
}

// ── Note actions: shared by the pinned cards and the list rows ────────────────
type NoteItemProps = {
  key?: React.Key;
  note: TeamNoteEntry;
  userId: string;
  userRole?: string;
  onEdit: (n: TeamNoteEntry) => void;
  onDelete: (id: string) => Promise<void> | void;
  onPin: (id: string, pinned: boolean) => Promise<void> | void;
  onView: (n: TeamNoteEntry) => void;
  onLike: (id: string, liked: boolean) => void;
};

const ACT = "min-w-[36px] h-9 px-2 flex items-center justify-center gap-1.5 rounded-xl text-xs font-bold bg-gray-100 dark:bg-gray-700/60";

function NoteActions({ note, userId, userRole, onEdit, onDelete, onPin, onLike }: NoteItemProps) {
  const canManage = note.authorId === userId || userRole === "admin" || userRole === "leader";
  const likes = note.likes ?? [];
  const liked = likes.includes(userId);
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => onLike(note.id, !liked)} title={liked ? "Unlike" : "Like this note"} aria-label={liked ? "Unlike" : "Like this note"} aria-pressed={liked}
        className={`${ACT} ${liked ? "text-rose-500" : "text-gray-600 dark:text-gray-300"}`}>
        <Heart size={16} className={liked ? "fill-rose-500" : ""} />
        {likes.length > 0 && likes.length}
      </button>
      <span className="flex-1" />
      <button type="button" title={copied ? "Copied!" : "Copy note"} aria-label={copied ? "Copied!" : "Copy note"}
        onClick={() => {
          navigator.clipboard.writeText(`${note.title}\n\n${note.body}`);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
        className={`${ACT} ${copied ? "text-green-500" : "text-gray-600 dark:text-gray-300"}`}>
        {copied ? <Check size={16} /> : <Copy size={16} />}
      </button>
      {canManage && (
        <>
          <button type="button" onClick={() => onPin(note.id, !note.pinned)} title={note.pinned ? "Unpin" : "Pin to top"} aria-label={note.pinned ? "Unpin" : "Pin to top"}
            className={`${ACT} ${note.pinned ? "text-indigo-500 dark:text-indigo-300" : "text-gray-600 dark:text-gray-300"}`}>
            {note.pinned ? <PinOff size={16} /> : <Pin size={16} />}
          </button>
          <button type="button" onClick={() => onEdit(note)} title="Edit" aria-label="Edit" className={`${ACT} text-gray-600 dark:text-gray-300`}>
            <Pencil size={16} />
          </button>
          <button type="button" onClick={() => onDelete(note.id)} title="Delete" aria-label="Delete" className={`${ACT} text-red-500`}>
            <Trash2 size={16} />
          </button>
        </>
      )}
    </div>
  );
}

// ── Pinned note: large card ──────────────────────────────────────────────────
function PinnedNoteCard(props: NoteItemProps) {
  const { note, userId, userRole, onEdit, onView } = props;
  const canManage = note.authorId === userId || userRole === "admin" || userRole === "leader";
  return (
    <article data-note className="min-w-0 rounded-2xl border border-indigo-400 dark:border-indigo-500 bg-white dark:bg-gray-800 p-3.5"
      onDoubleClick={() => canManage ? onEdit(note) : onView(note)}>
      <div className="flex items-center gap-2 mb-2">
        {note.authorPhoto ? (
          <img src={note.authorPhoto} alt="" className="w-8 h-8 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="w-8 h-8 shrink-0 rounded-full bg-indigo-600 text-white text-xs font-extrabold flex items-center justify-center">{note.authorName?.[0]?.toUpperCase()}</span>
        )}
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-bold text-gray-900 dark:text-white truncate">{note.authorName}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">{relTime(note.createdAt)}</p>
        </div>
        <span className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200">{catConfig(note.category).label}</span>
      </div>
      <button type="button" onClick={() => onView(note)} className="block w-full text-left mb-2.5">
        <h3 className="text-[15px] font-extrabold text-gray-900 dark:text-white break-words">{note.title}</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-gray-500 dark:text-gray-400 whitespace-pre-wrap break-words line-clamp-3">{note.body}</p>
      </button>
      <NoteActions {...props} />
    </article>
  );
}

// ── Other notes: compact row, actions under ⋯ ────────────────────────────────
function NoteRow(props: NoteItemProps & { open: boolean; onToggle: () => void }) {
  const { note, onView, open, onToggle } = props;
  const cfg = catConfig(note.category);
  const likes = note.likes?.length ?? 0;
  return (
    <li data-note>
      <div className="flex items-center gap-3 p-3">
        <button type="button" onClick={() => onView(note)} className="flex-1 min-w-0 flex items-center gap-3 text-left">
          <span title={cfg.label} className="w-10 h-10 shrink-0 rounded-xl bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200 flex items-center justify-center">{cfg.icon}</span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-bold text-gray-900 dark:text-white truncate">{note.title}</span>
            <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">{note.body}</span>
            <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">
              {note.authorName} · {relTime(note.createdAt)}{note.pinned ? " · Pinned" : ""}{likes > 0 ? ` · ${likes} ${likes === 1 ? "like" : "likes"}` : ""}
            </span>
          </span>
        </button>
        <button type="button" onClick={onToggle} aria-label={`More for ${note.title}`} aria-expanded={open}
          className="w-9 h-9 shrink-0 rounded-xl text-base font-extrabold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700">
          ⋯
        </button>
      </div>
      {open && <div className="px-3 pb-3"><NoteActions {...props} /></div>}
    </li>
  );
}

// ── Note Form Modal ───────────────────────────────────────────────────────────
const DRAFT_KEY = "wf_team_note_draft";

function NoteFormModal({
  initial,
  onSave,
  onClose,
  saving,
}: {
  initial?: TeamNoteEntry | null;
  onSave: (data: { title: string; body: string; category: CategoryValue }) => void;
  onClose: () => void;
  saving: boolean;
}) {
  // Lock body scroll
  useEffect(() => {
    document.body.style.overscrollBehavior = "none";
    return () => {
      document.body.style.overscrollBehavior = "";
    };
  }, []);
  // Seed from draft only for NEW notes (not edits) — so a crashed edit
  // doesn't wrongly restore a stale draft
  const seedDraft = !initial
    ? (() => {
        try {
          const d = localStorage.getItem(DRAFT_KEY);
          return d ? JSON.parse(d) : null;
        } catch {
          return null;
        }
      })()
    : null;

  const [title, setTitle] = useState(initial?.title ?? seedDraft?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? seedDraft?.body ?? "");
  const [category, setCategory] = useState<CategoryValue>(
    initial?.category ?? seedDraft?.category ?? "meeting"
  );
  const [showDiscard, setShowDiscard] = useState(false);

  // "Dirty" — user has typed something that differs from whatever we started with
  const isDirty =
    title.trim() !== (initial?.title ?? "").trim() ||
    body.trim() !== (initial?.body ?? "").trim();

  // ── Auto-save draft every 500 ms (new notes only) ──────────────────────────
  useEffect(() => {
    if (initial) return; // Don't auto-save drafts for edit mode
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ title, body, category }));
      } catch {
        /* noop */
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [title, body, category, initial]);

  // Clear draft once the note is successfully saved
  const handleSave = () => {
    if (!title.trim() || !body.trim()) return;
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* noop */
    }
    onSave({ title: title.trim(), body: body.trim(), category });
  };

  // Guard close — show inline discard warning if there's unsaved content
  const handleCloseAttempt = () => {
    if (isDirty) {
      setShowDiscard(true);
    } else {
      // Nothing typed — also clear any stale draft and close immediately
      if (!initial) {
        try {
          localStorage.removeItem(DRAFT_KEY);
        } catch {
          /* noop */
        }
      }
      onClose();
    }
  };

  const handleConfirmDiscard = () => {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* noop */
    }
    onClose();
  };

  const valid = title.trim().length > 0 && body.trim().length > 0;
  const hasDraftBanner =
    !initial && !!seedDraft && (seedDraft.title || seedDraft.body);

  return createPortal(
    // ⚠️  Backdrop does NOT call onClose — prevents accidental loss of typed content
    <div className="fixed inset-0 z-[500] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-white/10 overflow-hidden flex flex-col max-h-[90vh]">
        {/* ── Discard confirmation banner ────────────────────────────────── */}
        {showDiscard && (
          <div className="flex items-center justify-between gap-3 px-5 py-3 bg-amber-50 dark:bg-amber-900/30 border-b border-amber-200 dark:border-amber-700/50">
            <p className="text-sm font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-2">
              ⚠️ Discard unsaved changes?
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setShowDiscard(false)}
                className="px-3 py-1 text-xs font-semibold rounded-lg bg-white dark:bg-gray-700 border border-amber-300 dark:border-amber-600 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/40 transition-all"
              >
                Keep writing
              </button>
              <button
                onClick={handleConfirmDiscard}
                className="px-3 py-1 text-xs font-semibold rounded-lg bg-red-500 hover:bg-red-600 text-white transition-all"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* ── Draft restored banner ──────────────────────────────────────── */}
        {hasDraftBanner && !showDiscard && (
          <div className="flex items-center justify-between gap-3 px-5 py-2.5 bg-indigo-50 dark:bg-indigo-900/30 border-b border-indigo-200 dark:border-indigo-700/50">
            <p className="text-xs text-indigo-600 dark:text-indigo-300 font-medium">
              📝 Draft restored from your last session
            </p>
            <button
              onClick={() => {
                setTitle("");
                setBody("");
                setCategory("meeting");
                try {
                  localStorage.removeItem(DRAFT_KEY);
                } catch {
                  /* noop */
                }
              }}
              className="text-[10px] font-semibold text-indigo-500 hover:text-red-500 transition-colors"
            >
              Clear
            </button>
          </div>
        )}

        {/* Header — indigo gradient top strip */}
        <div className="bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center"><NotebookPen size={14} className="text-white" /></span>
            <span className="text-sm font-bold text-white tracking-tight">
              {initial ? "Edit Note" : "New Team Note"}
            </span>
            {isDirty && (
              <span className="w-2 h-2 rounded-full bg-amber-300 shrink-0 shadow-sm shadow-amber-300/50" title="Unsaved changes" />
            )}
          </div>
          <button
            onClick={handleCloseAttempt}
            className="w-7 h-7 flex items-center justify-center rounded-lg bg-white/20 hover:bg-white/30 text-white transition-all"
            title="Close"
          >
            <X size={14} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1" style={{ scrollbarWidth: "thin" }}>
          {/* Category pills */}
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((c) => (
              <button
                key={c.value}
                onClick={() => setCategory(c.value)}
                className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border transition-all ${
                  category === c.value
                    ? c.cls + " scale-105 shadow-sm"
                    : "border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
                }`}
              >
                {c.icon} {c.label}
              </button>
            ))}
          </div>

          {/* Title */}
          <div>
            <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">
              Title
            </label>
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setShowDiscard(false);
              }}
              placeholder="e.g. Sunday Service Recap — Mar 16"
              className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-400 transition"
            />
          </div>

          {/* Body */}
          <div>
            <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">
              Content
            </label>
            <AutoTextarea
              value={body}
              onChange={(e) => {
                setBody(e.target.value);
                setShowDiscard(false);
              }}
              minRows={5}
              maxRows={14}
              placeholder="Write your meeting recap, decisions, or announcements here…"
              className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-400 transition resize-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-gray-100 dark:border-white/10 bg-gray-50 dark:bg-white/5">
          <button
            onClick={handleCloseAttempt}
            className="px-4 py-2 text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white rounded-xl hover:bg-gray-100 dark:hover:bg-white/10 transition-all font-medium"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={!valid || saving}
            className="flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm shadow-indigo-500/30"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            {initial ? "Save Changes" : "Post Note"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── Main View ─────────────────────────────────────────────────────────────────
export default function TeamNotesView({
  userId,
  userName,
  userPhoto,
  userRole,
  onToast,
  initialTab = "personal",
  pendingNoteId,
  onPendingNoteHandled,
}: TeamNotesViewProps) {
  const [activeTab, setActiveTab] = useState<"personal" | "team">(initialTab);
  const [notes, setNotes] = useState<TeamNoteEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<TeamNoteEntry | null>(null);
  const [viewing, setViewing] = useState<TeamNoteEntry | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null); // id to delete
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<CategoryValue | "all">("all");
  const [openRow, setOpenRow] = useState<string | null>(null);
  // Trigger for Personal Notes tab to open its own form
  const [personalNewTrigger, setPersonalNewTrigger] = useState(0);

  const isAdmin = userRole === "admin" || userRole === "leader";

  // ── Fetch ──────────────────────────────────────────────────────────────────
  const fetchNotes = useCallback(async () => {
    try {
      const res = await fetch("/api/team-notes");
      const data = await res.json();
      if (Array.isArray(data)) setNotes(data);
    } catch {
      /* keep existing */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotes();
  }, [fetchNotes]);

  // ── Deep-link: open specific note when pendingNoteId is set ───────────────
  useEffect(() => {
    if (!pendingNoteId) return;
    // Switch to team tab immediately
    setActiveTab("team");
    // Wait for notes to be loaded, then find and open the note
    const tryOpen = (attempts = 0) => {
      setNotes(current => {
        const found = current.find(n => n.id === pendingNoteId);
        if (found) {
          setViewing(found);
          onPendingNoteHandled?.();
        } else if (attempts < 10) {
          // Notes may still be loading — retry every 300ms, up to 3s
          setTimeout(() => tryOpen(attempts + 1), 300);
        } else {
          onPendingNoteHandled?.();
        }
        return current;
      });
    };
    tryOpen();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingNoteId]);

  // ── Create / Edit ──────────────────────────────────────────────────────────
  const handleSave = async (
    data: { title: string; body: string; category: CategoryValue }
  ) => {
    setSaving(true);
    if (editing) {
      // Optimistic update
      const updated: TeamNoteEntry = {
        ...editing,
        ...data,
        updatedAt: new Date().toISOString(),
      };
      setNotes((prev) => prev.map((n) => (n.id === editing.id ? updated : n)));
      setShowForm(false);
      setEditing(null);
      try {
        const res = await fetch(`/api/team-notes/${editing.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ authorId: userId, ...data }),
        });
        if (!res.ok) throw new Error();
        onToast?.("success", "Note updated.");
      } catch {
        onToast?.("error", "Failed to update note.");
        fetchNotes();
      }
    } else {
      const tempId = `temp_${Date.now()}`;
      const tempNote: TeamNoteEntry = {
        id: tempId,
        ...data,
        authorId: userId,
        authorName: userName,
        authorPhoto: userPhoto,
        pinned: false,
        createdAt: new Date().toISOString(),
      };
      setNotes((prev) => [tempNote, ...prev]);
      setShowForm(false);
      try {
        const res = await fetch("/api/team-notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            authorId: userId,
            authorName: userName,
            authorPhoto: userPhoto,
            ...data,
          }),
        });
        const { id } = await res.json();
        if (id) setNotes((prev) => prev.map((n) => (n.id === tempId ? { ...n, id } : n)));
      } catch {
        setNotes((prev) => prev.filter((n) => n.id !== tempId));
        onToast?.("error", "Failed to save note. Try again.");
      }
    }
    setSaving(false);
  };

  // ── Pin ────────────────────────────────────────────────────────────────────
  const handlePin = async (id: string, pinned: boolean) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, pinned } : n)));
    try {
      await fetch(`/api/team-notes/${id}/pin`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned }),
      });
    } catch {
      setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, pinned: !pinned } : n)));
      onToast?.("error", "Failed to update pin.");
    }
  };

  // ── Delete (with confirmation) ─────────────────────────────────────────────
  const handleDelete = async (id: string) => {
    setDeleteConfirm(id);
  };

  const confirmDelete = async () => {
    const id = deleteConfirm;
    if (!id) return;
    setDeleteConfirm(null);
    setNotes((prev) => prev.filter((n) => n.id !== id));
    try {
      const res = await fetch(`/api/team-notes/${id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ authorId: userId, userRole }),
      });
      if (!res.ok) throw new Error();
      onToast?.("success", "Note deleted.");
    } catch {
      onToast?.("error", "Failed to delete note.");
      fetchNotes();
    }
  };

  // ── Like toggle ───────────────────────────────────────────────────────
  const handleLike = async (id: string, liked: boolean) => {
    // Optimistic update
    setNotes(prev => prev.map(n => {
      if (n.id !== id) return n;
      const existing = n.likes ?? [];
      const updated  = liked
        ? [...existing.filter(u => u !== userId), userId]
        : existing.filter(u => u !== userId);
      return { ...n, likes: updated };
    }));
    // Also update viewing state if open
    setViewing(prev => {
      if (!prev || prev.id !== id) return prev;
      const existing = prev.likes ?? [];
      const updated  = liked
        ? [...existing.filter(u => u !== userId), userId]
        : existing.filter(u => u !== userId);
      return { ...prev, likes: updated };
    });
    try {
      await fetch(`/api/team-notes/${id}/like`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, liked }),
      });
    } catch {
      onToast?.("error", "Failed to update like.");
      fetchNotes();
    }
  };

  // ── Filter + sort ──────────────────────────────────────────────────────────
  const q = search.trim().toLowerCase();
  const filtered = notes
    .filter((n) => catFilter === "all" || n.category === catFilter)
    .filter(
      (n) =>
        !q || n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)
    )
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  const noteProps = (note: TeamNoteEntry) => ({
    note, userId, userRole,
    onEdit: (n: TeamNoteEntry) => { setEditing(n); setShowForm(true); },
    onDelete: handleDelete, onPin: handlePin, onLike: handleLike,
    onView: (n: TeamNoteEntry) => setViewing(n),
  });
  const pinnedNotes = filtered.filter((n) => n.pinned);
  const otherNotes = filtered.filter((n) => !n.pinned);

  return (
    <div className="w-full">
      {/* ── Page Header ── */}
      <div className="flex items-center gap-3 mb-3">
        <div className="flex-1 min-w-0">
          <h2 className="text-[22px] font-extrabold text-gray-900 dark:text-white truncate">
            {activeTab === "personal" ? "Personal Notes" : "Team Notes"}
          </h2>
          {activeTab === "personal" && (
            <p className="text-xs text-gray-500 dark:text-gray-400">Private · visible only to you</p>
          )}
        </div>
        <button
          onClick={() => {
            if (activeTab === "personal") {
              setPersonalNewTrigger((v) => v + 1);
            } else {
              setEditing(null);
              setShowForm(true);
            }
          }}
          className="shrink-0 min-h-[40px] flex items-center gap-1.5 px-3.5 rounded-xl text-[13px] font-bold text-white bg-indigo-600 hover:bg-indigo-700"
        >
          <Plus size={15} /> New note
        </button>
      </div>

      {/* ── Tab Switcher ── */}
      <div className="grid grid-cols-2 gap-1 p-1 mb-2.5 rounded-2xl bg-gray-100 dark:bg-gray-800">
        {(["personal", "team"] as const).map((t) => (
          <button key={t} onClick={() => setActiveTab(t)} aria-pressed={activeTab === t}
            className={`min-h-[38px] rounded-xl text-[13px] font-bold ${activeTab === t ? "bg-indigo-600 text-white" : "text-gray-600 dark:text-gray-300"}`}>
            {t === "personal" ? "Personal" : `Team${notes.length > 0 ? ` (${notes.length})` : ""}`}
          </button>
        ))}
      </div>

      {/* ── Personal Notes Tab ── */}
      {activeTab === "personal" && (
        <PersonalNotesTab userId={userId} onToast={onToast} openTrigger={personalNewTrigger} />
      )}

      {/* ── Team Notes Tab ── */}
      {activeTab === "team" && (
        <>
          {/* ── Search and categories ── */}
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search team notes"
            aria-label="Search team notes"
            className="w-full min-h-[42px] mb-2.5 rounded-xl px-3.5 text-sm bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white placeholder-gray-400 outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto mb-3" role="group" aria-label="Category">
            {[{ value: "all", label: "All" }, ...CATEGORIES].map((c) => (
              <button key={c.value} onClick={() => setCatFilter(c.value as CategoryValue | "all")} aria-pressed={catFilter === c.value}
                className={`shrink-0 min-h-[34px] px-3 rounded-full border text-[12.5px] font-bold ${
                  catFilter === c.value
                    ? "bg-indigo-600 border-indigo-600 text-white"
                    : "border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200"
                }`}>
                {c.label}
              </button>
            ))}
          </div>

          {/* ── Notes Grid ── */}
          {loading ? (
            <div className="flex flex-col items-center justify-center py-24 gap-4 text-gray-400">
              <Loader2 size={32} className="animate-spin text-indigo-400" />
              <p className="text-sm font-medium">Loading team notes…</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 text-center gap-4">
              {/* Illustrated empty state */}
              <div className="relative w-24 h-24 mb-2">
                <div className="absolute inset-0 rounded-3xl bg-gradient-to-br from-indigo-500/20 via-violet-500/15 to-purple-500/10 dark:from-indigo-500/10 dark:to-purple-500/5 blur-xl" />
                <div className="relative w-24 h-24 rounded-3xl bg-gradient-to-br from-indigo-100 to-violet-100 dark:from-indigo-900/40 dark:to-violet-900/20
                               flex items-center justify-center border border-indigo-200/60 dark:border-indigo-700/40 shadow-lg">
                  <NotebookPen size={36} className="text-indigo-500 dark:text-indigo-400" />
                </div>
              </div>
              <div>
                <p className="text-base font-bold text-gray-800 dark:text-gray-200">
                  {q || catFilter !== "all" ? "No notes match" : "No team notes yet"}
                </p>
                <p className="text-sm text-gray-400 mt-1">
                  {q || catFilter !== "all"
                    ? "Try a different search or category filter"
                    : "Post your first meeting recap, decision, or announcement!"}
                </p>
              </div>
              {!q && catFilter === "all" && (
                <button
                  onClick={() => { setEditing(null); setShowForm(true); }}
                  className="flex items-center gap-2 px-5 py-2.5
                             bg-gradient-to-r from-indigo-600 to-violet-600
                             hover:from-indigo-500 hover:to-violet-500
                             text-white text-sm font-semibold rounded-xl transition-all
                             shadow-lg shadow-indigo-500/25 active:scale-95"
                >
                  <Plus size={15} /> Create your first note
                </button>
              )}
            </div>
          ) : (
            /* Pinned notes as large cards, the rest as a compact list */
            <div>
              {pinnedNotes.length > 0 && (
                <>
                  <h3 className="text-[13px] font-extrabold text-gray-900 dark:text-white mb-2">Pinned</h3>
                  <div className={`grid grid-cols-1 gap-2.5 ${pinnedNotes.length > 1 ? "lg:grid-cols-2" : ""}`}>
                    {pinnedNotes.map((note) => <PinnedNoteCard key={note.id} {...noteProps(note)} />)}
                  </div>
                </>
              )}
              {otherNotes.length > 0 && (
                <>
                  {pinnedNotes.length > 0 && <h3 className="text-[13px] font-extrabold text-gray-900 dark:text-white mt-4 mb-2">Latest</h3>}
                  <ul className="rounded-2xl overflow-hidden bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 divide-y divide-gray-200 dark:divide-gray-700">
                    {otherNotes.map((note) => (
                      <NoteRow key={note.id} {...noteProps(note)} open={openRow === note.id}
                        onToggle={() => setOpenRow(openRow === note.id ? null : note.id)} />
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          {/* ── Form Modal (portaled) ── */}
          {showForm && (
            <NoteFormModal
              initial={editing}
              onSave={handleSave}
              onClose={() => {
                setShowForm(false);
                setEditing(null);
              }}
              saving={saving}
            />
          )}

          {/* ── Full Note View Modal (portaled) ── */}
          {viewing && (
            <TeamNoteViewModal
              note={viewing}
              userId={userId}
              userRole={userRole}
              onClose={() => setViewing(null)}
              onEdit={(n) => { setViewing(null); setEditing(n); setShowForm(true); }}
              onDelete={(id) => { setViewing(null); handleDelete(id); }}
              onPin={handlePin}
              onLike={handleLike}
            />
          )}
        </>
      )}

      {/* ── Delete Confirmation (portaled to body to escape parent clipping) ── */}
      {deleteConfirm && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-white/10 overflow-hidden">
            <div className="px-6 py-5">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-900/30 flex items-center justify-center shrink-0">
                  <Trash2 size={18} className="text-red-500" />
                </div>
                <div>
                  <p className="text-sm font-bold text-gray-900 dark:text-white">Delete this note?</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">This action cannot be undone.</p>
                </div>
              </div>
              <p className="text-xs text-gray-600 dark:text-gray-400 bg-gray-50 dark:bg-white/5 rounded-xl px-3 py-2 mt-2">
                The note will be permanently removed and cannot be recovered.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 px-6 pb-5">
              <button
                onClick={() => setDeleteConfirm(null)}
                className="px-4 py-2 text-sm font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10 rounded-xl transition-all"
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                className="px-4 py-2 text-sm font-semibold text-white bg-red-500 hover:bg-red-400 rounded-xl transition-all"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

