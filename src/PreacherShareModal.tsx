import React, { useCallback, useEffect, useState } from "react";
import { CalendarDays, Link2, Loader2, X } from "lucide-react";
import DatePicker from "./DatePicker";

const SERVICE_OPTIONS = ["Sunday Service", "Midweek Service", "Prayer Meeting", "Special Service", "Camp / Retreat", "Other"];

interface ShareLink { id: string; serviceType?: string; scheduledDate?: string; instructions?: string }

interface Props {
  currentUserId: string;
  currentUserName: string;
  onClose: () => void;
  onToast?: (type: "success" | "error" | "info", message: string) => void;
}

const FIELD = "w-full min-h-[42px] rounded-xl px-3 py-2 text-sm bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white placeholder-gray-400 outline-none focus:ring-2 focus:ring-indigo-500";
const LABEL = "block text-xs font-bold text-gray-500 dark:text-gray-400 mt-3 mb-1.5";

const linkUrl = (id: string) => `${window.location.origin}/preach-request/${id}`;

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older iOS Safari, and browsers that refuse to copy after a network wait
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

export default function PreacherShareModal({ currentUserId, currentUserName, onClose, onToast }: Props) {
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [serviceType, setServiceType] = useState("");
  const [date, setDate] = useState("");
  const [instructions, setInstructions] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/preaching-shares?userId=${currentUserId}`);
      if (!res.ok) throw new Error();
      setLinks(await res.json());
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
    setLoading(false);
  }, [currentUserId]);

  useEffect(() => { load(); }, [load]);

  const copy = async (id: string) => {
    if (await copyText(linkUrl(id))) onToast?.("success", "Link copied. Paste it in Messenger.");
    else onToast?.("error", `Couldn't copy. The link is ${linkUrl(id)}`);
  };

  const create = async () => {
    if (!currentUserId || creating) return;
    setCreating(true);
    try {
      const res = await fetch("/api/preaching-shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          createdBy: currentUserId,
          // API requires a non-empty name, so users without a display name can still share
          createdByName: currentUserName?.trim() || "WorshipFlow Team",
          serviceType,
          scheduledDate: date,
          instructions,
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error);
      const { shareId } = await res.json();
      setServiceType(""); setDate(""); setInstructions(""); setShowDetails(false);
      await copy(shareId);
      await load();
    } catch (e: any) {
      onToast?.("error", e?.message || "Couldn't create the link. Please try again.");
    }
    setCreating(false);
  };

  const revoke = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/preaching-shares/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setLinks(prev => prev.filter(l => l.id !== id));
      onToast?.("success", "Link revoked.");
    } catch {
      onToast?.("error", "Couldn't revoke the link. Please try again.");
    }
    setBusyId(null);
    setConfirmId(null);
  };

  return (
    <div className="fixed inset-0 z-[700] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4" onClick={onClose}>
      <div role="dialog" aria-label="Share with preacher" onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-[440px] max-h-[92dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl">
        <div className="shrink-0 flex items-center gap-3 px-4 py-4 border-b border-gray-200 dark:border-gray-700">
          <span className="w-12 h-12 shrink-0 rounded-2xl bg-indigo-600 text-white flex items-center justify-center"><Link2 size={20} /></span>
          <div className="flex-1 min-w-0">
            <h3 className="text-[17px] font-bold leading-tight text-gray-900 dark:text-white">Share with preacher</h3>
            <p className="text-[13px] text-gray-500 dark:text-gray-400">No login needed for them</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-9 h-9 flex items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300"><X size={17} /></button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5">
          <button onClick={create} disabled={creating}
            className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-2xl text-[15px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60">
            {creating && <Loader2 size={16} className="animate-spin" />} Create and copy link
          </button>
          <button onClick={() => setShowDetails(v => !v)} aria-expanded={showDetails}
            className="w-full min-h-[44px] mt-2 rounded-xl text-sm font-bold border border-dashed border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white">
            {showDetails ? "Hide details" : "Add service, date or instructions"}
          </button>
          {showDetails && (
            <div>
              <label className={LABEL} htmlFor="share-service">Service</label>
              <select id="share-service" className={FIELD} value={serviceType} onChange={e => setServiceType(e.target.value)}>
                <option value="">None / Unspecified</option>
                {SERVICE_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <span className={LABEL}>Date</span>
              <DatePicker value={date} onChange={setDate} ariaLabel="Date" icon={<CalendarDays size={16} />} />
              <label className={LABEL} htmlFor="share-notes">Instructions</label>
              <textarea id="share-notes" className={`${FIELD} min-h-[72px] resize-y`} value={instructions} onChange={e => setInstructions(e.target.value)}
                placeholder="e.g. Please submit before Friday night with your outline." />
            </div>
          )}

          <h4 className="text-[13px] font-bold text-gray-900 dark:text-white mt-4 mb-2">My links</h4>
          {loading ? (
            <div className="flex justify-center py-5"><Loader2 size={20} className="animate-spin text-indigo-500" /></div>
          ) : loadFailed ? (
            <p className="py-4 text-center text-sm text-gray-500 dark:text-gray-400">Couldn't load your links. <button onClick={load} className="font-bold text-indigo-500">Try again</button></p>
          ) : links.length === 0 ? (
            <p className="py-4 text-center text-sm text-gray-500 dark:text-gray-400">No links yet.</p>
          ) : (
            <div className="space-y-2">
              {links.map(l => (
                <div key={l.id} data-link className="p-3 rounded-2xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700">
                  <p className="text-sm font-bold text-gray-900 dark:text-white">
                    {l.serviceType || "Any service"}
                    {l.scheduledDate ? `, ${new Date(l.scheduledDate + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` : ""}
                  </p>
                  {l.instructions && <p className="mt-0.5 text-xs break-words line-clamp-2 text-gray-500 dark:text-gray-400">{l.instructions}</p>}
                  {confirmId === l.id ? (
                    <div className="mt-2.5">
                      <p className="text-xs font-bold text-red-600 dark:text-red-400 mb-2">Revoke this link? Preachers won't be able to submit with it.</p>
                      <div className="flex gap-2">
                        <button onClick={() => setConfirmId(null)} className="flex-1 min-h-[38px] rounded-xl text-[13px] font-bold bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200">Keep it</button>
                        <button onClick={() => revoke(l.id)} disabled={busyId === l.id} className="flex-1 min-h-[38px] rounded-xl text-[13px] font-bold bg-red-600 hover:bg-red-700 text-white disabled:opacity-60">
                          {busyId === l.id ? "Revoking…" : "Yes, revoke"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2 mt-2.5">
                      <button onClick={() => copy(l.id)} className="flex-1 min-h-[38px] rounded-xl text-[13px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white">Copy link</button>
                      <a href={linkUrl(l.id)} target="_blank" rel="noopener noreferrer" className="min-h-[38px] px-3 flex items-center rounded-xl text-[13px] font-bold bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200">Open</a>
                      <button onClick={() => setConfirmId(l.id)} className="min-h-[38px] px-3 rounded-xl text-[13px] font-bold bg-gray-200 dark:bg-gray-700 text-red-600 dark:text-red-400">Revoke</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
