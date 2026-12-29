import PreacherShareModal from "./PreacherShareModal";
import { useAuth } from "./AuthContext";
import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Palette, BookOpen, CalendarDays, User2, Clock, ChevronDown, ChevronUp, ChevronsUpDown,
  RefreshCw, Loader2, FileText, Lightbulb, Heart, BookMarked,
  PenLine, CheckCircle2, InboxIcon, AlertTriangle, Copy, Check, Info, X,
  Brush, Sparkles, CheckCheck, Link2, ExternalLink, Download, ScanText,
  LayoutList, LayoutGrid, Trash2, Square, CheckSquare, RotateCcw,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────
interface KeyPoint {
  id: string;
  heading: string;
  scriptures: Array<{ id: string; text: string }>;
  body: string;
}
interface CollectedVerse { ref: string; text: string; translation: string; }
interface SermonDraft {
  id: string;
  title: string;
  subtitle?: string;
  scriptures: Array<{ id: string; text: string }>;
  mainVerse?: string;
  introduction?: string;
  mainPassage?: string;
  keyPointsTitle?: string;
  keyPoints: KeyPoint[];
  freeNotes?: string;
  application?: string;
  closingPrayer?: string;
  collectedVerses?: CollectedVerse[];
  authorName?: string;
  authorId?: string;
  scheduledDate?: string;
  serviceType?: string;
  submittedAt?: string;
  submittedByName?: string;
  submissionVersion?: number;
  status: "submitted" | "draft";
  // ── Design volunteer fields ──────────────────────────────────
  designStatus?: "pending" | "in_design" | "design_done";
  designerId?: string;
  designerName?: string;
  designerPhoto?: string;
  designClaimedAt?: string;
  designCompletedAt?: string;
  designLink?: string;
  deletedAt?: string;
  // ── External share-link submission ───────────────────────────
  isExternal?: boolean;
  externalNotes?: string;
  externalLink?: string;
  externalFileUrl?: string;
  externalFileName?: string;
  externalFileType?: string;
}

interface Props {
  currentUserId: string;
  currentUserName: string;
  currentUserPhoto?: string;
  isAdmin: boolean;
  onToast?: (type: "success" | "error" | "info", message: string) => void;
  pendingDraftId?: string | null;
  onPendingDraftHandled?: () => void;
  onStatusChanged?: () => void;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function timeAgo(iso?: string): string {
  if (!iso) return "";
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

// ── Confirm Modal ─────────────────────────────────────────────────────────────
function ConfirmModal({
  open, title, message, detail,
  confirmLabel = "Confirm", confirmColor = "#ef4444",
  onConfirm, onCancel, loading = false,
}: {
  open: boolean; title: string; message: string; detail?: string;
  confirmLabel?: string; confirmColor?: string;
  onConfirm: () => void; onCancel: () => void; loading?: boolean;
}) {
  if (!open) return null;
  return (
    <Popup onClose={onCancel}>
      <div>
        <p className="text-[17px] font-bold text-gray-900 dark:text-white">{title}</p>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{message}</p>
        {detail && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{detail}</p>}
      </div>
      <div className="flex gap-2">
        <button onClick={onCancel} disabled={loading} className={`${SOFT} flex-1`}>Cancel</button>
        <button onClick={onConfirm} disabled={loading} className={`${PRIMARY} flex-1`} style={{ background: confirmColor }}>
          {loading && <Loader2 size={14} className="animate-spin" />}
          {confirmLabel}
        </button>
      </div>
    </Popup>
  );
}

// ── Shared styles ─────────────────────────────────────────────────────────────
const SOFT = "min-h-[42px] rounded-xl px-3.5 text-sm font-bold bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-60";
const PRIMARY = "min-h-[42px] rounded-xl px-3.5 text-sm font-bold text-white flex items-center justify-center gap-2 disabled:opacity-60";
const INPUT = "w-full min-h-[42px] rounded-xl px-3.5 text-sm bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white placeholder-gray-400 outline-none focus:ring-2 focus:ring-indigo-500";
const BOX = "rounded-xl p-3 bg-gray-100 dark:bg-gray-700/40";
const SMALL = "flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg text-xs font-bold bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200";

// Bottom sheet on phones, centred on larger screens
function Popup({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4" onClick={onClose}>
      <div role="dialog" onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 space-y-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl">
        {children}
      </div>
    </div>
  );
}

// ── Section label ─────────────────────────────────────────────────────────────
function Section({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <div className="flex items-center gap-2 mb-1.5">
        <span className="text-indigo-500 dark:text-indigo-400 flex">{icon}</span>
        <span className="text-xs font-bold text-gray-500 dark:text-gray-400">{label}</span>
      </div>
      <div className="text-sm text-gray-800 dark:text-gray-200 leading-relaxed break-words">{children}</div>
    </div>
  );
}

// ── Build plain-text copy of the full sermon ────────────────────────────────
function buildCopyText(item: SermonDraft): string {
  const lines: string[] = [];
  const sep = (label: string) => `\n${"-".repeat(40)}\n${label.toUpperCase()}\n${"-".repeat(40)}`;

  lines.push(`${item.title || "Untitled Sermon"}`);
  if (item.subtitle) lines.push(item.subtitle);
  if (item.scheduledDate) lines.push(`Date: ${new Date(item.scheduledDate + "T00:00:00").toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}`);
  if (item.serviceType) lines.push(`Service: ${item.serviceType}`);
  if (item.submittedByName) lines.push(`Preacher: ${item.submittedByName}`);

  const scriptures = item.scriptures?.filter(s => s.text) ?? [];
  if (scriptures.length > 0) {
    lines.push(sep("Main Scripture(s)"));
    scriptures.forEach(s => lines.push(`• ${s.text}`));
  } else if (item.mainVerse) {
    lines.push(sep("Main Scripture"));
    lines.push(item.mainVerse);
  }

  if (item.introduction) { lines.push(sep("Introduction")); lines.push(item.introduction); }
  if (item.mainPassage)  { lines.push(sep("Main Passage / Outline")); lines.push(item.mainPassage); }

  const kps = item.keyPoints?.filter(k => k.heading || k.body) ?? [];
  if (kps.length > 0) {
    lines.push(sep(item.keyPointsTitle || "Key Points"));
    kps.forEach((kp, i) => {
      if (kp.heading) lines.push(`${i + 1}. ${kp.heading}`);
      const kpScriptures = kp.scriptures?.filter(s => s.text).map(s => s.text).join(" | ");
      if (kpScriptures) lines.push(`   Scripture: ${kpScriptures}`);
      if (kp.body) lines.push(`   ${kp.body}`);
      lines.push("");
    });
  }

  if (item.freeNotes)     { lines.push(sep("Notes")); lines.push(item.freeNotes); }
  if (item.application)  { lines.push(sep("Application")); lines.push(item.application); }
  if (item.closingPrayer){ lines.push(sep("Closing Prayer")); lines.push(item.closingPrayer); }

  const verses = item.collectedVerses?.filter(v => v.ref && v.text) ?? [];
  if (verses.length > 0) {
    lines.push(sep(`Collected Verses (${verses.length})`));
    verses.forEach(v => lines.push(`[${v.ref} ${v.translation}] ${v.text}`));
  }

  return lines.join("\n").trim();
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function DesignRequestsView({ currentUserId, currentUserName, currentUserPhoto = "", isAdmin, onToast, pendingDraftId, onPendingDraftHandled, onStatusChanged }: Props) {
  const [items, setItems] = useState<SermonDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [showShare, setShowShare] = useState(false);
  const [tab, setTab] = useState<"pending" | "in_design" | "design_done">("pending");
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const { userRole } = useAuth();
  // Same roles that could create preacher links before
  const canShare = userRole === "admin" || userRole === "audio_tech" || userRole === "qa_specialist";
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoGlowing, setInfoGlowing] = useState(() => !localStorage.getItem("wf_design_requests_info_seen"));
  const [showTrash, setShowTrash] = useState(false);
  const [completeModalItem, setCompleteModalItem] = useState<SermonDraft | null>(null);
  const [completeLinkInput, setCompleteLinkInput] = useState("");
  const [editingLinkItem, setEditingLinkItem] = useState<SermonDraft | null>(null);
  const [editingLinkValue, setEditingLinkValue] = useState("");
  const [savingLink, setSavingLink] = useState(false);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  // View mode: list | grid2
  const [viewMode, setViewMode] = useState<"list" | "grid2">(() =>
    (localStorage.getItem("wf_design_view") as "list" | "grid2") || "grid2"
  );
  // Bulk select & delete
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());
  const [deleteModal, setDeleteModal] = useState<{ open: boolean; ids: string[]; isBulk: boolean; title: string } | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // ── Confirm modal state ───────────────────────────────────────────────────
  const [confirmState, setConfirmState] = useState<{
    open: boolean; title: string; message: string; detail?: string;
    confirmLabel: string; confirmColor: string;
    onConfirm: () => void; loading: boolean;
  }>({ open: false, title: "", message: "", confirmLabel: "Confirm", confirmColor: "#ef4444", onConfirm: () => {}, loading: false });
  const showConfirm = (opts: Omit<typeof confirmState, "open" | "loading">) =>
    setConfirmState({ ...opts, open: true, loading: false });
  const closeConfirm = () => setConfirmState(s => ({ ...s, open: false }));
  const setConfirmLoading = (v: boolean) => setConfirmState(s => ({ ...s, loading: v }));

  // ── View mode persist ─────────────────────────────────────────────────────
  const setView = (m: "list" | "grid2") => {
    setViewMode(m);
    localStorage.setItem("wf_design_view", m);
    setSelectedIds(new Set());
  };

  // ── Delete handlers ───────────────────────────────────────────────────────
  const openDeleteModal = (ids: string[], isBulk = false) => {
    const title = isBulk
      ? `Delete ${ids.length} sermon request${ids.length > 1 ? "s" : ""}?`
      : `Delete this request?`;
    setDeleteModal({ open: true, ids, isBulk, title });
  };

  const handleDeleteConfirm = async () => {
    if (!deleteModal) return;
    const { ids } = deleteModal;
    const isPermanent = showTrash;
    setDeleteLoading(true);
    try {
      if (ids.length === 1) {
        const res = await fetch(`/api/preaching-drafts/${ids[0]}${isPermanent ? "?permanent=true" : ""}`, { method: "DELETE" });
        if (!res.ok) throw new Error();
      } else {
        const res = await fetch("/api/preaching-drafts", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids, permanent: isPermanent }),
        });
        if (!res.ok) throw new Error();
      }
      if (isPermanent) {
        setItems(prev => prev.filter(d => !ids.includes(d.id)));
      } else {
        const nowIso = new Date().toISOString();
        setItems(prev => prev.map(d => ids.includes(d.id) ? { ...d, deletedAt: nowIso } : d));
      }
      setSelectedIds(new Set());
      setDeleteModal(null);
      onToast?.(
        "success",
        isPermanent
          ? (ids.length > 1 ? `${ids.length} requests permanently deleted` : "Request permanently deleted")
          : (ids.length > 1 ? `${ids.length} requests moved to Trash` : "Request moved to Trash")
      );
    } catch {
      onToast?.("error", "Delete failed. Please try again.");
    }
    setDeleteLoading(false);
    setDeletingIds(new Set());
  };

  const handleRestore = async (item: SermonDraft) => {
    try {
      const res = await fetch(`/api/preaching-drafts/${item.id}/restore`, { method: "PATCH" });
      if (!res.ok) throw new Error();
      setItems(prev => prev.map(d => {
        if (d.id !== item.id) return d;
        const copy = { ...d };
        delete copy.deletedAt;
        return copy;
      }));
      onToast?.("success", `"${item.title || "Request"}" restored from Trash`);
    } catch {
      onToast?.("error", "Failed to restore item.");
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === shownItems.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(shownItems.map(i => i.id)));
  };

  const fetchItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/preaching-drafts/submitted?includeTrashed=1");
      if (res.ok) {
        const data = await res.json();
        setItems(Array.isArray(data) ? data : []);
      }
    } catch { /* silent */ }
    setLoading(false);
  }, []);

  useEffect(() => { fetchItems(); }, [fetchItems]);

  // Deep-link: auto-expand + flash the target card from a notification click
  useEffect(() => {
    if (!pendingDraftId || loading) return;
    // If items are already loaded, scroll & highlight immediately
    if (items.length > 0) {
      setExpandedId(pendingDraftId);
      setHighlightedId(pendingDraftId);
      setTimeout(() => {
        const el = cardRefs.current[pendingDraftId];
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 100);
      // Flash for 2.5s then clear
      setTimeout(() => setHighlightedId(null), 2500);
      onPendingDraftHandled?.();
    }
  }, [pendingDraftId, items, loading, onPendingDraftHandled]);

  // ── Volunteer to design ───────────────────────────────────────────────────
  const handleClaim = (item: SermonDraft) => {
    showConfirm({
      title: "Volunteer to Design",
      message: `You're taking responsibility for designing the slides for "${item.title || "this sermon"}".`,
      detail: "Others will see that you're on it. Only you can mark it as done.",
      confirmLabel: "Yes, I'll design it!",
      confirmColor: "rgba(139,92,246,1)",
      onConfirm: async () => {
        setConfirmLoading(true);
        setClaimingId(item.id);
        try {
          const res = await fetch(`/api/preaching-drafts/${item.id}/claim`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              designerId: currentUserId,
              designerName: currentUserName,
              designerPhoto: currentUserPhoto,
            }),
          });
          if (res.status === 409) {
            const data = await res.json();
            onToast?.("info", `${data.existingDesigner || "Someone"} already claimed this!`);
            // Refresh so we see the updated state
            fetchItems();
          } else if (!res.ok) {
            throw new Error();
          } else {
            // Optimistically update local state
            setItems(prev => prev.map(d => d.id === item.id ? {
              ...d,
              designStatus: "in_design",
              designerId: currentUserId,
              designerName: currentUserName,
              designerPhoto: currentUserPhoto,
              designClaimedAt: new Date().toISOString(),
            } : d));
            onToast?.("success", `You're now designing "${item.title || "this sermon"}"!`);
          }
        } catch {
          onToast?.("error", "Could not claim. Please try again.");
        }
        setClaimingId(null);
        closeConfirm();
      },
    });
  };

  // ── Mark slides as done (opens modal with optional Canva/design link) ─────
  const handleComplete = (item: SermonDraft) => {
    setCompleteModalItem(item);
    setCompleteLinkInput(item.designLink || "");
  };

  const submitComplete = async () => {
    if (!completeModalItem) return;
    const item = completeModalItem;
    const trimmedLink = completeLinkInput.trim();
    setCompletingId(item.id);
    try {
      const res = await fetch(`/api/preaching-drafts/${item.id}/complete`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          designerId: currentUserId,
          designerName: currentUserName,
          designerPhoto: currentUserPhoto,
          designLink: trimmedLink,
        }),
      });
      if (!res.ok) throw new Error();
      setItems(prev => prev.map(d => d.id === item.id ? {
        ...d,
        designStatus: "design_done",
        designCompletedAt: new Date().toISOString(),
        ...(trimmedLink ? { designLink: trimmedLink } : {}),
      } : d));
      setCompleteModalItem(null);
      onStatusChanged?.();
      onToast?.("success", "Slides marked as done! The preacher has been notified 🎉");
    } catch {
      onToast?.("error", "Could not mark as done. Please try again.");
    }
    setCompletingId(null);
  };

  const submitEditLink = async () => {
    if (!editingLinkItem) return;
    const trimmedLink = editingLinkValue.trim();
    setSavingLink(true);
    try {
      const res = await fetch(`/api/preaching-drafts/${editingLinkItem.id}/design-link`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ designLink: trimmedLink }),
      });
      if (!res.ok) throw new Error();
      setItems(prev => prev.map(d => d.id === editingLinkItem.id ? { ...d, designLink: trimmedLink } : d));
      setEditingLinkItem(null);
      onToast?.("success", trimmedLink ? "Design link saved!" : "Design link removed.");
    } catch {
      onToast?.("error", "Failed to save design link.");
    }
    setSavingLink(false);
  };

  useEffect(() => {
    const target = highlightedId ? items.find(d => d.id === highlightedId) : undefined;
    if (!target) return;
    setShowTrash(!!target.deletedAt);
    if (!target.deletedAt) setTab(target.designStatus === "in_design" || target.designStatus === "design_done" ? target.designStatus : "pending");
    setTimeout(() => cardRefs.current[target.id]?.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
  }, [highlightedId]);

  const activeItems = items.filter(d => !d.deletedAt);
  const trashedItems = items.filter(d => !!d.deletedAt);

  const isMyDesign = (item: SermonDraft) =>
    item.designStatus === "in_design" && item.designerId === currentUserId;

  const statusOf = (item: SermonDraft) =>
    item.designStatus === "in_design" || item.designStatus === "design_done" ? item.designStatus : "pending";
  const shownItems = showTrash ? trashedItems : activeItems.filter(d => statusOf(d) === tab);
  const toggleTrash = () => { setShowTrash(t => !t); setSelectedIds(new Set()); setSelectMode(false); setMenuOpen(false); };

  return (
    <>
    <div className="wf-page-bg flex flex-col h-full overflow-hidden" style={{ minHeight: 0 }}>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="w-full max-w-5xl mx-auto px-3 sm:px-5 py-4 pb-24">

          {/* ── Top row ── */}
          <div className="flex items-center gap-2 mb-3">
            {showTrash ? (
              <>
                <button onClick={toggleTrash} className={`${SOFT} shrink-0`}>Back</button>
                <h2 className="flex-1 min-w-0 text-base font-bold text-gray-900 dark:text-white">Deleted items ({trashedItems.length})</h2>
              </>
            ) : canShare ? (
              <button onClick={() => setShowShare(true)}
                className="flex-1 sm:flex-none sm:ml-auto min-h-[44px] px-5 flex items-center justify-center gap-2 rounded-2xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white">
                <Link2 size={15} /> Share with preacher
              </button>
            ) : <span className="flex-1" />}
            <div className="relative shrink-0">
              <button onClick={() => setMenuOpen(v => !v)} aria-label="More" aria-expanded={menuOpen}
                className="relative w-11 h-11 flex items-center justify-center rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 text-xl font-extrabold leading-none">
                ⋯
                {infoGlowing && <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-indigo-500" />}
              </button>
              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 top-full mt-2 z-50 w-56 p-1 rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-xl">
                    {([
                      [viewMode === "grid2" ? "Show as one column" : "Show as two columns", () => setView(viewMode === "grid2" ? "list" : "grid2")],
                      ["Select requests", () => setSelectMode(true)],
                      [showTrash ? "Back to requests" : `Deleted items (${trashedItems.length})`, toggleTrash],
                      ["Refresh", () => fetchItems()],
                      ["How it works", () => { setInfoOpen(true); if (infoGlowing) { localStorage.setItem("wf_design_requests_info_seen", "1"); setInfoGlowing(false); } }],
                    ] as [string, () => void][]).map(([label, run]) => (
                      <button key={label} onClick={() => { setMenuOpen(false); run(); }}
                        className="w-full text-left px-3 py-2.5 rounded-xl text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700">
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
          {showShare && (
            <PreacherShareModal currentUserId={currentUserId} currentUserName={currentUserName} onClose={() => setShowShare(false)} onToast={onToast} />
          )}

          {/* ── Status tabs ── */}
          {!showTrash && (
            <div className="grid grid-cols-3 gap-1 p-1 mb-3 rounded-2xl bg-gray-100 dark:bg-gray-700/60" role="group" aria-label="Status">
              {([["pending", "Waiting"], ["in_design", "In design"], ["design_done", "Done"]] as const).map(([value, label]) => (
                <button key={value} onClick={() => { setTab(value); setSelectedIds(new Set()); }} aria-pressed={tab === value}
                  className={`min-h-[40px] rounded-xl text-[13px] font-bold ${tab === value ? "bg-indigo-600 text-white" : "text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"}`}>
                  {label} ({activeItems.filter(d => statusOf(d) === value).length})
                </button>
              ))}
            </div>
          )}

          {/* ── Selection bar ── */}
          {selectMode && (
            <div className="flex flex-wrap items-center gap-2 mb-3 p-2 rounded-2xl bg-indigo-50 dark:bg-indigo-900/30">
              <button onClick={toggleSelectAll} className={SOFT}>{shownItems.length > 0 && selectedIds.size === shownItems.length ? "Deselect all" : "Select all"}</button>
              <span className="text-xs font-bold text-gray-600 dark:text-gray-300">{selectedIds.size} selected</span>
              <span className="flex-1" />
              <button onClick={() => openDeleteModal(Array.from(selectedIds), true)} disabled={!selectedIds.size} className={`${PRIMARY} bg-red-600 hover:bg-red-700`}>
                <Trash2 size={14} /> Delete
              </button>
              <button onClick={() => { setSelectMode(false); setSelectedIds(new Set()); }} className={SOFT}>Cancel</button>
            </div>
          )}

          {/* ── Requests ── */}
          {loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map(i => <div key={i} className="h-28 rounded-2xl animate-pulse bg-gray-200 dark:bg-gray-800" />)}
            </div>
          ) : shownItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 dark:border-gray-700 px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">
              {showTrash ? "Nothing has been deleted. Deleted requests stay here for 7 days."
                : tab === "pending" ? "No requests are waiting. When a preacher sends one, it appears here."
                : tab === "in_design" ? "Nothing is being designed right now."
                : "No finished slides yet."}
            </div>
          ) : (
            <div className={`grid gap-2.5 items-start grid-cols-1 ${viewMode === "grid2" ? "md:grid-cols-2" : ""}`}>
              {shownItems.map(item => {
                const isSelected = selectedIds.has(item.id);
                const isExpanded = expandedId === item.id;
                const scriptureText = item.scriptures?.[0]?.text || item.mainVerse || "";
                const isMine = isMyDesign(item);
                const status = statusOf(item);
                const canEditLink = status === "design_done" && (isAdmin || item.designerId === currentUserId) && !showTrash;
                const date = item.scheduledDate ? new Date(item.scheduledDate + "T00:00:00") : null;
                const designer = item.designerName ? ` · ${item.designerName.split(" ")[0]}` : "";
                return (
                  <div key={item.id} data-request ref={el => { cardRefs.current[item.id] = el; }}
                    className={`min-w-0 rounded-2xl p-3.5 bg-white dark:bg-gray-800/90 border transition-shadow ${
                      highlightedId === item.id ? "border-amber-400 ring-2 ring-amber-400/40"
                        : isSelected ? "border-indigo-500 ring-2 ring-indigo-500/30" : "border-gray-200 dark:border-gray-700/60"
                    }`}>
                    <div className="flex items-start gap-3">
                      {selectMode && (
                        <button onClick={() => toggleSelect(item.id)} role="checkbox" aria-checked={isSelected} aria-label={`Select ${item.title || "request"}`}
                          className="shrink-0 mt-3 text-indigo-600 dark:text-indigo-400">
                          {isSelected ? <CheckSquare size={22} /> : <Square size={22} />}
                        </button>
                      )}
                      <span className="w-11 min-h-[52px] shrink-0 rounded-xl flex flex-col items-center justify-center leading-tight bg-gray-100 dark:bg-gray-700/60">
                        {date ? (
                          <>
                            <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400">{date.toLocaleDateString("en", { month: "short" })}</span>
                            <span className="text-xl font-extrabold text-gray-900 dark:text-white">{date.getDate()}</span>
                          </>
                        ) : <CalendarDays size={18} className="text-gray-400" aria-label="No date" />}
                      </span>
                      <div className="flex-1 min-w-0">
                        <h3 className="text-[15px] font-bold break-words text-gray-900 dark:text-white">{item.title || "Untitled Sermon"}</h3>
                        {item.subtitle && <p className="text-[13px] break-words text-gray-600 dark:text-gray-300">{item.subtitle}</p>}
                        <p className="text-[13px] break-words text-gray-500 dark:text-gray-400">{[item.submittedByName, item.serviceType].filter(Boolean).join(" · ")}</p>
                        <p className="text-xs text-gray-400 dark:text-gray-500">
                          Sent {timeAgo(item.submittedAt)}{(item.submissionVersion ?? 1) > 1 ? ` · latest version (v${item.submissionVersion})` : ""}
                        </p>
                        {scriptureText && (
                          <p className="mt-1 text-xs italic line-clamp-2 text-indigo-600 dark:text-indigo-300">
                            {scriptureText}{(item.scriptures?.length ?? 0) > 1 ? ` +${item.scriptures!.length - 1}` : ""}
                          </p>
                        )}
                      </div>
                    </div>

                    {(status !== "pending" || showTrash) && (
                      <div className="flex flex-wrap items-center gap-2 mt-2.5">
                        {status !== "pending" && (
                          <span title={item.designClaimedAt ? `Claimed ${timeAgo(item.designClaimedAt)}` : undefined}
                            className={`px-2.5 py-1 rounded-full text-xs font-bold ${status === "design_done"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"
                              : "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200"}`}>
                            {status === "design_done" ? "Slides done" : "In design"}{designer}
                          </span>
                        )}
                        {showTrash && item.deletedAt && (
                          <span className="text-xs font-bold text-red-600 dark:text-red-400">
                            Deletes forever in {Math.max(1, 7 - Math.floor((Date.now() - new Date(item.deletedAt).getTime()) / 86400000))}d
                          </span>
                        )}
                        {canEditLink && !item.designLink && (
                          <button onClick={() => { setEditingLinkItem(item); setEditingLinkValue(""); }} className="text-xs font-bold text-indigo-600 dark:text-indigo-300 min-h-[28px]">
                            + Add Canva / design link
                          </button>
                        )}
                      </div>
                    )}

                    {item.designLink && !showTrash && (
                      <div className="flex gap-2 mt-2.5">
                        <a href={item.designLink.startsWith("http") ? item.designLink : `https://${item.designLink}`} target="_blank" rel="noopener noreferrer"
                          className={`${SOFT} flex-1 flex items-center justify-center gap-2`}>
                          <ExternalLink size={14} /> Open design link
                        </a>
                        {canEditLink && (
                          <button onClick={() => { setEditingLinkItem(item); setEditingLinkValue(item.designLink || ""); }} className={SOFT}>Edit link</button>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 mt-2.5">
                      <button onClick={() => setExpandedId(isExpanded ? null : item.id)} aria-expanded={isExpanded}
                        className={`${SOFT} ${status !== "pending" && !isMine && !showTrash ? "flex-1" : ""}`}>
                        {isExpanded ? "Hide" : "Preview"}
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(buildCopyText(item));
                            setCopiedId(item.id);
                            setTimeout(() => setCopiedId(id => id === item.id ? null : id), 2000);
                            onToast?.("success", "Sermon copied to clipboard!");
                          } catch {
                            onToast?.("error", "Could not copy. Please try again.");
                          }
                        }}
                        title="Copy sermon content" aria-label="Copy sermon content" className={`${SOFT} flex items-center`}>
                        {copiedId === item.id ? <Check size={16} /> : <Copy size={16} />}
                      </button>
                      {showTrash ? (
                        <>
                          <button onClick={() => handleRestore(item)} className={`${PRIMARY} flex-1 bg-indigo-600 hover:bg-indigo-700`}><RotateCcw size={14} /> Restore</button>
                          <button onClick={() => openDeleteModal([item.id], false)} className={`${SOFT} !text-red-600 dark:!text-red-400`}>Delete forever</button>
                        </>
                      ) : status === "pending" ? (
                        <button onClick={() => handleClaim(item)} disabled={claimingId === item.id} className={`${PRIMARY} flex-1 bg-indigo-600 hover:bg-indigo-700`}>
                          {claimingId === item.id && <Loader2 size={15} className="animate-spin" />} I'll design this
                        </button>
                      ) : isMine ? (
                        <button onClick={() => handleComplete(item)} disabled={completingId === item.id} className={`${PRIMARY} flex-1 bg-emerald-600 hover:bg-emerald-700`}>
                          {completingId === item.id ? <Loader2 size={15} className="animate-spin" /> : <CheckCheck size={15} />} Mark as done
                        </button>
                      ) : null}
                    </div>

                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">

                      {/* ── External submission content ── */}
                      {item.isExternal && (
                        <ExternalSubmissionPanel item={item} onToast={onToast} />
                      )}

                      {/* All scriptures */}
                      {!item.isExternal && (item.scriptures?.length ?? 0) > 1 && (
                    <Section icon={<BookOpen size={13} />} label="Main Scriptures">
                      <ul className="space-y-1">
                        {item.scriptures.map((s, i) => (
                          <li key={s.id || i} className="flex items-start gap-2">
                            <span className="shrink-0 font-bold text-indigo-500">•</span>
                            <span>{s.text}</span>
                          </li>
                        ))}
                      </ul>
                    </Section>
                  )}

                  {item.introduction && (
                    <Section icon={<PenLine size={13} />} label="Introduction">
                      <p className="whitespace-pre-wrap">{item.introduction}</p>
                    </Section>
                  )}

                  {item.mainPassage && (
                    <Section icon={<BookMarked size={13} />} label="Main Passage / Outline">
                      <p className="whitespace-pre-wrap">{item.mainPassage}</p>
                    </Section>
                  )}

                  {(item.keyPoints?.length ?? 0) > 0 && (
                    <Section icon={<Lightbulb size={13} />} label={item.keyPointsTitle || "Key Points"}>
                      <div className="space-y-3">
                        {item.keyPoints.map((kp, idx) => (
                          <div key={kp.id || idx}
                            className={BOX}>
                            {kp.heading && (
                              <p className="font-bold mb-1 text-[13px] text-gray-900 dark:text-white">
                                {idx + 1}. {kp.heading}
                              </p>
                            )}
                            {(kp.scriptures?.length ?? 0) > 0 && kp.scriptures[0]?.text && (
                              <p className="mb-1 text-xs italic text-indigo-600 dark:text-indigo-300">
                                {kp.scriptures.map(s => s.text).filter(Boolean).join(" • ")}
                              </p>
                            )}
                            {kp.body && (
                              <p className="whitespace-pre-wrap text-xs text-gray-600 dark:text-gray-300">{kp.body}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </Section>
                  )}

                  {item.freeNotes && (
                    <Section icon={<FileText size={13} />} label="Notes">
                      <p className="whitespace-pre-wrap">{item.freeNotes}</p>
                    </Section>
                  )}

                  {item.application && (
                    <Section icon={<Heart size={13} />} label="Application">
                      <p className="whitespace-pre-wrap">{item.application}</p>
                    </Section>
                  )}

                  {item.closingPrayer && (
                    <Section icon={<BookOpen size={13} />} label="Closing Prayer">
                      <p className="whitespace-pre-wrap">{item.closingPrayer}</p>
                    </Section>
                  )}

                  {(item.collectedVerses?.length ?? 0) > 0 && (
                    <Section icon={<BookMarked size={13} />} label={`Collected Verses (${item.collectedVerses!.length})`}>
                      <div className="space-y-2">
                        {item.collectedVerses!.map((v, i) => (
                          <div key={i} className={BOX}>
                            <div className="flex items-center gap-1.5 mb-0.5">
                              <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-300">{v.ref}</span>
                              <span className="text-[10px] font-semibold text-gray-500">·</span>
                              <span className="text-[10px] font-semibold text-gray-500">{v.translation}</span>
                            </div>
                            <p className="text-xs text-gray-700 dark:text-gray-300">{v.text}</p>
                          </div>
                        ))}
                      </div>
                    </Section>
                  )}
                        {!showTrash && (
                          <button onClick={() => openDeleteModal([item.id])} className={`${SOFT} w-full mt-1 flex items-center justify-center gap-2 !text-red-600 dark:!text-red-400`}>
                            <Trash2 size={14} /> Delete request
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>

    {/* ── Confirm Modal ── */}
    <ConfirmModal
      open={confirmState.open}
      title={confirmState.title}
      message={confirmState.message}
      detail={confirmState.detail}
      confirmLabel={confirmState.confirmLabel}
      confirmColor={confirmState.confirmColor}
      loading={confirmState.loading}
      onConfirm={confirmState.onConfirm}
      onCancel={closeConfirm}
    />

    {/* ── Delete ── */}
    {deleteModal?.open && (
      <Popup onClose={() => !deleteLoading && setDeleteModal(null)}>
        <div>
          <p className="text-[17px] font-bold text-gray-900 dark:text-white">{deleteModal.title}</p>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
            {showTrash
              ? "This removes it permanently. This cannot be undone."
              : "It moves to Deleted items, where you can restore it for 7 days."}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setDeleteModal(null)} disabled={deleteLoading} className={`${SOFT} flex-1`}>Cancel</button>
          <button onClick={handleDeleteConfirm} disabled={deleteLoading} className={`${PRIMARY} flex-1 bg-red-600 hover:bg-red-700`}>
            {deleteLoading && <Loader2 size={15} className="animate-spin" />}
            {deleteLoading ? "Deleting…" : deleteModal.isBulk ? `Delete ${deleteModal.ids.length}` : "Delete"}
          </button>
        </div>
      </Popup>
    )}

    {/* ── Mark as done, with an optional design link ── */}
    {completeModalItem && (
      <Popup onClose={() => !completingId && setCompleteModalItem(null)}>
        <div>
          <p className="text-[17px] font-bold text-gray-900 dark:text-white">Mark slides as done</p>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">Confirm slides for &ldquo;{completeModalItem.title || "this sermon"}&rdquo; are ready.</p>
        </div>
        <label className="block text-xs font-bold text-gray-500 dark:text-gray-400">
          Design link (optional, for example Canva)
          <input type="url" value={completeLinkInput} onChange={e => setCompleteLinkInput(e.target.value)} placeholder="https://www.canva.com/design/..." className={`${INPUT} mt-1.5 font-normal`} />
        </label>
        <div className="flex gap-2">
          <button onClick={() => setCompleteModalItem(null)} disabled={!!completingId} className={`${SOFT} flex-1`}>Cancel</button>
          <button onClick={submitComplete} disabled={!!completingId} className={`${PRIMARY} flex-1 bg-emerald-600 hover:bg-emerald-700`}>
            {completingId ? <Loader2 size={14} className="animate-spin" /> : <CheckCheck size={14} />} Slides are done
          </button>
        </div>
      </Popup>
    )}

    {/* ── Edit design link ── */}
    {editingLinkItem && (
      <Popup onClose={() => !savingLink && setEditingLinkItem(null)}>
        <p className="text-[17px] font-bold text-gray-900 dark:text-white">Design link</p>
        <input type="url" aria-label="Design link" value={editingLinkValue} onChange={e => setEditingLinkValue(e.target.value)} placeholder="https://www.canva.com/design/..." className={INPUT} />
        <div className="flex gap-2">
          <button onClick={() => setEditingLinkItem(null)} disabled={savingLink} className={`${SOFT} flex-1`}>Cancel</button>
          <button onClick={submitEditLink} disabled={savingLink} className={`${PRIMARY} flex-1 bg-indigo-600 hover:bg-indigo-700`}>
            {savingLink && <Loader2 size={14} className="animate-spin" />} Save link
          </button>
        </div>
      </Popup>
    )}

    {/* ── Design Requests Info Modal ── */}
    {infoOpen && (
      <DesignRequestsInfoModal onClose={() => setInfoOpen(false)} />
    )}
    </>
  );
}


// ── External Submission Panel ─────────────────────────────────────────────────
function ExternalSubmissionPanel({ item, onToast }: { item: SermonDraft; onToast?: (type: "success" | "error" | "info", message: string) => void }) {
  const [ocrText, setOcrText] = useState<string | null>(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedNotes, setCopiedNotes] = useState(false);

  const isImage = item.externalFileType?.startsWith("image/") ||
    (item.externalFileName && /\.(jpg|jpeg|png|gif|webp|bmp)$/i.test(item.externalFileName));

  const handleOcr = async () => {
    if (!item.externalFileUrl) return;
    setOcrLoading(true);
    setOcrText(null);
    try {
      // Call /api/ocr-preaching — server-side fetch that bypasses CORS and the Netlify 6MB payload limit
      const res = await fetch("/api/ocr-preaching", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl: item.externalFileUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "OCR failed");
      setOcrText(data.text || "(No text found)");
      onToast?.("success", "Image converted to text successfully!");
    } catch (e: any) {
      onToast?.("error", e.message || "OCR failed");
    } finally {
      setOcrLoading(false);
    }
  };

  const copyText = async (text: string, setFlag: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setFlag(true);
      setTimeout(() => setFlag(false), 2000);
    } catch {
      onToast?.("error", "Could not copy");
    }
  };

  const label = "text-xs font-bold text-gray-500 dark:text-gray-400";
  return (
    <div className="flex flex-col gap-2.5 mb-3">
      {item.externalNotes && (
        <div className={BOX}>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className={label}>Sermon notes</span>
            <button onClick={() => copyText(item.externalNotes!, setCopiedNotes)} className={SMALL}>
              {copiedNotes ? <Check size={12} /> : <Copy size={12} />} {copiedNotes ? "Copied!" : "Copy"}
            </button>
          </div>
          <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words text-gray-800 dark:text-gray-200">{item.externalNotes}</p>
        </div>
      )}

      {item.externalLink && (
        <div className={BOX}>
          <p className={label}>Reference link</p>
          <p className="text-xs truncate mb-2 text-indigo-600 dark:text-indigo-300">{item.externalLink}</p>
          <div className="flex gap-2">
            <button onClick={() => copyText(item.externalLink!, setCopiedLink)} className={SMALL}>
              {copiedLink ? <Check size={12} /> : <Copy size={12} />} {copiedLink ? "Copied!" : "Copy"}
            </button>
            <a href={item.externalLink} target="_blank" rel="noopener noreferrer" className={SMALL}><ExternalLink size={12} /> Open</a>
          </div>
        </div>
      )}

      {item.externalFileUrl && (
        <div className={BOX}>
          <p className={label}>Attached file</p>
          <p className="text-xs truncate mb-2 text-gray-800 dark:text-gray-200">{item.externalFileName || "attachment"}</p>
          {isImage && <img src={item.externalFileUrl} alt="Attached" className="w-full max-h-72 object-cover rounded-lg mb-2" />}
          <div className="flex flex-wrap gap-2">
            <a href={item.externalFileUrl} download={item.externalFileName || "attachment"} target="_blank" rel="noopener noreferrer" className={SMALL}>
              <Download size={12} /> Download
            </a>
            {isImage && (
              <button onClick={handleOcr} disabled={ocrLoading} className={`${SMALL} disabled:opacity-60`}>
                {ocrLoading ? <Loader2 size={12} className="animate-spin" /> : <ScanText size={12} />}
                {ocrLoading ? "Converting image to text…" : "Convert image to text"}
              </button>
            )}
          </div>
          {ocrText && (
            <div className="mt-2 p-3 rounded-lg bg-white dark:bg-gray-800">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className={label}>Extracted text</span>
                <button onClick={() => { navigator.clipboard.writeText(ocrText).then(() => onToast?.("success", "OCR text copied!")).catch(() => {}); }} className={SMALL}>
                  <Copy size={12} /> Copy
                </button>
              </div>
              <p className="text-xs leading-relaxed whitespace-pre-wrap max-h-72 overflow-y-auto text-gray-800 dark:text-gray-200">{ocrText}</p>
            </div>
          )}
        </div>
      )}

      {!item.externalNotes && !item.externalLink && !item.externalFileUrl && (
        <p className="py-3 text-center text-[13px] text-gray-500 dark:text-gray-400">No content was attached to this request.</p>
      )}
    </div>
  );
}


function DesignRequestsInfoModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<"about" | "workflow" | "integration">("about");
  const tabs = [
    { id: "about" as const, label: "About", emoji: "🎨" },
    { id: "workflow" as const, label: "Your Workflow", emoji: "⚡" },
    { id: "integration" as const, label: "Preacher Link", emoji: "🔗" },
  ];
  const content = {
    about: {
      title: "Design Requests — Your Sermon-to-Slide Pipeline",
      description: "Design Requests is the exclusive workspace for Admin and Audio/Tech team members. It receives sermons that preachers send through your shared link and helps you prepare beautiful slides and presentations.",
      color: "var(--wf-at3)",
      items: [
        { icon: "🔒", text: "This module is only visible to Admin and Audio/Tech roles — other team members cannot access it." },
        { icon: "📥", text: "Sermons submitted by the preacher appear here automatically — no manual uploading required." },
        { icon: "✋", text: "Click 'I'll design this' to volunteer for a sermon. First-come, first-served — the team is notified instantly." },
        { icon: "🎨", text: "Once you volunteer, the card shows 'Design in Progress' with your name. Others can see it's taken." },
        { icon: "✅", text: "When slides are done, click 'Done!' to let the team know." },
      ],
    },
    workflow: {
      title: "How to Use Design Requests",
      description: "Step-by-step guide for your Audio/Tech workflow when a new sermon arrives.",
      color: "#34d399",
      items: [
        { icon: "🔔", text: "When a preacher sends a sermon through your link, it appears immediately in this queue. Check here before Sunday service preparation." },
        { icon: "👁️", text: "Click 'View full sermon' to expand and read the complete outline — including all key points and scriptures." },
        { icon: "✋", text: "Click 'I'll design this' to claim the sermon. You'll be the designated designer and others can see it is taken." },
        { icon: "🎨", text: "Paste the outline into Canva, PowerPoint, or any tool to start building your slides based on the preacher's structure." },
        { icon: "✅", text: "Once slides are done, click 'Done!' — the team can see the slides are ready." },
      ],
    },
    integration: {
      title: "Sharing a link with the preacher",
      description: "Preachers send their message from a web page. They don't need an account.",
      color: "var(--wf-at)",
      items: [
        { icon: "🔗", text: "Admin and Audio/Tech members press 'Share with preacher' to create and copy a link." },
        { icon: "💬", text: "Send it through Messenger or any chat app." },
        { icon: "📤", text: "The preacher fills in the form, and it appears in this list." },
        { icon: "🛡️", text: "Revoke a link when it should no longer accept submissions." },
      ],
    },
  };
  const c = content[tab];
  return (
    <div className="fixed inset-0 z-[600] flex items-center justify-center bg-black/75 backdrop-blur-sm px-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg bg-[#0f0f1c] rounded-2xl border border-white/10 shadow-2xl overflow-hidden flex flex-col" style={{ maxHeight: "90vh", boxShadow: "0 0 0 1px rgba(var(--wf-c3),0.2), 0 32px 80px rgba(0,0,0,0.7)" }}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-white/8 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: "linear-gradient(135deg, rgba(var(--wf-c1),0.25), rgba(var(--wf-c2),0.2))", border: "1px solid rgba(var(--wf-c3),0.35)" }}>
              <Palette size={20} style={{ color: "var(--wf-at3)" }} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">How Design Requests Works</h2>
              <p className="text-[11px]" style={{ color: "rgba(255,255,255,0.35)" }}>Audio/Tech & Admin guide</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-xl transition-colors" style={{ color: "rgba(255,255,255,0.4)" }}>
            <X size={16} />
          </button>
        </div>
        {/* Tabs */}
        <div className="flex gap-1 px-5 pt-4 pb-0 shrink-0 border-b border-white/6">
          {tabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-bold transition-all border-b-2 -mb-px ${tab === t.id ? "text-violet-400 border-violet-500" : "text-gray-500 border-transparent hover:text-gray-300"}`}>
              <span>{t.emoji}</span>{t.label}
            </button>
          ))}
        </div>
        {/* Content */}
        <div className="overflow-y-auto px-5 py-5 space-y-3 flex-1" style={{ scrollbarWidth: "thin", scrollbarColor: "#374151 transparent" }}>
          <div className="p-3 rounded-xl border" style={{ background: `${c.color}10`, borderColor: `${c.color}25` }}>
            <h3 className="text-sm font-bold text-white mb-1">{c.title}</h3>
            <p className="text-xs leading-relaxed" style={{ color: "rgba(255,255,255,0.5)" }}>{c.description}</p>
          </div>
          <div className="space-y-2">
            {c.items.map((item, i) => (
              <div key={i} className="flex items-start gap-3 p-3 rounded-xl border" style={{ background: "rgba(255,255,255,0.03)", borderColor: "rgba(255,255,255,0.06)" }}>
                <span className="text-base leading-none mt-0.5 shrink-0">{item.icon}</span>
                <p className="text-xs leading-relaxed" style={{ color: "rgba(255,255,255,0.65)" }}>{item.text}</p>
              </div>
            ))}
          </div>
        </div>
        {/* Footer */}
        <div className="px-5 py-4 border-t border-white/8 shrink-0">
          <button onClick={onClose} className="w-full py-2.5 rounded-xl text-sm font-bold text-white transition-all active:scale-95" style={{ background: "var(--wf-c1-grd)" }}>
            Got it, ready to design!
          </button>
        </div>
      </div>
    </div>
  );
}
