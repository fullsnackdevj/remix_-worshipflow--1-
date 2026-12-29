import { ensureOk } from "./ensureOk";
import React, { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { gsap } from "gsap";
import DatePicker from "./DatePicker";
import AutoTextarea from "./AutoTextarea";
import { Member } from "./types";
import { STATUS_CONFIG, ROLE_CATEGORIES, getRoleStyle } from "./constants";
import {
  Camera, Trash2, X, Phone, Mail, Search, ImagePlus, AlertTriangle,
  Check, Save, Edit, UserPlus, Users, Loader2, Cake, ChevronRight, Eye, Pencil, ArrowLeft,
} from "lucide-react";

export interface MembersViewProps {
  allMembers: Member[];
  setAllMembers: React.Dispatch<React.SetStateAction<Member[]>>;
  isLoadingMembers: boolean;
  setIsLoadingMembers: React.Dispatch<React.SetStateAction<boolean>>;
  isAdmin: boolean;
  isLeader: boolean;
  canWriteMembers: boolean;
  canAddMember: boolean;
  canEditMember: (member: any) => boolean;
  canDeleteMember: boolean;
  myMemberProfile: Member | null;
  user: any;
  showToast: (type: string, msg: string) => void;
  showConfirm: (config: any) => void;
  closeConfirm: () => void;
}

const initials = (name: string) => {
  const p = (name || "").trim().split(/\s+/);
  return p.length >= 2 ? (p[0][0] + p[p.length - 1][0]).toUpperCase() : (p[0]?.[0] ?? "?").toUpperCase();
};

const fmtDate = (iso: string) => {
  if (!iso) return "";
  try { return new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }); }
  catch { return iso; }
};

const FILTER_TABS = ["All", "Active", "On Leave", "Inactive"] as const;

const MEMBER_CARD = "bg-white dark:bg-gray-800/90 rounded-2xl border border-gray-200 dark:border-gray-700/60 shadow-[0_2px_12px_rgba(0,0,0,0.06)] dark:shadow-[0_4px_20px_-2px_rgba(0,0,0,0.35)]";
const MEMBER_ACTION = "flex-1 min-h-[46px] flex items-center justify-center gap-2 text-sm font-semibold text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors";

const FIELD_LABEL = "block text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1";
const BTN_QUIET = "flex-1 sm:flex-none sm:min-w-[110px] min-h-[46px] rounded-xl text-sm font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors";
const BTN_MAIN = "flex-1 sm:flex-none sm:min-w-[150px] min-h-[46px] flex items-center justify-center gap-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors";

// ── Reusable Section Card ────────────────────────────────────────────────────
function SectionCard({ label, children, right }: { label: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className={`${MEMBER_CARD} p-4`}>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-gray-900 dark:text-white">{label}</h3>
        {right}
      </div>
      {children}
    </div>
  );
}

export default function MembersView({
  allMembers, setAllMembers, isLoadingMembers, setIsLoadingMembers,
  isAdmin, isLeader, canWriteMembers, canAddMember, canEditMember, canDeleteMember,
  myMemberProfile, user, showToast, showConfirm, closeConfirm,
}: MembersViewProps) {

  const [view, setView] = useState<"list" | "detail" | "form">("list");
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [filterTab, setFilterTab] = useState<typeof FILTER_TABS[number]>("All");
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [editStep, setEditStep] = useState<1 | 2>(1);
  const formRef = useRef<HTMLDivElement>(null);

  const [fFirstName, setFFirstName] = useState("");
  const [fMI, setFMI] = useState("");
  const [fLastName, setFLastName] = useState("");
  const [fPhone, setFPhone] = useState("");
  const [fEmail, setFEmail] = useState("");
  const [fPhoto, setFPhoto] = useState<string>("");
  const [fRoles, setFRoles] = useState<string[]>([]);
  const [fBirthdate, setFBirthdate] = useState("");
  const [fNotes, setFNotes] = useState("");

  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [cameraError, setCameraError] = useState("");

  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // ── Cache ──────────────────────────────────────────────────────────────────
  const CACHE_KEY = "wf_members_cache";
  const CACHE_TTL = 20 * 60 * 1000;
  const readCache = (): any[] | null => {
    try { const r = localStorage.getItem(CACHE_KEY); if (!r) return null; const { members, ts } = JSON.parse(r); return Date.now() - ts > CACHE_TTL ? null : members; } catch { return null; }
  };
  const writeCache = (m: any[]) => { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ members: m, ts: Date.now() })); } catch {} };
  const clearCache = () => { try { localStorage.removeItem(CACHE_KEY); } catch {} };

  const fetchMembers = useCallback(async ({ background = false } = {}) => {
    if (!background) {
      const c = readCache();
      if (c) { setAllMembers(c); setIsLoadingMembers(false); fetchMembers({ background: true }); return; }
      setIsLoadingMembers(true);
    }
    try {
      const res = await fetch("/api/members");
      const data = await res.json();
      const members = Array.isArray(data) ? data : [];
      setAllMembers(members); writeCache(members);
    } catch { showToast("error", "Failed to load members."); if (!background) setAllMembers([]); }
    finally { if (!background) setIsLoadingMembers(false); }
  }, []);

  const [activeLeaves, setActiveLeaves] = useState<any[]>([]);

  const fetchActiveLeaves = async () => {
    try {
      const d = new Date();
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const today = `${yyyy}-${mm}-${dd}`;
      
      const res = await fetch("/api/leaves");
      const data = await res.json();
      const leaves = Array.isArray(data) ? data : [];
      const onLeave = leaves.filter(l => l.status === "approved" && l.startDate <= today && l.endDate >= today);
      setActiveLeaves(onLeave);
    } catch (err) {
      console.error("Failed to fetch leaves for status calculation", err);
    }
  };

  const getMemberStatus = useCallback((memberId: string) => {
    const member = allMembers.find(m => m.id === memberId);
    if (member) {
      const n = member.name.toLowerCase();
      if (n.includes("ricknel") || n.includes("angelica")) return "inactive";
    }
    return activeLeaves.some(l => l.memberId === memberId) ? "on-leave" : "active";
  }, [activeLeaves, allMembers]);

  const getMemberLeave = useCallback((memberId: string) => {
    return activeLeaves.find(l => l.memberId === memberId);
  }, [activeLeaves]);

  useEffect(() => {
    if (allMembers.length > 0) { setIsLoadingMembers(false); fetchMembers({ background: true }); }
    else fetchMembers();
    fetchActiveLeaves();
    const t = setTimeout(() => setIsLoadingMembers(false), 10_000);
    return () => clearTimeout(t);
  }, []);

  const filtered = useMemo(() => {
    let list = allMembers;
    if (filterTab !== "All") {
      const map: Record<string, string> = { "Active": "active", "On Leave": "on-leave", "Inactive": "inactive" };
      list = list.filter(m => getMemberStatus(m.id) === map[filterTab]);
    }
    if (!searchQ.trim()) return list;
    const q = searchQ.toLowerCase();
    return list.filter(m =>
      m.name?.toLowerCase().includes(q) || m.phone?.toLowerCase().includes(q) ||
      m.roles?.some(r => r.toLowerCase().includes(q))
    );
  }, [allMembers, searchQ, filterTab, getMemberStatus]);

  const counts = useMemo(() => ({
    active: allMembers.filter(m => getMemberStatus(m.id) === "active").length,
    onLeave: allMembers.filter(m => getMemberStatus(m.id) === "on-leave").length,
  }), [allMembers, getMemberStatus]);

  // Cards ease in when the list is first shown
  const listRef = useRef<HTMLDivElement>(null);
  const hasMembers = allMembers.length > 0;
  useEffect(() => {
    const el = listRef.current;
    if (view !== "list" || !el || !hasMembers) return;
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.from(el.querySelectorAll("[data-member]"), { opacity: 0, y: 10, duration: 0.3, stagger: 0.025, ease: "power2.out", clearProps: "opacity,transform" });
    });
    return () => mm.revert();
  }, [view, hasMembers]);

  // ── Editor ─────────────────────────────────────────────────────────────────
  const openEditor = (member?: Member) => {
    setIsAddingNew(!member);
    if (member) {
      setSelectedMember(member);
      let fn = member.firstName || "", ln = member.lastName || "";
      if (!fn) {
        const p = (member.name || "").trim().split(/\s+/);
        fn = p[0] || "";
        ln = (p.length >= 3 && /^[A-Za-z]\.?$/.test(p[1]) ? p.slice(2) : p.slice(1)).join(" ");
      }
      setFFirstName(fn); setFMI(member.middleInitial || ""); setFLastName(ln);
      setFPhone(member.phone); setFEmail(member.email || ""); setFPhoto(member.photo || "");
      setFRoles(member.roles || []); setFBirthdate(member.birthdate || ""); setFNotes(member.notes || "");
    } else {
      setSelectedMember(null);
      setFFirstName(""); setFMI(""); setFLastName(""); setFPhone(""); setFEmail("");
      setFPhoto(""); setFRoles([]); setFBirthdate(""); setFNotes("");
    }
    setFormErrors({});
    setEditStep(1);
    setView("form");
  };

  const handleSave = async () => {
    if (isSaving) return;
    const errs: Record<string, string> = {};
    if (!fFirstName.trim()) errs.firstName = "Required";
    if (!fLastName.trim()) errs.lastName = "Required";
    if (!fPhone.trim()) errs.phone = "Required";
    if (!fEmail.trim()) errs.email = "Required";
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fEmail.trim())) errs.email = "Invalid email";
    if (!fBirthdate) errs.birthdate = "Required";
    if (Object.keys(errs).length) {
      // every required field is on step 1: go there and point at the first one
      setFormErrors(errs); setEditStep(1);
      setTimeout(() => {
        const bad = formRef.current?.querySelector<HTMLElement>("[data-invalid]");
        bad?.scrollIntoView({ block: "center" });
        bad?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
      });
      return;
    }
    setFormErrors({});

    const mi = fMI.trim().replace(/\.$/, '');
    const fullName = `${fFirstName.trim()}${mi ? " " + mi.toUpperCase() + "." : ""} ${fLastName.trim()}`;

    if (!selectedMember?.id) {
      const dup = allMembers.find(m => {
        const p = (m.name || "").trim().split(/\s+/);
        const mF = (p[0] || "").toLowerCase();
        const mL = (p.length >= 3 && /^[A-Za-z]\.?$/.test(p[1]) ? p.slice(2) : p.slice(1)).join(" ").toLowerCase();
        return mF === fFirstName.trim().toLowerCase() && mL === fLastName.trim().toLowerCase() && m.phone.replace(/\D/g, '') === fPhone.replace(/\D/g, '');
      });
      if (dup) { showToast("error", `"${dup.name}" already exists.`); return; }
    }

    const payload = {
      name: fullName, firstName: fFirstName.trim(), middleInitial: mi, lastName: fLastName.trim(),
      phone: fPhone, email: fEmail.trim().toLowerCase(), photo: fPhoto, roles: fRoles,
      birthdate: fBirthdate || undefined, notes: fNotes,
    };

    setIsSaving(true);
    try {
      const editId = selectedMember?.id;
      const res = editId
        ? await fetch(`/api/members/${editId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
        : await fetch("/api/members", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed"); }
      const rd = await res.json();
      setAllMembers(prev => {
        const updated = editId
          ? prev.map(m => m.id === editId ? { ...m, ...payload, name: rd.name ?? payload.name } : m)
          : [{ id: rd.id, name: rd.name ?? payload.name, phone: payload.phone, email: payload.email, photo: payload.photo, roles: payload.roles, notes: payload.notes } as Member, ...prev];
        writeCache(updated); return updated;
      });
      setView("list"); setSelectedMember(null);
      showToast("success", editId ? `"${payload.name}" updated!` : `"${payload.name}" added!`);
    } catch (e: any) { showToast("error", e.message || "Failed to save."); }
    finally { setIsSaving(false); }
  };

  const handleDelete = (id: string) => {
    const member = allMembers.find(m => m.id === id);
    showConfirm({
      title: "Remove Member", message: `Remove "${member?.name}"?`,
      detail: "This will permanently remove their profile.",
      confirmText: "Remove", confirmClass: "bg-red-500 hover:bg-red-600",
      onConfirm: async () => {
        setAllMembers(prev => { const u = prev.filter(m => m.id !== id); writeCache(u); return u; });
        setView("list"); setSelectedMember(null); closeConfirm();
        try { await fetch(`/api/members/${id}`, { method: "DELETE" }).then(ensureOk); showToast("success", `"${member?.name}" removed.`); }
        catch { showToast("error", "Failed. Restoring..."); clearCache(); fetchMembers(); }
      }
    });
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { showToast("error", "Photo must be under 2MB."); return; }
    setIsUploadingPhoto(true);
    const reader = new FileReader();
    reader.onload = () => { setFPhoto(reader.result as string); setIsUploadingPhoto(false); };
    reader.readAsDataURL(f);
    if (e.target) e.target.value = "";
  };

  const openCamera = async () => {
    setCameraError(""); setShowCamera(true);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      streamRef.current = s;
      setTimeout(() => { if (videoRef.current) { videoRef.current.srcObject = s; videoRef.current.play().catch(() => {}); } }, 120);
    } catch { setCameraError("Camera unavailable."); }
  };
  const closeCamera = () => { streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null; setShowCamera(false); setCameraError(""); };
  const snapPhoto = () => {
    const v = videoRef.current; if (!v) return;
    const c = document.createElement("canvas"); c.width = v.videoWidth || 640; c.height = v.videoHeight || 480;
    c.getContext("2d")?.drawImage(v, 0, 0); setFPhoto(c.toDataURL("image/jpeg", 0.92)); closeCamera();
  };

  const previewName = [fFirstName, fMI ? fMI.toUpperCase() + "." : "", fLastName].filter(Boolean).join(" ") || "New Member";

  // ── Input className helper ─────────────────────────────────────────────────
  const inp = (err?: string) =>
    `w-full min-h-[44px] px-3.5 text-sm rounded-xl border outline-none transition-colors text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-600 ${err
      ? "border-red-400 bg-red-50 dark:bg-red-900/10"
      : "border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 focus:border-indigo-500"
    }`;

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-5xl mx-auto">

      {/* ── Camera Modal ──────────────────────────────────────────────────── */}
      {showCamera && (
        <div className="fixed inset-0 z-[999] bg-black/90 flex justify-center" onClick={closeCamera}>
          <div className="flex flex-col h-[100dvh] w-full sm:max-w-lg bg-black text-white" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between pl-4 pr-2 py-2 shrink-0">
              <span className="text-sm font-bold flex items-center gap-2"><Camera size={17} /> Camera</span>
              <button onClick={closeCamera} aria-label="Close camera" className="w-11 h-11 flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"><X size={18} /></button>
            </div>
            {cameraError
              ? <div className="flex-1 flex flex-col items-center justify-center p-8 text-center"><p className="text-sm text-red-400 mb-4">{cameraError}</p><button onClick={closeCamera} className="px-5 min-h-[44px] bg-white/10 rounded-xl text-sm font-semibold">Close</button></div>
              : <>
                <div className="flex-1 min-h-0"><video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" /></div>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shrink-0">
                  <button onClick={closeCamera} className="justify-self-start px-3 min-h-[44px] text-sm font-semibold">Cancel</button>
                  <button onClick={snapPhoto} aria-label="Take photo" className="w-16 h-16 rounded-full bg-white border-[5px] border-indigo-500 active:scale-95 transition-transform" />
                </div>
              </>
            }
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          FORM VIEW
      ══════════════════════════════════════════════════════════════════════ */}
      {view === "form" && (
        <div ref={formRef} className="max-w-2xl mx-auto space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">{isAddingNew ? "Add Member" : "Edit Member"}</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{isAddingNew ? "Fill in the new member's information" : "Update profile details"}</p>
            </div>
            <button onClick={() => setView("list")} aria-label="Close" className="w-11 h-11 flex items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 shrink-0"><X size={18} /></button>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-gray-100 dark:bg-gray-800">
            {([[1, "1. About"], [2, "2. Roles and notes"]] as const).map(([n, label]) => (
              <button key={n} type="button" onClick={() => setEditStep(n)} aria-current={editStep === n ? "step" : undefined}
                className={`min-h-[40px] rounded-lg text-sm font-semibold transition-colors ${editStep === n ? "bg-indigo-600 text-white shadow-sm" : "text-gray-500 dark:text-gray-400"}`}>
                {label}
              </button>
            ))}
          </div>

          <input type="file" ref={photoInputRef} onChange={handlePhotoUpload} className="hidden" accept="image/*" />

          {editStep === 1 ? (
            <>
              {/* ── Photo ─────────────────────────────────────────────── */}
              <div className={`${MEMBER_CARD} flex items-center gap-4 p-4`}>
                <button type="button" onClick={openCamera} aria-label="Take a photo" className="relative shrink-0">
                  <span className="block w-24 h-24 rounded-full overflow-hidden bg-gradient-to-br from-indigo-500 to-indigo-700">
                    {fPhoto
                      ? <img src={fPhoto} alt="Preview" className="w-full h-full object-cover" />
                      : <span className="w-full h-full flex items-center justify-center text-2xl font-bold text-white select-none">{initials(previewName)}</span>
                    }
                  </span>
                  <span className="absolute right-0 bottom-0 w-9 h-9 rounded-full flex items-center justify-center bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-white shadow"><Camera size={16} /></span>
                  {isUploadingPhoto && <span className="absolute inset-0 rounded-full bg-black/60 flex items-center justify-center"><Loader2 size={20} className="text-white animate-spin" /></span>}
                </button>
                <div className="min-w-0">
                  <p className="text-base font-bold text-gray-900 dark:text-white leading-snug">{previewName}</p>
                  <div className="flex items-center gap-2 mt-2">
                    <button type="button" onClick={() => photoInputRef.current?.click()} className="flex items-center gap-2 px-3.5 min-h-[40px] rounded-xl text-sm font-semibold bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200">
                      <ImagePlus size={15} /> Gallery
                    </button>
                    {fPhoto && <button type="button" onClick={() => setFPhoto("")} aria-label="Remove photo" className="w-10 h-10 flex items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-500 hover:text-red-500">
                      <X size={15} />
                    </button>}
                  </div>
                </div>
              </div>

                <SectionCard label="Personal info">
                  <div className="space-y-4">
                    {/* Row 1: First Name + M.I. */}
                    <div className="flex gap-3">
                      <div className="flex-1 min-w-0" data-invalid={formErrors.firstName || undefined}>
                        <label className={FIELD_LABEL}>First Name <span className="text-red-500">*</span></label>
                        <input value={fFirstName} onChange={e => { setFFirstName(e.target.value); setFormErrors(p => ({ ...p, firstName: "" })); }} placeholder="Juan" className={inp(formErrors.firstName)} />
                        {formErrors.firstName && <p className="mt-1 text-xs text-red-500">{formErrors.firstName}</p>}
                      </div>
                      <div className="w-16 shrink-0">
                        <label className={FIELD_LABEL}>M.I.</label>
                        <input value={fMI} maxLength={2} onChange={e => setFMI(e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase())} placeholder="M"
                          className={`${inp()} !px-2 text-center uppercase tracking-widest`} />
                      </div>
                    </div>
                    {/* Row 2: Last Name */}
                    <div data-invalid={formErrors.lastName || undefined}>
                      <label className={FIELD_LABEL}>Last Name <span className="text-red-500">*</span></label>
                      <input value={fLastName} onChange={e => { setFLastName(e.target.value); setFormErrors(p => ({ ...p, lastName: "" })); }} placeholder="dela Cruz" className={inp(formErrors.lastName)} />
                      {formErrors.lastName && <p className="mt-1 text-xs text-red-500">{formErrors.lastName}</p>}
                    </div>
                    <div data-invalid={formErrors.birthdate || undefined}>
                      <label className={FIELD_LABEL}>Birthdate <span className="text-red-500">*</span></label>
                      <DatePicker value={fBirthdate} max={new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" })} onChange={v => { setFBirthdate(v); setFormErrors(p => ({ ...p, birthdate: "" })); }} error={!!formErrors.birthdate} placeholder="Select birthdate" />
                      {formErrors.birthdate && <p className="mt-1 text-xs text-red-500">{formErrors.birthdate}</p>}
                    </div>
                  </div>
                </SectionCard>

                <SectionCard label="Contact">
                  <div className="space-y-4">
                    <div data-invalid={formErrors.phone || undefined}>
                      <label className={FIELD_LABEL}>Phone Number <span className="text-red-500">*</span></label>
                      <div className="relative">
                        <Phone size={13} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                        <input type="tel" value={fPhone} onChange={e => { setFPhone(e.target.value); setFormErrors(p => ({ ...p, phone: "" })); }} placeholder="+63 912 345 6789" className={`${inp(formErrors.phone)} pl-9`} />
                      </div>
                      {formErrors.phone && <p className="mt-1 text-xs text-red-500">{formErrors.phone}</p>}
                    </div>
                    <div data-invalid={formErrors.email || undefined}>
                      <label className={FIELD_LABEL}>Email Address <span className="text-red-500">*</span></label>
                      <div className="relative">
                        <Mail size={13} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                        <input type="email" value={fEmail} onChange={e => { setFEmail(e.target.value); setFormErrors(p => ({ ...p, email: "" })); }} placeholder="member@gmail.com" className={`${inp(formErrors.email)} pl-9`} />
                      </div>
                      {formErrors.email
                        ? <p className="mt-1 text-xs text-red-500">{formErrors.email}</p>
                        : <p className="mt-2 text-xs text-amber-700 dark:text-amber-400 flex items-start gap-1.5 bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800/40 rounded-lg px-3 py-2 leading-relaxed">
                            <AlertTriangle size={11} className="shrink-0 mt-0.5" />
                            <span>Must match the email used to <strong>sign in to the app</strong> to link their account.</span>
                          </p>
                      }
                    </div>
                  </div>
                </SectionCard>

            </>
          ) : (
            <>
                <SectionCard
                  label="Roles"
                  right={fRoles.length > 0 ? <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/30 px-2 py-0.5 rounded-full">{fRoles.length} selected</span> : undefined}
                >
                  <div className="space-y-4">
                    {ROLE_CATEGORIES.map(cat => (
                      <div key={cat.label}>
                        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2">{cat.label}</p>
                        <div className="flex flex-wrap gap-2">
                          {cat.roles.map(role => {
                            const sel = fRoles.includes(role);
                            return (
                              <button key={role} type="button" aria-pressed={sel} onClick={() => setFRoles(p => p.includes(role) ? p.filter(r => r !== role) : [...p, role])}
                                className={`inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-full text-xs font-semibold border transition-colors ${sel
                                  ? `border-current ${cat.color}`
                                  : "border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:border-gray-400"
                                }`}>
                                {sel && <Check size={12} strokeWidth={3} />}
                                {role}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </SectionCard>

                <SectionCard label="Notes" right={<span className="text-xs text-gray-400">optional</span>}>
                  <AutoTextarea value={fNotes} onChange={e => setFNotes(e.target.value)} minRows={3}
                    className={`${inp()} py-3 resize-none`}
                    placeholder="Available weekends only, plays both keys and acoustic..." />
                </SectionCard>
            </>
          )}

          {/* ── Footer stays in view while scrolling ──────────────────── */}
          <div className="sticky bottom-0 z-10 flex justify-end gap-2.5 py-3 wf-page-bg">
            {editStep === 1 ? (
              <>
                <button type="button" onClick={() => setView("list")} className={BTN_QUIET}>Cancel</button>
                <button type="button" onClick={() => setEditStep(2)} className={BTN_MAIN}>Next</button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => setEditStep(1)} className={BTN_QUIET}>Back</button>
                <button type="button" onClick={handleSave} disabled={isSaving} className={BTN_MAIN}>
                  {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                  {isSaving ? "Saving…" : "Save Member"}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          DETAIL VIEW
      ══════════════════════════════════════════════════════════════════════ */}
      {view === "detail" && selectedMember && (() => {
        const status = getMemberStatus(selectedMember.id) as "active" | "on-leave" | "inactive";
        const leaveEnd: string | undefined = status === "on-leave" ? getMemberLeave(selectedMember.id)?.endDate : undefined;
        const [y, m, d] = leaveEnd ? leaveEnd.split("-") : [];
        const email: string | undefined = (selectedMember as any).email;
        const birthdate: string | undefined = (selectedMember as any).birthdate;
        const roles = selectedMember.roles || [];
        const info = (Icon: typeof Phone, label: string, value: string, href?: string) => {
          const inner = (
            <>
              <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300"><Icon size={17} /></span>
              <span className="flex-1 min-w-0">
                <span className="block text-xs text-gray-500 dark:text-gray-400">{label}</span>
                <span className="block text-sm font-semibold text-gray-900 dark:text-white truncate">{value}</span>
              </span>
            </>
          );
          return href
            ? <a href={href} className="flex items-center gap-3 min-h-[56px] hover:bg-gray-50 dark:hover:bg-gray-700/40 transition-colors px-4">{inner}<ChevronRight size={16} className="text-gray-400 shrink-0" /></a>
            : <div className="flex items-center gap-3 min-h-[56px] px-4">{inner}</div>;
        };
        return (
          <div className="max-w-2xl mx-auto space-y-3">
            {/* ── Top bar ───────────────────────────────────────────────── */}
            <div className="flex items-center gap-2">
              <button onClick={() => setView("list")} className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl text-sm font-semibold text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800">
                <ArrowLeft size={17} /> Back to team
              </button>
              <span className="flex-1" />
              {canEditMember(selectedMember) && (
                <button onClick={() => openEditor(selectedMember)} title="Edit" aria-label="Edit" className="flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] sm:px-4 rounded-xl text-sm font-semibold bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-100 hover:bg-gray-200 dark:hover:bg-gray-700">
                  <Pencil size={16} /> <span className="hidden sm:inline">Edit</span>
                </button>
              )}
              {canDeleteMember && (
                <button onClick={() => handleDelete(selectedMember.id)} title="Remove" aria-label="Remove" className="flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] sm:px-4 rounded-xl text-sm font-semibold text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20">
                  <Trash2 size={16} /> <span className="hidden sm:inline">Remove</span>
                </button>
              )}
            </div>

            {/* ── Name card ─────────────────────────────────────────────── */}
            <div className={`${MEMBER_CARD} flex items-center gap-4 p-4`}>
              <div className="w-[76px] h-[76px] rounded-full overflow-hidden shrink-0 bg-gradient-to-br from-indigo-500 to-indigo-700">
                {selectedMember.photo
                  ? <img src={selectedMember.photo} alt={selectedMember.name} className="w-full h-full object-cover" />
                  : <div className="w-full h-full flex items-center justify-center text-xl font-bold text-white select-none">{initials(selectedMember.name)}</div>
                }
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-bold leading-snug text-gray-900 dark:text-white">{selectedMember.name}</h2>
                <span className={`inline-flex items-center gap-1.5 mt-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${STATUS_CONFIG[status].badge}`}>
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_CONFIG[status].dot}`} />
                  {STATUS_CONFIG[status].label}{leaveEnd && ` until ${m}-${d}-${y.slice(2)}`}
                </span>
              </div>
            </div>

            {/* ── Contact ───────────────────────────────────────────────── */}
            <div className={`${MEMBER_CARD} overflow-hidden`}>
              <h3 className="px-4 pt-3.5 pb-1 text-sm font-bold text-gray-900 dark:text-white">Contact</h3>
              <div className="divide-y divide-gray-200 dark:divide-gray-700/60">
                {info(Phone, "Phone", selectedMember.phone, `tel:${selectedMember.phone}`)}
                {email && info(Mail, "Email", email, `mailto:${email}`)}
                {birthdate && info(Cake, "Birthday", fmtDate(birthdate))}
              </div>
            </div>

            {/* ── Roles ─────────────────────────────────────────────────── */}
            {roles.length > 0 && (
              <div className={`${MEMBER_CARD} p-4`}>
                <h3 className="mb-2.5 text-sm font-bold text-gray-900 dark:text-white">Roles <span className="ml-1 text-xs font-medium text-gray-400">{roles.length}</span></h3>
                <div className="flex flex-wrap gap-2">
                  {roles.map(role => (
                    <span key={role} className={`px-2.5 py-1 rounded-full text-xs font-semibold ${getRoleStyle(role)}`}>{role}</span>
                  ))}
                </div>
              </div>
            )}

            {/* ── Notes ─────────────────────────────────────────────────── */}
            {selectedMember.notes && (
              <div className={`${MEMBER_CARD} p-4`}>
                <h3 className="mb-2 text-sm font-bold text-gray-900 dark:text-white">Notes</h3>
                <p className="text-sm leading-relaxed whitespace-pre-wrap text-gray-600 dark:text-gray-300">{selectedMember.notes}</p>
              </div>
            )}
          </div>
        );
      })()}

      {/* ══════════════════════════════════════════════════════════════════════
          LIST VIEW
      ══════════════════════════════════════════════════════════════════════ */}
      {view === "list" && (
        <div className="space-y-5">

          {/* Header */}
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-gray-900 dark:text-white">Team Members</h1>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                {allMembers.length} total
                {counts.active > 0 && <> · {counts.active} active</>}
                {counts.onLeave > 0 && <> · {counts.onLeave} on leave</>}
              </p>
            </div>
            {canAddMember && (
              <button onClick={() => openEditor()} title="Add Member" aria-label="Add Member" className="flex items-center justify-center gap-2 min-w-[44px] min-h-[44px] sm:px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold transition-colors shrink-0">
                <UserPlus size={17} />
                <span className="hidden sm:inline">Add Member</span>
              </button>
            )}
          </div>

          {/* Search + filter */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              {isLoadingMembers
                ? <Loader2 size={16} className="absolute left-3.5 top-1/2 -mt-2 text-indigo-500 animate-spin" />
                : <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
              }
              <input type="text" placeholder="Search by name, role, or phone…" aria-label="Search members" value={searchQ} onChange={e => setSearchQ(e.target.value)}
                className="w-full min-h-[44px] pl-10 pr-10 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:border-indigo-500 outline-none"
              />
              {searchQ && <button onClick={() => setSearchQ("")} aria-label="Clear search" className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"><X size={15} /></button>}
            </div>
            <div className="flex gap-0.5 bg-gray-100 dark:bg-gray-800 p-1 rounded-xl">
              {FILTER_TABS.map(tab => (
                <button key={tab} onClick={() => setFilterTab(tab)} aria-pressed={filterTab === tab}
                  className={`flex-1 sm:flex-none px-3.5 min-h-[36px] rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${filterTab === tab
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                  }`}>
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {/* Member grid */}
          <div ref={listRef} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {isLoadingMembers && allMembers.length === 0
              ? Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className={`${MEMBER_CARD} p-4 animate-pulse`}>
                  <div className="flex gap-3 mb-4">
                    <div className="w-12 h-12 rounded-full bg-gray-200 dark:bg-gray-700 shrink-0" />
                    <div className="flex-1 space-y-2 pt-1"><div className="h-3.5 bg-gray-200 dark:bg-gray-700 rounded-lg w-3/4" /><div className="h-3 bg-gray-100 dark:bg-gray-700/60 rounded-lg w-1/2" /></div>
                  </div>
                  <div className="flex gap-2"><div className="h-5 w-20 bg-gray-100 dark:bg-gray-700/60 rounded-full" /><div className="h-5 w-14 bg-gray-100 dark:bg-gray-700/60 rounded-full" /></div>
                </div>
              ))
              : filtered.map(member => {
                const status = getMemberStatus(member.id) as "active" | "on-leave" | "inactive";
                const leaveEnd: string | undefined = status === "on-leave" ? getMemberLeave(member.id)?.endDate : undefined;
                const [y, m, d] = leaveEnd ? leaveEnd.split("-") : [];
                const roles = member.roles || [];
                return (
                  <div key={member.id} data-member className={`${MEMBER_CARD} overflow-hidden flex flex-col`}>
                    <div className="p-4 flex-1 space-y-3">
                      {/* Avatar + Name + Status */}
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-full overflow-hidden shrink-0 bg-gradient-to-br from-indigo-500 to-indigo-700">
                          {member.photo
                            ? <img src={member.photo} alt={member.name} className="w-full h-full object-cover" />
                            : <div className="w-full h-full flex items-center justify-center text-base font-bold text-white select-none">{initials(member.name)}</div>
                          }
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-[15px] leading-tight text-gray-900 dark:text-white">{member.name}</p>
                          <span className={`inline-flex items-center gap-1.5 mt-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${STATUS_CONFIG[status].badge}`}>
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_CONFIG[status].dot}`} />
                            {STATUS_CONFIG[status].label}{leaveEnd && ` until ${m}-${d}-${y.slice(2)}`}
                          </span>
                        </div>
                      </div>

                      {/* Role tags */}
                      <div className="flex flex-wrap gap-1.5">
                        {roles.slice(0, 3).map(role => (
                          <span key={role} className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${getRoleStyle(role)}`}>{role}</span>
                        ))}
                        {roles.length > 3 && (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400">+{roles.length - 3}</span>
                        )}
                        {roles.length === 0 && <span className="text-xs text-gray-400">No roles assigned</span>}
                      </div>

                      {/* Contact rows */}
                      <div className="text-[13px] text-gray-500 dark:text-gray-400">
                        {(member as any).email && (
                          <a href={`mailto:${(member as any).email}`} className="flex items-center gap-2.5 py-1 min-w-0 hover:text-indigo-500">
                            <Mail size={14} className="shrink-0" />
                            <span className="truncate">{(member as any).email}</span>
                          </a>
                        )}
                        <a href={`tel:${member.phone}`} className="flex items-center gap-2.5 py-1 hover:text-indigo-500">
                          <Phone size={14} className="shrink-0" />
                          <span>{member.phone}</span>
                        </a>
                      </div>
                    </div>

                    <div className="flex border-t border-gray-200 dark:border-gray-700/60 divide-x divide-gray-200 dark:divide-gray-700/60">
                      <button onClick={() => { setSelectedMember(member); setView("detail"); }} className={MEMBER_ACTION}>
                        <Eye size={16} /> View
                      </button>
                      {canEditMember(member) && (
                        <button onClick={() => openEditor(member)} className={MEMBER_ACTION}>
                          <Pencil size={15} /> Edit
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            }
          </div>

          {/* Empty state */}
          {!isLoadingMembers && filtered.length === 0 && (
            <div className="py-24 text-center">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 mb-4">
                <Users size={24} className="text-gray-400 dark:text-gray-500" />
              </div>
              <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-1.5">
                {searchQ ? "No members found" : filterTab !== "All" ? `No ${filterTab.toLowerCase()} members` : "No team members yet"}
              </h3>
              <p className="text-sm text-gray-400 dark:text-gray-500 mb-6 max-w-xs mx-auto">
                {searchQ ? `No results for "${searchQ}".` : filterTab !== "All" ? `Switch to "All" to see everyone.` : "Add your first team member to get started."}
              </p>
              {!searchQ && filterTab === "All" && canAddMember && (
                <button onClick={() => openEditor()} className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold transition-all shadow-sm shadow-indigo-500/20">
                  <UserPlus size={15} /> Add First Member
                </button>
              )}
              {(searchQ || filterTab !== "All") && (
                <button onClick={() => { setSearchQ(""); setFilterTab("All"); }} className="text-sm font-medium text-indigo-500 dark:text-indigo-400 hover:underline">Clear filters</button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
