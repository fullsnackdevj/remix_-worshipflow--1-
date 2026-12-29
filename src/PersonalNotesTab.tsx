import React, { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Plus, X, Pin, PinOff, Trash2, Pencil, Check, 
  Lock, BookOpen, Bell, Heart, FileText, Loader2, Search, NotebookPen, Copy,
} from "lucide-react";
import AutoTextarea from "./AutoTextarea";
import { renderTextWithLinks } from "./utils/linkify";

// ── Types ─────────────────────────────────────────────────────────────────────
export interface PersonalNoteEntry {
  id: string;
  title: string;
  body: string;
  category: "personal" | "reminder" | "prayer" | "journal";
  pinned: boolean;
  createdAt: string;
  updatedAt?: string | null;
}

interface Props {
  userId: string;
  onToast?: (type: "success" | "error" | "info" | "warning", message: string) => void;
  openTrigger?: number; // increment to programmatically open the new-note form
}

const wasEdited = (n: PersonalNoteEntry) =>
  !!n.updatedAt && new Date(n.updatedAt).getTime() - new Date(n.createdAt).getTime() > 2000;

// ── Constants ─────────────────────────────────────────────────────────────────
const PERSONAL_DRAFT_KEY = "wf_personal_note_draft";

const CATEGORIES = [
  { value: "personal",  label: "Personal",  icon: <Lock size={13} />,     cls: "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-700" },
  { value: "reminder",  label: "Reminder",  icon: <Bell size={13} />,     cls: "bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-700" },
  { value: "prayer",    label: "Prayer",    icon: <Heart size={13} />,    cls: "bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-700" },
  { value: "journal",   label: "Journal",   icon: <BookOpen size={13} />, cls: "bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-700" },
] as const;

type CategoryValue = typeof CATEGORIES[number]["value"];

function catConfig(cat: string) {
  return CATEGORIES.find(c => c.value === cat) ?? CATEGORIES[0];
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

// ── Full Note Modal ────────────────────────────────────────────────────────────
function PersonalNoteViewModal({
  note, onClose, onEdit, onDelete, onPin,
}: {
  note: PersonalNoteEntry;
  onClose: () => void;
  onEdit: (n: PersonalNoteEntry) => void;
  onDelete: (id: string) => void;
  onPin: (id: string, pinned: boolean) => void;
}) {
  const cfg = catConfig(note.category);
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
      <div
        className="w-full max-w-lg bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-white/10 overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header — amber gradient */}
        <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-rose-400 px-5 py-4 flex items-center gap-2 min-w-0">
            <span className="flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full bg-white/20 text-white border border-white/20 shrink-0">
              {cfg.icon} {cfg.label}
            </span>
            {note.pinned && (
              <span className="flex items-center gap-1 text-[10px] font-bold text-white bg-white/20 border border-white/20 px-2.5 py-1 rounded-full shrink-0">
                <Pin size={9} /> Pinned
              </span>
            )}
            <span className="text-[10px] text-white/70 ml-1 shrink-0">
              {relTime(note.createdAt)}{note.updatedAt && (new Date(note.updatedAt).getTime() - new Date(note.createdAt).getTime() > 2000) ? " · edited" : ""}
            </span>
          <button onClick={onClose} className="ml-auto w-7 h-7 flex items-center justify-center rounded-lg bg-white/20 hover:bg-white/30 text-white transition-all shrink-0" title="Close">
            <X size={15} />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 overflow-y-auto max-h-[60vh]" style={{ scrollbarWidth: "thin" }}>
          <h2 className="text-lg font-extrabold text-gray-900 dark:text-white mb-3 leading-snug tracking-tight">{note.title}</h2>
          <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words leading-relaxed">{renderTextWithLinks(note.body)}</p>
        </div>

        {/* Footer — icon-only, equally spaced */}
        <div className="flex items-center justify-around px-4 py-3 border-t border-gray-100 dark:border-white/10 bg-gray-50 dark:bg-white/5">
          {/* Pin / Unpin */}
          <button
            onClick={() => { onPin(note.id, !note.pinned); onClose(); }}
            title={note.pinned ? "Unpin" : "Pin to top"}
            className="flex-1 flex items-center justify-center p-2.5 text-gray-500 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-xl transition-all"
          >
            {note.pinned ? <PinOff size={16} /> : <Pin size={16} />}
          </button>
          {/* Copy */}
          <button
            onClick={() => {
              navigator.clipboard.writeText(`${note.title}\n\n${note.body}`);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            title={copied ? "Copied!" : "Copy note"}
            className={`flex-1 flex items-center justify-center p-2.5 rounded-xl transition-all ${
              copied
                ? "text-green-500 bg-green-50 dark:bg-green-900/20"
                : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10"
            }`}
          >
            <Copy size={16} />
          </button>
          {/* Edit */}
          <button
            onClick={() => { onClose(); onEdit(note); }}
            title="Edit Note"
            className="flex-1 flex items-center justify-center p-2.5 text-gray-500 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-xl transition-all"
          >
            <Pencil size={16} />
          </button>
          {/* Delete */}
          <button
            onClick={() => { onDelete(note.id); onClose(); }}
            title="Delete"
            className="flex-1 flex items-center justify-center p-2.5 text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-all"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    </div>
  );
  return createPortal(modal, document.body);
}

// ── Note actions: shared by the pinned cards and the list rows ────────────────
type NoteItemProps = {
  key?: React.Key;
  note: PersonalNoteEntry;
  onEdit: (n: PersonalNoteEntry) => void;
  onDelete: (id: string) => Promise<void> | void;
  onPin: (id: string, pinned: boolean) => Promise<void> | void;
  onView: (n: PersonalNoteEntry) => void;
};

const ACT = "min-w-[36px] h-9 px-2 flex items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-700/60";

function NoteActions({ note, onEdit, onDelete, onPin }: NoteItemProps) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-end gap-1">
      <button type="button" title={copied ? "Copied!" : "Copy note"} aria-label={copied ? "Copied!" : "Copy note"}
        onClick={() => {
          navigator.clipboard.writeText(`${note.title}\n\n${note.body}`);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
        className={`${ACT} ${copied ? "text-green-500" : "text-gray-600 dark:text-gray-300"}`}>
        {copied ? <Check size={16} /> : <Copy size={16} />}
      </button>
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
    </div>
  );
}

// ── Pinned note: large card ──────────────────────────────────────────────────
function PinnedNoteCard(props: NoteItemProps) {
  const { note, onEdit, onView } = props;
  const cfg = catConfig(note.category);
  return (
    <article data-note className="min-w-0 rounded-2xl border border-indigo-400 dark:border-indigo-500 bg-white dark:bg-gray-800 p-3.5"
      onDoubleClick={() => onEdit(note)}>
      <div className="flex items-center gap-2 mb-2">
        <span className="w-8 h-8 shrink-0 rounded-xl bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200 flex items-center justify-center">{cfg.icon}</span>
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-bold text-gray-900 dark:text-white">{cfg.label}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">{relTime(note.createdAt)}{wasEdited(note) ? " · edited" : ""}</p>
        </div>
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
  return (
    <li data-note>
      <div className="flex items-center gap-3 p-3">
        <button type="button" onClick={() => onView(note)} className="flex-1 min-w-0 flex items-center gap-3 text-left">
          <span title={cfg.label} className="w-10 h-10 shrink-0 rounded-xl bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200 flex items-center justify-center">{cfg.icon}</span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-bold text-gray-900 dark:text-white truncate">{note.title}</span>
            <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">{note.body}</span>
            <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">{cfg.label} · {relTime(note.createdAt)}{wasEdited(note) ? " · edited" : ""}</span>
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
function PersonalNoteFormModal({
  initial, onSave, onClose, saving,
}: {
  initial?: PersonalNoteEntry | null;
  onSave: (data: { title: string; body: string; category: CategoryValue }) => void;
  onClose: () => void;
  saving: boolean;
}) {
  // Lock body scroll while form is open
  useEffect(() => {
    document.body.style.overscrollBehavior = "none";
    return () => { document.body.style.overscrollBehavior = ""; };
  }, []);

  const seedDraft = !initial
    ? (() => { try { const d = localStorage.getItem(PERSONAL_DRAFT_KEY); return d ? JSON.parse(d) : null; } catch { return null; } })()
    : null;

  const [title,    setTitle]    = useState(initial?.title    ?? seedDraft?.title    ?? "");
  const [body,     setBody]     = useState(initial?.body     ?? seedDraft?.body     ?? "");
  const [category, setCategory] = useState<CategoryValue>(initial?.category ?? seedDraft?.category ?? "personal");
  const [showDiscard, setShowDiscard] = useState(false);

  const isDirty = title.trim() !== (initial?.title ?? "").trim()
    || body.trim() !== (initial?.body ?? "").trim();

  // Auto-save draft every 500 ms (new notes only)
  useEffect(() => {
    if (initial) return;
    const timer = setTimeout(() => {
      try { localStorage.setItem(PERSONAL_DRAFT_KEY, JSON.stringify({ title, body, category })); } catch { /* noop */ }
    }, 500);
    return () => clearTimeout(timer);
  }, [title, body, category, initial]);

  const handleSave = () => {
    if (!title.trim() || !body.trim()) return;
    try { localStorage.removeItem(PERSONAL_DRAFT_KEY); } catch { /* noop */ }
    onSave({ title: title.trim(), body: body.trim(), category });
  };

  const handleCloseAttempt = () => {
    if (isDirty) { setShowDiscard(true); }
    else {
      if (!initial) { try { localStorage.removeItem(PERSONAL_DRAFT_KEY); } catch { /* noop */ } }
      onClose();
    }
  };

  const handleConfirmDiscard = () => {
    try { localStorage.removeItem(PERSONAL_DRAFT_KEY); } catch { /* noop */ }
    onClose();
  };

  const valid = title.trim().length > 0 && body.trim().length > 0;
  const hasDraftBanner = !initial && !!seedDraft && (seedDraft.title || seedDraft.body);

  return createPortal((
    <div className="fixed inset-0 z-[500] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-white/10 overflow-hidden flex flex-col max-h-[90vh]">

        {/* Discard banner */}
        {showDiscard && (
          <div className="flex items-center justify-between gap-3 px-5 py-3 bg-amber-50 dark:bg-amber-900/30 border-b border-amber-200 dark:border-amber-700/50">
            <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">⚠️ Discard unsaved changes?</p>
            <div className="flex items-center gap-2 shrink-0">
              <button onClick={() => setShowDiscard(false)}
                className="px-3 py-1 text-xs font-semibold rounded-lg bg-white dark:bg-gray-700 border border-amber-300 dark:border-amber-600 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/40 transition-all">
                Keep writing
              </button>
              <button onClick={handleConfirmDiscard}
                className="px-3 py-1 text-xs font-semibold rounded-lg bg-red-500 hover:bg-red-600 text-white transition-all">
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Draft restore banner */}
        {hasDraftBanner && !showDiscard && (
          <div className="flex items-center justify-between gap-3 px-5 py-2.5 bg-amber-50 dark:bg-amber-900/30 border-b border-amber-200 dark:border-amber-700/50">
            <p className="text-xs text-amber-600 dark:text-amber-300 font-medium">📝 Draft restored from your last session</p>
            <button onClick={() => { setTitle(""); setBody(""); setCategory("personal"); try { localStorage.removeItem(PERSONAL_DRAFT_KEY); } catch { /* noop */ } }}
              className="text-[10px] font-semibold text-amber-500 hover:text-red-500 transition-colors">Clear</button>
          </div>
        )}

        {/* Header — amber gradient top strip */}
        <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-rose-400 px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center"><Lock size={13} className="text-white" /></span>
            <span className="text-sm font-bold text-white tracking-tight">
              {initial ? "Edit Personal Note" : "New Personal Note"}
            </span>
            {isDirty && <span className="w-2 h-2 rounded-full bg-white/80 shrink-0 shadow-sm" title="Unsaved changes" />}
          </div>
          <button onClick={handleCloseAttempt}
            className="w-7 h-7 flex items-center justify-center rounded-lg bg-white/20 hover:bg-white/30 text-white transition-all" title="Close">
            <X size={14} />
          </button>
        </div>

        {/* Private notice */}
        <div className="flex items-center gap-2 mx-5 mt-4 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200/60 dark:border-amber-800/40 text-xs font-medium text-amber-700 dark:text-amber-300">
          <Lock size={12} className="shrink-0" />
          Only visible to you — no one else on the team can see personal notes.
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1" style={{ scrollbarWidth: "thin" }}>
          {/* Category pills */}
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map(c => (
              <button key={c.value} onClick={() => setCategory(c.value)}
                className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border transition-all ${
                  category === c.value
                    ? c.cls + " scale-105 shadow-sm"
                    : "border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
                }`}>
                {c.icon} {c.label}
              </button>
            ))}
          </div>

          {/* Title */}
          <div>
            <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">Title</label>
            <input
              value={title}
              onChange={e => { setTitle(e.target.value); setShowDiscard(false); }}
              placeholder="e.g. Prayer Requests — March 2026"
              className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-400 transition"
            />
          </div>

          {/* Body */}
          <div>
            <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">Content</label>
            <AutoTextarea
              value={body}
              onChange={e => { setBody(e.target.value); setShowDiscard(false); }}
              minRows={5}
              maxRows={14}
              placeholder="Write your personal thoughts, prayer requests, reminders, or journal entries here…"
              className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-400 transition resize-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-gray-100 dark:border-white/10 bg-gray-50 dark:bg-white/5">
          <button onClick={handleCloseAttempt}
            className="px-4 py-2 text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white rounded-xl hover:bg-gray-100 dark:hover:bg-white/10 transition-all font-medium">
            Cancel
          </button>
          <button onClick={handleSave} disabled={!valid || saving}
            className="flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-amber-500 hover:bg-amber-400 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm shadow-amber-500/30">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            {initial ? "Save Changes" : "Save Note"}
          </button>
        </div>
      </div>
    </div>
  ), document.body);
}

// ── Main Personal Notes Tab ───────────────────────────────────────────────────
export default function PersonalNotesTab({ userId, onToast, openTrigger = 0 }: Props) {
  const [notes,    setNotes]    = useState<PersonalNoteEntry[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [saving,   setSaving]   = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing,  setEditing]  = useState<PersonalNoteEntry | null>(null);
  const [viewing,  setViewing]  = useState<PersonalNoteEntry | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [search,   setSearch]   = useState("");
  const [catFilter, setCatFilter] = useState<CategoryValue | "all">("all");
  const [openRow, setOpenRow] = useState<string | null>(null);

  // Open new note form when parent increments the trigger
  const prevTrigger = useRef(openTrigger);
  useEffect(() => {
    if (openTrigger > 0 && openTrigger !== prevTrigger.current) {
      prevTrigger.current = openTrigger;
      setEditing(null);
      setShowForm(true);
    }
  }, [openTrigger]);

  // ── Fetch ──────────────────────────────────────────────────────────────────
  const fetchNotes = useCallback(async () => {
    if (!userId) return;
    try {
      const res  = await fetch(`/api/personal-notes?userId=${encodeURIComponent(userId)}`);
      const data = await res.json();
      if (Array.isArray(data)) setNotes(data);
    } catch { /* keep existing */ }
    finally { setLoading(false); }
  }, [userId]);

  useEffect(() => { fetchNotes(); }, [fetchNotes]);

  // ── Create / Edit ──────────────────────────────────────────────────────────
  const handleSave = async (data: { title: string; body: string; category: CategoryValue }) => {
    setSaving(true);
    if (editing) {
      const updated: PersonalNoteEntry = { ...editing, ...data, updatedAt: new Date().toISOString() };
      setNotes(prev => prev.map(n => n.id === editing.id ? updated : n));
      setShowForm(false); setEditing(null);
      try {
        const res = await fetch(`/api/personal-notes/${editing.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, ...data }),
        });
        if (!res.ok) throw new Error();
        onToast?.("success", "Note updated.");
      } catch {
        onToast?.("error", "Failed to update note.");
        fetchNotes();
      }
    } else {
      const tempId = `temp_${Date.now()}`;
      const tempNote: PersonalNoteEntry = { id: tempId, ...data, pinned: false, createdAt: new Date().toISOString() };
      setNotes(prev => [tempNote, ...prev]);
      setShowForm(false);
      try {
        const res = await fetch("/api/personal-notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, ...data }),
        });
        const { id } = await res.json();
        if (id) setNotes(prev => prev.map(n => n.id === tempId ? { ...n, id } : n));
        onToast?.("success", "Personal note saved. 🔒");
      } catch {
        setNotes(prev => prev.filter(n => n.id !== tempId));
        onToast?.("error", "Failed to save note. Try again.");
      }
    }
    setSaving(false);
  };

  // ── Pin ────────────────────────────────────────────────────────────────────
  const handlePin = async (id: string, pinned: boolean) => {
    setNotes(prev => prev.map(n => n.id === id ? { ...n, pinned } : n));
    try {
      await fetch(`/api/personal-notes/${id}/pin`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, pinned }),
      });
    } catch {
      setNotes(prev => prev.map(n => n.id === id ? { ...n, pinned: !pinned } : n));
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
    setNotes(prev => prev.filter(n => n.id !== id));
    try {
      const res = await fetch(`/api/personal-notes/${id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      if (!res.ok) throw new Error();
      onToast?.("success", "Note deleted.");
    } catch {
      onToast?.("error", "Failed to delete note.");
      fetchNotes();
    }
  };

  // ── Filter + sort ──────────────────────────────────────────────────────────
  const q = search.trim().toLowerCase();
  const filtered = notes
    .filter(n => catFilter === "all" || n.category === catFilter)
    .filter(n => !q || n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q))
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  const noteProps = (note: PersonalNoteEntry) => ({
    note,
    onEdit: (n: PersonalNoteEntry) => { setEditing(n); setShowForm(true); },
    onDelete: handleDelete, onPin: handlePin,
    onView: (n: PersonalNoteEntry) => setViewing(n),
  });
  const pinnedNotes = filtered.filter(n => n.pinned);
  const otherNotes = filtered.filter(n => !n.pinned);

  return (
    <div>
      {/* ── Search and categories ── */}
      <input
        value={search}
        onChange={e => setSearch(e.target.value)}
        placeholder="Search personal notes"
        aria-label="Search personal notes"
        className="w-full min-h-[42px] mb-2.5 rounded-xl px-3.5 text-sm bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white placeholder-gray-400 outline-none focus:ring-2 focus:ring-indigo-500"
      />
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto mb-3" role="group" aria-label="Category">
        {[{ value: "all", label: "All" }, ...CATEGORIES].map(c => (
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

      {/* ── Notes List ── */}
      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400">
          <Loader2 size={24} className="animate-spin mr-3" /> Loading notes…
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-amber-100 to-orange-100 dark:from-amber-900/30 dark:to-orange-900/20 flex items-center justify-center mb-5 shadow-inner">
            <Lock size={32} className="text-amber-500 dark:text-amber-400" />
          </div>
          <p className="text-base font-bold text-gray-800 dark:text-gray-200">
            {q || catFilter !== "all" ? "No notes match your search" : "No personal notes yet"}
          </p>
          <p className="text-sm text-gray-400 mt-1">
            {q || catFilter !== "all" ? "Try a different search or category" : "Write something just for yourself — private prayers, reminders, or journal entries."}
          </p>
          {!q && catFilter === "all" && (
            <button onClick={() => { setEditing(null); setShowForm(true); }}
              className="mt-5 flex items-center gap-2 px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-white text-sm font-semibold rounded-xl transition-all shadow-md shadow-amber-500/25">
              <Plus size={15} /> Write your first note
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
                {pinnedNotes.map(note => <PinnedNoteCard key={note.id} {...noteProps(note)} />)}
              </div>
            </>
          )}
          {otherNotes.length > 0 && (
            <>
              {pinnedNotes.length > 0 && <h3 className="text-[13px] font-extrabold text-gray-900 dark:text-white mt-4 mb-2">Latest</h3>}
              <ul className="rounded-2xl overflow-hidden bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 divide-y divide-gray-200 dark:divide-gray-700">
                {otherNotes.map(note => (
                  <NoteRow key={note.id} {...noteProps(note)} open={openRow === note.id}
                    onToggle={() => setOpenRow(openRow === note.id ? null : note.id)} />
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {/* ── Full Note View Modal ── */}
      {viewing && (
        <PersonalNoteViewModal
          note={viewing}
          onClose={() => setViewing(null)}
          onEdit={n => { setViewing(null); setEditing(n); setShowForm(true); }}
          onDelete={id => { setViewing(null); handleDelete(id); }}
          onPin={handlePin}
        />
      )}

      {/* ── Form Modal ── */}
      {showForm && (
        <PersonalNoteFormModal
          initial={editing}
          onSave={handleSave}
          onClose={() => { setShowForm(false); setEditing(null); }}
          saving={saving}
        />
      )}

      {/* ── Delete Confirmation (portaled to body) ── */}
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
                The note will be permanently removed from your private notes.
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
