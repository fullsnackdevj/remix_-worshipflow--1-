/**
 * TeamTemplatesModal
 * Lets leaders create, edit, and delete "Team Templates" — saved musician
 * lineups that can be applied to any event in one click from the event form.
 *
 * Firestore path: team_templates/<id>
 */

import React, { useState, useEffect, useCallback } from "react";
import { activeOnly } from "./activeMembers";
import { db } from "./firebase";
import {
  collection, getDocs, addDoc, updateDoc, deleteDoc, doc, orderBy, query,
} from "firebase/firestore";
import { ScheduleMember, Member } from "./types";
import {
  X, Check, ChevronDown, Loader2,
} from "lucide-react";
import { inChurch } from "./church";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface TeamTemplate {
  id: string;
  name: string;
  musicians: ScheduleMember[];
  createdAt: number;
  updatedAt: number;
}

interface Props {
  onClose: () => void;
  allMembers: Member[];
  onToast: (msg: string, type?: "success" | "error") => void;
}

const INSTRUMENTALIST_ROLES = [
  "Drummer", "Bassist", "Rhythm Guitar", "Lead Guitar", "Keys / Pianist",
];

// ── Component ─────────────────────────────────────────────────────────────────

export default function TeamTemplatesModal({ onClose, allMembers, onToast }: Props) {
  const [templates, setTemplates] = useState<TeamTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"list" | "form">("list");
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form state
  const [formName, setFormName] = useState("");
  const [formMusicians, setFormMusicians] = useState<ScheduleMember[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  // Role picker for multi-role members
  const [pendingRolePick, setPendingRolePick] = useState<{ m: Member; roles: string[] } | null>(null);

  // ── Fetch ──────────────────────────────────────────────────────────────────

  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const q = query(collection(db, inChurch("team_templates")), orderBy("createdAt", "desc"));
      const snap = await getDocs(q);
      setTemplates(snap.docs.map(d => ({ id: d.id, ...d.data() } as TeamTemplate)));
    } catch (err: any) {
      console.error("[TeamTemplates] Fetch failed:", err?.code, err?.message);
      // Don't toast on load error — it's silently fine if collection doesn't exist yet
    } finally {
      setLoading(false);
    }
  }, []); // eslint-disable-line

  useEffect(() => { fetchTemplates(); }, [fetchTemplates]);

  // Lock background scroll while modal is open — use overscrollBehavior instead
  // of overflow:hidden so inner scrollable containers still work on iOS.
  useEffect(() => {
    document.body.setAttribute("data-modal-open", "1");
    document.body.style.overscrollBehavior = "none";
    const mainEl = document.querySelector("main") as HTMLElement | null;
    if (mainEl) mainEl.style.overscrollBehavior = "none";
    return () => {
      document.body.removeAttribute("data-modal-open");
      document.body.style.overscrollBehavior = "";
      if (mainEl) mainEl.style.overscrollBehavior = "";
    };
  }, []);

  // ── Form helpers ───────────────────────────────────────────────────────────

  const openCreate = () => {
    setFormName("");
    setFormMusicians([]);
    setMemberSearch("");
    setPendingRolePick(null);
    setEditingId(null);
    setView("form");
  };

  const openEdit = (t: TeamTemplate) => {
    setFormName(t.name);
    setFormMusicians([...t.musicians]);
    setMemberSearch("");
    setPendingRolePick(null);
    setEditingId(t.id);
    setView("form");
  };

  const cancelForm = () => {
    setView("list");
    setEditingId(null);
    setPendingRolePick(null);
  };

  // ── Save ───────────────────────────────────────────────────────────────────

  const handleSave = async () => {
    if (!formName.trim()) { onToast("Template name is required.", "error"); return; }
    if (formMusicians.length === 0) { onToast("Add at least one musician.", "error"); return; }
    setSaving(true);

    // Sanitize: Firestore rejects undefined AND local blob/data-URL photos
    // Only keep real remote URLs (https://...) — local blob/data URLs cause invalid-argument
    const safePhoto = (raw: string | undefined | null) => {
      if (!raw) return "";
      if (raw.startsWith("blob:") || raw.startsWith("data:")) return "";
      return raw;
    };

    const sanitizedMusicians = formMusicians.map(mu => ({
      memberId: mu.memberId,
      name: mu.name,
      role: mu.role,
      photo: safePhoto(mu.photo),
    }));

    console.log("[TeamTemplates] Saving:", formName.trim(), sanitizedMusicians);

    try {
      if (editingId) {
        await updateDoc(doc(db, inChurch("team_templates"), editingId), {
          name: formName.trim(),
          musicians: sanitizedMusicians,
          updatedAt: Date.now(),
        });
        onToast(`"${formName.trim()}" updated!`, "success");
      } else {
        await addDoc(collection(db, inChurch("team_templates")), {
          name: formName.trim(),
          musicians: sanitizedMusicians,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
        onToast(`"${formName.trim()}" created!`, "success");
      }
      setView("list");
      setEditingId(null);
      fetchTemplates().catch(console.error);
    } catch (err: any) {
      console.error("[TeamTemplates] Save failed:", err?.code, err?.message, err);
      const detail = err?.code ? ` (${err.code})` : "";
      onToast(`Could not save template${detail}. Try again.`, "error");
    } finally {
      setSaving(false);
    }
  };

  // ── Delete ─────────────────────────────────────────────────────────────────

  const handleDelete = async (t: TeamTemplate) => {
    setDeleting(t.id);
    setConfirmDeleteId(null);
    try {
      await deleteDoc(doc(db, inChurch("team_templates"), t.id));
      setTemplates(prev => prev.filter(x => x.id !== t.id));
      onToast(`"${t.name}" deleted.`, "success");
    } catch (err: any) {
      console.error("[TeamTemplates] Delete failed:", err?.code, err?.message, err);
      onToast("Could not delete template.", "error");
    } finally {
      setDeleting(null);
    }
  };

  // ── Musician list: everyone who plays, plus anyone already in the template ──

  const instrumentRolesOf = (m: Member) =>
    (((m as any).roles || []) as string[]).filter(r => INSTRUMENTALIST_ROLES.includes(r));

  const matches = (name: string) =>
    !memberSearch.trim() || name.toLowerCase().includes(memberSearch.toLowerCase());

  const players = activeOnly(allMembers).filter(m => instrumentRolesOf(m).length > 0);
  // Saved musicians who are no longer in that list must still be removable
  const others = formMusicians.filter(mu => !players.some(m => m.id === mu.memberId));
  const rows = [
    ...others.map(mu => ({ id: mu.memberId, name: mu.name, photo: mu.photo || "", roles: [] as string[] })),
    ...players.map(m => ({ id: m.id, name: m.name, photo: m.photo || "", roles: instrumentRolesOf(m) })),
  ].filter(r => matches(r.name));

  const photoOf = (mu: ScheduleMember) => mu.photo || allMembers.find(m => m.id === mu.memberId)?.photo || "";
  const face = (name: string, photo: string) => photo
    ? <img src={photo} alt="" className="w-9 h-9 shrink-0 rounded-full object-cover" />
    : <span className="w-9 h-9 shrink-0 rounded-full bg-indigo-600 text-white text-sm font-extrabold flex items-center justify-center">{(name || "?")[0].toUpperCase()}</span>;
  const count = (n: number) => `${n} musician${n !== 1 ? "s" : ""}`;

  const addMusician = (memberId: string, name: string, photo: string, role: string) => {
    setFormMusicians(prev => [...prev, { memberId, name, photo, role }]);
    setPendingRolePick(null);
  };

  const SOFT = "min-h-[40px] px-4 rounded-xl text-[13px] font-bold bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200 disabled:opacity-50";
  const INPUT = "mt-1.5 w-full min-h-[44px] rounded-xl px-3.5 text-sm font-normal bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white placeholder-gray-400 outline-none focus:ring-2 focus:ring-indigo-500";
  const LABEL = "block text-[13px] font-bold text-gray-900 dark:text-white";
  const target = templates.find(t => t.id === confirmDeleteId);

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="fixed inset-0 z-[700] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4">
      <div role="dialog" aria-label="Team templates"
        className="relative w-full sm:max-w-md max-h-[94dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl">
        <div className="shrink-0 flex items-center gap-3 px-5 pt-4 pb-3">
          <h2 className="flex-1 text-xl font-extrabold text-gray-900 dark:text-white">
            {view === "list" ? "Team templates" : editingId ? "Edit template" : "New template"}
          </h2>
          <button onClick={onClose} aria-label="Close" className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-2" style={{ overscrollBehavior: "contain" }}>
          {view === "list" && (
            loading ? (
              <div className="flex justify-center py-12"><Loader2 size={24} className="animate-spin text-indigo-500" /></div>
            ) : templates.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-gray-300 dark:border-gray-700 px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                No templates yet. Make one to add your musicians to an event in one tap.
              </div>
            ) : (
              <div className="space-y-2.5">
                {templates.map(t => {
                  const open = openId === t.id;
                  return (
                    <div key={t.id} className="rounded-2xl px-3.5 py-3 border border-gray-200 dark:border-gray-700">
                      <button onClick={() => setOpenId(open ? null : t.id)} aria-expanded={open} className="w-full flex items-center gap-2 text-left">
                        <span className="flex-1 min-w-0">
                          <span className="block text-base font-bold break-words text-gray-900 dark:text-white">{t.name}</span>
                          <span className="block text-[13px] text-gray-500 dark:text-gray-400">{count(t.musicians.length)}</span>
                        </span>
                        <ChevronDown size={18} className={`shrink-0 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} />
                      </button>
                      {open && (
                        <>
                          <ul className="mt-2.5 divide-y divide-gray-200 dark:divide-gray-700 border-y border-gray-200 dark:border-gray-700">
                            {t.musicians.map((mu, i) => (
                              <li key={i} className="flex items-center gap-2.5 py-2">
                                {face(mu.name, photoOf(mu))}
                                <span className="flex-1 min-w-0 truncate text-sm font-bold text-gray-900 dark:text-white">{mu.name}</span>
                                <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{mu.role}</span>
                              </li>
                            ))}
                          </ul>
                          <div className="flex gap-2 mt-2.5">
                            <button onClick={() => openEdit(t)} className={SOFT}>Edit</button>
                            <button onClick={() => setConfirmDeleteId(t.id)} disabled={deleting === t.id} className={`${SOFT} !text-red-600 dark:!text-red-400`}>
                              {deleting === t.id ? "Deleting…" : "Delete"}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}

          {view === "form" && (
            <div className="space-y-3">
              <label className={LABEL}>Template name
                <input type="text" value={formName} onChange={e => setFormName(e.target.value)} placeholder="e.g. Sunday team" className={INPUT} />
              </label>
              <p className="text-[13px] font-bold text-gray-500 dark:text-gray-400" aria-live="polite">{count(formMusicians.length)} chosen</p>
              <label className={LABEL}>Add musicians
                <input type="text" value={memberSearch} onChange={e => setMemberSearch(e.target.value)} placeholder="Search musicians" className={INPUT} />
              </label>
              <div>
                {rows.map(r => {
                  const chosen = formMusicians.find(mu => mu.memberId === r.id);
                  const picking = !chosen && pendingRolePick?.m.id === r.id;
                  return (
                    <div key={r.id}>
                      <button type="button" aria-pressed={!!chosen}
                        onClick={() => {
                          if (chosen) setFormMusicians(prev => prev.filter(mu => mu.memberId !== r.id));
                          else if (r.roles.length <= 1) addMusician(r.id, r.name, r.photo, r.roles[0] || "Musician");
                          else setPendingRolePick(picking ? null : { m: allMembers.find(m => m.id === r.id)!, roles: r.roles });
                        }}
                        className={`w-full flex items-center gap-3 px-2 py-2 rounded-xl text-left ${chosen || picking ? "bg-indigo-50 dark:bg-indigo-900/30" : "hover:bg-gray-50 dark:hover:bg-gray-700/50"}`}>
                        {face(r.name, chosen ? photoOf(chosen) : r.photo)}
                        <span className="flex-1 min-w-0">
                          <span className="block truncate text-sm font-bold text-gray-900 dark:text-white">{r.name}</span>
                          <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{chosen ? chosen.role : r.roles.join(", ")}</span>
                        </span>
                        <span className={`w-6 h-6 shrink-0 rounded-lg border-2 flex items-center justify-center ${chosen ? "bg-indigo-600 border-indigo-600 text-white" : "border-gray-300 dark:border-gray-600"}`}>
                          {chosen && <Check size={14} strokeWidth={3} />}
                        </span>
                      </button>
                      {picking && (
                        <div className="flex flex-wrap gap-2 pl-14 py-2">
                          {r.roles.map(role => (
                            <button key={role} type="button" onClick={() => addMusician(r.id, r.name, r.photo, role)} className={`${SOFT} !rounded-full`}>{role}</button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {rows.length === 0 && (
                  <p className="py-3 text-[13px] text-gray-500 dark:text-gray-400">
                    {memberSearch.trim() ? "No matches found." : "No members have an instrument role yet."}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="shrink-0 flex gap-2 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {view === "list" ? (
            <button onClick={openCreate} className="flex-1 min-h-[46px] rounded-2xl text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700">New template</button>
          ) : (
            <>
              <button onClick={cancelForm} disabled={saving} className="min-h-[46px] px-5 rounded-2xl text-sm font-bold bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200">Cancel</button>
              <button onClick={handleSave} disabled={saving} className="flex-1 min-h-[46px] flex items-center justify-center gap-2 rounded-2xl text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60">
                {saving && <Loader2 size={15} className="animate-spin" />}
                {saving ? "Saving…" : "Save template"}
              </button>
            </>
          )}
        </div>

        {target && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/60 p-5" onClick={() => setConfirmDeleteId(null)}>
            <div role="alertdialog" aria-label="Delete template" onClick={e => e.stopPropagation()} className="w-full max-w-xs rounded-2xl p-5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl">
              <p className="text-[17px] font-bold text-gray-900 dark:text-white">Delete this template?</p>
              <p className="mt-1 mb-4 text-sm break-words text-gray-600 dark:text-gray-300">&ldquo;{target.name}&rdquo; will be removed. This cannot be undone.</p>
              <div className="flex gap-2">
                <button onClick={() => setConfirmDeleteId(null)} className={`${SOFT} flex-1`}>Cancel</button>
                <button onClick={() => handleDelete(target)} className="flex-1 min-h-[40px] rounded-xl text-[13px] font-bold text-white bg-red-600 hover:bg-red-700">Delete</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
