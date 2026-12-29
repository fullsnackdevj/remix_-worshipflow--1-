import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { toSafeTitle } from "./utils/textFormatting";
import { getAuth } from "firebase/auth";
import { db } from "./firebase";
import { collection, getDocs, orderBy, query, doc, getDoc, deleteDoc } from "firebase/firestore";
import AutoTextarea from "./AutoTextarea";
import { Member, ScheduleMember, Schedule, Song, Tag } from "./types";
import TeamTemplatesModal, { TeamTemplate } from "./TeamTemplatesModal";
import WorshipLeadersScheduleModal from "./WorshipLeadersScheduleModal";
import { isSongFutureLineup } from "./utils/songUtils";
import {
  ChevronLeft, ChevronRight, Plus, Calendar, List, X, Settings,
  Copy, Pencil, Lock, Users, Sun, Music, BookOpen, Mail, Eye, Loader2, Heart, SquareKanban, ExternalLink, CheckCircle2, Trash2, Check,
} from "lucide-react";

// ── Helpers ───────────────────────────────────────────────────────────────────
function eventEmoji(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("sunday"))  return "🙌";
  if (n.includes("midweek")) return "✝️";
  if (n.includes("prayer"))  return "🙏";
  if (n.includes("worship")) return "🎵";
  if (n.includes("youth"))   return "👆";
  if (n.includes("revival")) return "🔥";
  return "📅";
}

/** Calendar colour for an event, by its type */
function eventColor(name: string): { dot: string; edge: string } {
  const n = name.toLowerCase();
  if (n.includes("sunday"))      return { dot: "bg-violet-600",  edge: "border-l-violet-600!" };
  if (n.includes("midweek"))     return { dot: "bg-amber-700",   edge: "border-l-amber-700!" };
  if (n.includes("evening") || n.includes("worship")) return { dot: "bg-orange-600", edge: "border-l-orange-600!" };
  if (n.includes("maintenance")) return { dot: "bg-red-700",     edge: "border-l-red-700!" };
  if (n.includes("prayer"))      return { dot: "bg-emerald-700", edge: "border-l-emerald-700!" };
  if (n.includes("youth"))       return { dot: "bg-sky-600",     edge: "border-l-sky-600!" };
  return { dot: "bg-indigo-600", edge: "border-l-indigo-600!" };
}
const scheduleName = (s: Schedule): string =>
  (s as any).eventName || (s.serviceType === "sunday" ? "Sunday Service" : "Midweek Service");

const DETAIL_BTN = "flex items-center justify-center min-w-[40px] h-10 rounded-xl bg-gray-100 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700";
const DETAIL_CARD = "rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/30";
const FORM_ADD = "w-full min-h-[44px] mb-2 rounded-2xl border border-dashed border-gray-300 dark:border-gray-600 text-sm font-bold text-gray-500 dark:text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-400";
const DAY_BOX = "w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl border text-left transition-colors";
const LIST_CARD = "rounded-2xl bg-white dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/60";
const TOOL_BTN = "flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl text-sm font-bold whitespace-nowrap transition-colors";
const TOOL_IDLE = "bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700";

// ── WishAvatar — shows photo with graceful fallback to initial on load error ──
function WishAvatar({ photo, name, isMe }: { photo: string; name: string; isMe?: boolean }) {
  const [failed, setFailed] = React.useState(false);
  const initial = (name || "?")[0].toUpperCase();
  const ringCls = isMe ? "ring-pink-400 dark:ring-pink-500" : "ring-pink-300 dark:ring-pink-700";
  if (photo && !failed) {
    return (
      <img
        src={photo}
        alt={name}
        onError={() => setFailed(true)}
        className={`w-7 h-7 rounded-full object-cover shrink-0 mt-0.5 ring-2 ${ringCls}`}
      />
    );
  }
  return (
    <div className={`w-7 h-7 rounded-full bg-pink-100 dark:bg-pink-900/40 flex items-center justify-center text-pink-600 text-[10px] font-bold shrink-0 mt-0.5 ring-2 ${ringCls}`}>
      {initial}
    </div>
  );
}

// ── Props ─────────────────────────────────────────────────────────────────────
export interface ScheduleViewProps {
  /** Shared schedules state from App.tsx */
  allSchedules: Schedule[];
  setAllSchedules: React.Dispatch<React.SetStateAction<Schedule[]>>;
  /** Shared data from App.tsx */
  allMembers: Member[];
  allSongs: Song[];
  setAllSongs: React.Dispatch<React.SetStateAction<Song[]>>;
  birthdayMap: Record<string, Member[]>;
  /** Auth flags */
  isAdmin: boolean;
  isLeader: boolean;
  isPlanningLead: boolean;
  canWriteSchedule: boolean;
  user: any; // Firebase user
  /** UI callbacks */
  showToast: (type: string, msg: string) => void;
  showConfirm: (config: {
    title: string;
    message: string;
    confirmText: string;
    confirmClass?: string;
    onConfirm: () => void;
  }) => void;
  closeConfirm: () => void;
  /** Notification deep-link */
  deepLinkEventId?: string | null;
  deepLinkEventDate?: string | null;
  onDeepLinkHandled?: () => void;
  /** Open a YouTube video in the persistent mini player */
  onOpenVideo?: (url: string) => void;
  /** Called when an event panel opens — lets App auto-collapse the sidebar */
  onEventPanelOpen?: () => void;
  /** Navigate to Ministry Hub and open a specific card */
  onNavigateToPlanner?: (target: { boardId: string; cardId: string }) => void;
}

export default function ScheduleView({
  allSchedules,
  setAllSchedules,
  allMembers,
  allSongs,
  setAllSongs,
  birthdayMap,
  isAdmin,
  isLeader,
  isPlanningLead,
  canWriteSchedule,
  user,
  showToast,
  showConfirm,
  closeConfirm,
  deepLinkEventId,
  deepLinkEventDate,
  onDeepLinkHandled,
  onOpenVideo,
  onEventPanelOpen,
  onNavigateToPlanner,
}: ScheduleViewProps) {

  // ── Local scheduling state ────────────────────────────────────────────────
  // (allSchedules & setAllSchedules come from props)
  const [isLoadingSchedules, setIsLoadingSchedules] = useState(false);
const [selectedScheduleDate, setSelectedScheduleDate] = useState<string | null>(null);
const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
const [schedPanelMode, setSchedPanelMode] = useState<"view" | "edit">("view");
const [isSavingSchedule, setIsSavingSchedule] = useState(false);
const [isNotifying, setIsNotifying] = useState(false);
const [isAcking, setIsAcking] = useState(false);
const [showEmailPreview, setShowEmailPreview] = useState(false);
const [formStep, setFormStep] = useState(0);
const [formPick, setFormPick] = useState("");
const [detailTab, setDetailTab] = useState<"team" | "songs" | "notes">("team");
const [showPreviewBeforeSave, setShowPreviewBeforeSave] = useState(false);
const [previewTab, setPreviewTab] = useState<"summary" | "email">("summary");
const [scheduleView, setScheduleView] = useState<"month" | "list">("month");

  // ── Ministry Hub assigned cards ───────────────────────────────────────────
  type MyPlannerCard = {
    id: string; boardId: string; boardTitle: string; listId: string;
    title: string; dueDate: string; startDate: string | null; completed: boolean;
  };
  const [myPlannerCards, setMyPlannerCards] = useState<MyPlannerCard[]>([]);
// The last date tapped; the list beside the calendar starts from it
const [pickedDate, setPickedDate] = useState<string | null>(null);
const [calendarMonth, setCalendarMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
// Edit form fields
const [editSchedServiceType, setEditSchedServiceType] = useState<"sunday" | "midweek">("sunday");
const [editSchedEventName, setEditSchedEventName] = useState("");
const [editSchedWorshipLeader, setEditSchedWorshipLeader] = useState<ScheduleMember | null>(null);
const [editSchedBackupSingers, setEditSchedBackupSingers] = useState<ScheduleMember[]>([]);
const [editSchedMusicians, setEditSchedMusicians] = useState<ScheduleMember[]>([]);
const [pendingRolePick, setPendingRolePick] = useState<{ m: typeof allMembers[0]; roles: string[] } | null>(null);
const [editSchedAssignments, setEditSchedAssignments] = useState<{ role: string; members: ScheduleMember[]; search: string }[]>([]);
const [newRoleInput, setNewRoleInput] = useState("");

// ── Worship Leaders Rotation Schedule Modal state ───────────────────────────
const [showWorshipLeadersModal, setShowWorshipLeadersModal] = useState(false);

useEffect(() => {
  try {
    if (sessionStorage.getItem("wf_open_ministry_roster") === "1") {
      sessionStorage.removeItem("wf_open_ministry_roster");
      setShowWorshipLeadersModal(true);
    }
  } catch {}
}, []);

// ── Team Templates state ──────────────────────────────────────────────────────
const [showTemplateSettings, setShowTemplateSettings] = useState(false);
const [teamTemplates, setTeamTemplates] = useState<TeamTemplate[]>([]);
const [deletingTemplateId, setDeletingTemplateId] = useState<string | null>(null);
const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
const [assignMusiciansManual, setAssignMusiciansManual] = useState(false);

const fetchTeamTemplates = useCallback(async () => {
  try {
    const q = query(collection(db, "team_templates"), orderBy("createdAt", "desc"));
    const snap = await getDocs(q);
    setTeamTemplates(snap.docs.map(d => ({ id: d.id, ...d.data() } as TeamTemplate)));
  } catch { /* offline / no templates yet — silent */ }
}, []); // eslint-disable-line

const [leaves, setLeaves] = useState<any[]>([]);
const fetchLeaves = useCallback(async () => {
  try {
    const q = query(collection(db, "leaves"));
    const snap = await getDocs(q);
    setLeaves(snap.docs.map(d => ({ id: d.id, ...d.data() })));
  } catch { /* silent */ }
}, []); // eslint-disable-line

useEffect(() => { 
  fetchTeamTemplates(); 
  fetchLeaves();
}, [fetchTeamTemplates, fetchLeaves]); // eslint-disable-line

// Lock background scroll when pre-save preview is open — use overscrollBehavior
// instead of overflow:hidden so the modal's inner scroll still works on iOS.
useEffect(() => {
  const mainEl = document.querySelector("main") as HTMLElement | null;
  if (showPreviewBeforeSave) {
    document.body.setAttribute("data-modal-open", "1");
    document.body.style.overscrollBehavior = "none";
    if (mainEl) mainEl.style.overscrollBehavior = "none";
  } else {
    document.body.removeAttribute("data-modal-open");
    document.body.style.overscrollBehavior = "";
    if (mainEl) mainEl.style.overscrollBehavior = "";
  }
  return () => {
    document.body.removeAttribute("data-modal-open");
    document.body.style.overscrollBehavior = "";
    if (mainEl) mainEl.style.overscrollBehavior = "";
  };
}, [showPreviewBeforeSave]);

// Leader-specific schedule derived flags (placed here, after state declarations)
const isServiceEventType = ["sunday service", "midweek service"].includes(editSchedEventName.toLowerCase());
const leaderCanAddOnDate = isLeader && !!selectedScheduleDate && selectedScheduleDate >= new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }); // no past dates
const leaderCanEditEvent = isLeader;    // leaders can edit all event types
const [newGroupFocusIdx, setNewGroupFocusIdx] = useState<number | null>(null);
const [editSchedSongLineup, setEditSchedSongLineup] = useState<{ joyful?: string; solemn?: string }>({});
const [joyfulSearch, setJoyfulSearch] = useState("");
const [solemnSearch, setSolemnSearch] = useState("");
const [editSchedNotes, setEditSchedNotes] = useState("");
const [schedMemberSearch, setSchedMemberSearch] = useState("");

  // ── Birthday greeting modal state ─────────────────────────────────────────
  const [bdayModal, setBdayModal] = useState<{
    member: Member;
    dateStr: string;
  } | null>(null);
  const [bdayMsg, setBdayMsg] = useState("");
  const [bdaySending, setBdaySending] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [bdayWishes, setBdayWishes] = useState<any[]>([]);
  const [bdayWishers, setBdayWishers] = useState<string[]>([]);
  const [bdayLoadingWishes, setBdayLoadingWishes] = useState(false);
  /** memberId → true if the current user already sent a wish today */
  const [greetedMap, setGreetedMap] = useState<Record<string, boolean>>({});

  const BDAY_QUICK_MSGS = [
    "🎂 Happy Birthday! May God bless you abundantly!",
    "🎉 Wishing you a wonderful birthday filled with joy!",
    "🙏 God's blessings overflow in your life today!",
    "🎵 Have an amazing birthday, praise God for you!",
    "✨ May this birthday bring you closer to your purpose!",
  ];

  const openBdayModal = async (member: Member, dateStr: string) => {
    setBdayModal({ member, dateStr });
    setBdayMsg(BDAY_QUICK_MSGS[0]);
    setBdaySending("idle");
    setBdayWishes([]);
    setBdayWishers([]);
    setBdayLoadingWishes(true);
    try {
      const res = await fetch(`/api/birthday-wish?memberId=${member.id}&date=${dateStr}`);
      const data = await res.json();
      const wishersList: string[] = data.wishers ?? [];
      const wishesList = data.wishes ?? [];
      setBdayWishes(wishesList);
      setBdayWishers(wishersList);
      // Also update greetedMap so card reflects reality after modal fetch
      const uid = user?.uid;
      if (uid && (wishersList.includes(uid) || wishesList.some((w: any) => w.userId === uid))) {
        setGreetedMap(prev => ({ ...prev, [member.id]: true }));
      }
    } catch { /* silent */ } finally { setBdayLoadingWishes(false); }
  };

  const sendBdayWish = async () => {
    if (!bdayModal || bdaySending === "sending") return;
    const cu = getAuth().currentUser;
    if (!cu) return;
    setBdaySending("sending");
    try {
      const senderPhotoFromMembers = allMembers.find((m: Member) =>
        m.email?.toLowerCase().trim() === (cu.email || "").toLowerCase().trim()
      )?.photo || "";
      const res = await fetch("/api/birthday-wish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberId: bdayModal.member.id,
          memberName: bdayModal.member.name,
          memberEmail: (bdayModal.member.email || "").trim().toLowerCase(),
          date: bdayModal.dateStr,
          senderUserId: cu.uid,
          senderName: cu.displayName || cu.email?.split("@")[0] || "A teammate",
          senderPhoto: senderPhotoFromMembers || cu.photoURL || "",
          message: bdayMsg.trim() || BDAY_QUICK_MSGS[0],
        }),
      });
if (res.status === 429) { showToast("info", "You already sent a birthday wish today!"); setBdaySending("idle"); return; }
      if (!res.ok) throw new Error("Failed");
      setBdaySending("sent");
      // Immediately mark this celebrant as greeted on the card list
      setGreetedMap(prev => ({ ...prev, [bdayModal.member.id]: true }));
showToast("success", `Birthday wish sent to ${bdayModal.member.name.split("")[0]}!`);
      // Refresh wishes list
      const fresh = await fetch(`/api/birthday-wish?memberId=${bdayModal.member.id}&date=${bdayModal.dateStr}`);
      const freshData = await fresh.json();
      setBdayWishes(freshData.wishes ?? []);
      setBdayWishers(freshData.wishers ?? []);
    } catch { setBdaySending("error"); setTimeout(() => setBdaySending("idle"), 2000); }
  };

  // Pre-load greeted status using Firestore SDK directly (same approach as BirthdayCard popup) ──
  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
    const mmdd = today.slice(5);
    const celebrantsToday = birthdayMap[mmdd] ?? [];
    if (!celebrantsToday.length) return;

    // ── Phase 1: instant localStorage check (same key BirthdayCard popup writes) ──
    const localMap: Record<string, boolean> = {};
    celebrantsToday.forEach(bm => {
      if (localStorage.getItem(`wf_bday_sent_${uid}_${bm.id}_${today}`) === "1")
        localMap[bm.id] = true;
    });
    if (Object.keys(localMap).length > 0)
      setGreetedMap(prev => ({ ...prev, ...localMap }));

    // ── Phase 2: Firestore SDK read (authoritative, works on any device/domain) ──
    Promise.all(
      celebrantsToday.map(async bm => {
        try {
          const snap = await getDoc(doc(db, "birthday_reactions", `${bm.id}_${today}`));
          if (!snap.exists()) return { id: bm.id, greeted: false };
          const data = snap.data();
          const wisherHas = (data.wishers ?? []).includes(uid);
          const wishHas   = (data.wishes  ?? []).some((w: any) => w.userId === uid);
          return { id: bm.id, greeted: wisherHas || wishHas };
        } catch {
          return { id: bm.id, greeted: false };
        }
      })
    ).then(results => {
      setGreetedMap(prev => {
        const next = { ...prev };
        results.forEach(r => { if (r.greeted) next[r.id] = true; });
        return next;
      });
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [birthdayMap, user?.uid]);


  // ── Schedule cache helpers ────────────────────────────────────────────────
// ── Schedule helpers ──────────────────────────────────────────────────────
const SCHED_CACHE_KEY = "wf_schedules_cache";
const SCHED_CACHE_TS_KEY = "wf_schedules_cache_ts";

const writeSchedulesCache = (data: Schedule[]) => {
  try { localStorage.setItem(SCHED_CACHE_KEY, JSON.stringify(data)); localStorage.setItem(SCHED_CACHE_TS_KEY, Date.now().toString()); } catch { }
};



const fetchSchedules = async ({ background = false } = {}) => {
  if (!background) setIsLoadingSchedules(true);
  try {
    const res = await fetch("/api/schedules");
    if (!res.ok) throw new Error("fetch failed");
    const data: Schedule[] = await res.json();
    setAllSchedules(data);
    writeSchedulesCache(data);
  } catch {
    try {
      const cached = localStorage.getItem(SCHED_CACHE_KEY);
      if (cached) setAllSchedules(JSON.parse(cached));
    } catch { }
  } finally {
    if (!background) setIsLoadingSchedules(false);
  }
};

// derived: map dateStr -> Schedule[] (memoized to avoid recomputation every render)
const dateEventsMap = useMemo(() => allSchedules.reduce<Record<string, Schedule[]>>((acc, s) => {
  if (!acc[s.date]) acc[s.date] = [];
  acc[s.date].push(s);
  return acc;
}, {}), [allSchedules]);



/** The currently signed-in user's Member document (matched by email), if any */
const myMemberProfile = useMemo(() => {
  if (!user?.email) return null;
  const email = user.email.trim().toLowerCase();
  return allMembers.find(m => (m.email || "").trim().toLowerCase() === email) ?? null;
}, [allMembers, user]);

/** True when the user has a member profile but hasn't set their birthdate yet */
const needsBirthdatePrompt = !!myMemberProfile && !myMemberProfile.birthdate;

const selectedDateEvents: Schedule[] = useMemo(
  () => selectedScheduleDate ? (dateEventsMap[selectedScheduleDate] ?? []) : [],
  [selectedScheduleDate, dateEventsMap]
);
const editingExisting: Schedule | null = useMemo(
  () => selectedEventId ? (allSchedules.find(s => s.id === selectedEventId) ?? null) : null,
  [selectedEventId, allSchedules]
);

const openBlankEventForm = (dateStr: string) => {
  // Absolute rule: past dates are view-only for everyone — no exceptions
  const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  if (dateStr < todayStr) {
showToast("error", "This date has passed. Events cannot be added.");
    return;
  }
  setSelectedScheduleDate(dateStr);
  setSelectedEventId(null);
  setSchedPanelMode("edit");
  setFormStep(0);
  setFormPick("");
  const dow = new Date(dateStr + "T00:00:00").getDay();
  const autoName = isLeader
    ? (dow === 0 ? "Sunday Service" : "Midweek Service")
    : "";
  setEditSchedEventName(autoName);
  setEditSchedServiceType(dow === 3 ? "midweek" : "sunday");
  setEditSchedWorshipLeader(null);
  setEditSchedBackupSingers([]);
  setEditSchedMusicians([]);
  setEditSchedAssignments([]);
  setNewRoleInput("");
  setEditSchedSongLineup({});
  setJoyfulSearch("");
  setSolemnSearch("");
  setEditSchedNotes("");
  setSchedMemberSearch("");
  setSelectedTemplateId("");
  setAssignMusiciansManual(false);
};

const openEventById = (eventId: string, dateStr: string) => {
  const ev = allSchedules.find(s => s.id === eventId);
  if (!ev) return;
  setSelectedScheduleDate(dateStr);
  setSelectedEventId(eventId);
  setSchedPanelMode("view");
  setDetailTab("team");
  onEventPanelOpen?.();
  setEditSchedEventName((ev as any).eventName || (ev.serviceType === "sunday" ? "Sunday Service" : "Midweek Service"));
  setEditSchedServiceType((ev.serviceType as any) || "sunday");
  setEditSchedWorshipLeader(ev.worshipLeader ?? null);
  setEditSchedBackupSingers(ev.backupSingers ?? []);
  setEditSchedMusicians(ev.musicians ?? []);
  setEditSchedAssignments(((ev as any).assignments ?? []).map((a: any) => ({ ...a, search: "" })));
  setNewRoleInput("");
  setEditSchedSongLineup(ev.songLineup ?? {});
  setJoyfulSearch("");
  setSolemnSearch("");
  setEditSchedNotes(ev.notes ?? "");
  setSchedMemberSearch("");
  // When opening an existing event, always default to manual (they already have a saved lineup)
  setAssignMusiciansManual(true);
  setSelectedTemplateId("");
};

const openScheduleEditor = (dateStr: string) => {
  const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  const isPastDate = dateStr < todayStr;
  const eventsOnDate = allSchedules.filter(s => s.date === dateStr);
  const mmdd = dateStr.slice(5);
  const hasBirthdays = (birthdayMap[mmdd] ?? []).length > 0;
  const hasTasks = myPlannerCards.some(c => c.dueDate === dateStr || c.startDate === dateStr);
  setSelectedScheduleDate(dateStr);
  setPickedDate(dateStr);
  if (eventsOnDate.length === 0) {
    if (isPastDate && !hasBirthdays && !hasTasks) {
      // Past date with no events, no birthdays, no tasks — nothing to show
      setSelectedScheduleDate(null);
      return;
    }
    // Has birthdays/tasks or it's a future date — open panel in view mode
    setSchedPanelMode("view");
    setSelectedEventId(null);
    if (hasBirthdays || hasTasks) onEventPanelOpen?.();
  } else {
    // Day panel, even for one event; tapping an event there opens its details
    setSelectedEventId(null);
    setSchedPanelMode("view");
    onEventPanelOpen?.();
  }
};

const closeScheduleEditor = () => {
  setSelectedScheduleDate(null);
  setSelectedEventId(null);
  setSchedPanelMode("view");
};


const handleSaveSchedule = async () => {
  if (!selectedScheduleDate || isSavingSchedule) return;
if (!editSchedEventName.trim()) { showToast("error", "Event name is required."); return; }
  const isServiceEvent = ["sunday service", "midweek service"].includes(editSchedEventName.toLowerCase());
  const isMidweekSvc = editSchedEventName.toLowerCase() === "midweek service";
  const isSundaySvc = editSchedEventName.toLowerCase() === "sunday service";
if (isServiceEvent && !editSchedWorshipLeader) { showToast("error", "Worship Leader is required for service events."); return; }
if (isServiceEvent && editSchedMusicians.length === 0) { showToast("error", "At least one Musician is required for service events."); return; }
if (isMidweekSvc && !editSchedSongLineup.solemn) { showToast("error", "A Solemn song is required for Midweek Service."); return; }
if (isSundaySvc && !editSchedSongLineup.joyful) { showToast("error", "A Joyful song is required for Sunday Service."); return; }
if (isSundaySvc && !editSchedSongLineup.solemn) { showToast("error", "A Solemn song is required for Sunday Service."); return; }
  setIsSavingSchedule(true);
  const cu = getAuth().currentUser;
  const actorDisplayName = cu?.displayName || cu?.email?.split("@")[0] || user?.displayName || "Worship Team";
  const payload: any = {
    date: selectedScheduleDate,
    serviceType: editSchedServiceType,
    eventName: editSchedEventName,
    worshipLeader: editSchedWorshipLeader,
    backupSingers: editSchedBackupSingers,
    musicians: editSchedMusicians,
    assignments: editSchedAssignments.map(({ role, members }) => ({ role, members })),
    songLineup: editSchedSongLineup,
    notes: editSchedNotes,
    actorName: actorDisplayName,
    actorPhoto: cu?.photoURL || user?.photoURL || "",
    actorUserId: cu?.uid || user?.uid || "",
  };
  try {
    let res: Response;
    if (editingExisting) {
      res = await fetch(`/api/schedules/${editingExisting.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    } else {
      res = await fetch("/api/schedules", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    }
    if (!res.ok) {
      let errMsg = "Save failed. Please try again.";
      try { const err = await res.json(); errMsg = err.error || errMsg; } catch { /* empty body — keep default message */ }
      throw new Error(errMsg);
    }
    const saved = await res.json().catch(() => ({}));
    if (editingExisting) {
      // ── Bug fix: compute updated list BEFORE setState so cache gets fresh data ──
      const updatedSchedules = allSchedules.map(s =>
        s.id === editingExisting.id ? { ...s, ...payload, id: editingExisting.id } : s
      );
      setAllSchedules(updatedSchedules);
      writeSchedulesCache(updatedSchedules); // ← fresh data, not stale closure
showToast("success", "Event updated!");
    } else {
      const newEv: Schedule = { id: saved.id, ...payload };
      const updatedSchedules = [...allSchedules, newEv];
      setAllSchedules(updatedSchedules);
      writeSchedulesCache(updatedSchedules); // ← fresh data, not stale closure
      setSelectedEventId(saved.id);
showToast("success", "Event saved!");
    }
    setSchedPanelMode("view");

    // ── Auto-clear 'Future Line-Up' tag for scheduled songs ───────────
    const scheduledSongIds = [
      editSchedSongLineup.joyful,
      editSchedSongLineup.solemn,
      ...(editSchedSongLineup.others || [])
    ].filter(Boolean) as string[];

    scheduledSongIds.forEach(songId => {
      const song = allSongs.find(s => s.id === songId);
      if (song?.isFutureLineup) {
        // Fire background PATCH to clear the flag in Firestore
        fetch(`/api/songs/${songId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isFutureLineup: false })
        }).catch(console.error);
        
        // Optimistically update local state immediately
        setAllSongs(prev => prev.map(s => 
          s.id === songId ? { ...s, isFutureLineup: false } : s
        ));
      }
    });

    // ── Background re-sync with Firestore so local state == server state ──
    fetchSchedules({ background: true });
  } catch (err: any) {
showToast("error", err.message || "Could not save event.");
  } finally {
    setIsSavingSchedule(false);
  }
};

const handleDeleteSchedule = () => {
  if (!editingExisting) return;
  const targetEvent = editingExisting; // capture before state changes
  showConfirm({
    title: "Remove Event",
    message: `Remove "${(targetEvent as any).eventName || "this event"}" from ${targetEvent.date}?`,
    confirmText: "Remove",
    confirmClass: "bg-red-500 hover:bg-red-600",
    onConfirm: () => {
      // ── Optimistic: dismiss dialog + update UI instantly ──────────────
      closeConfirm();
      const remaining = allSchedules.filter(s => s.date === selectedScheduleDate && s.id !== targetEvent.id);
      setAllSchedules(prev => prev.filter(s => s.id !== targetEvent.id));
      if (remaining.length === 0) closeScheduleEditor();
      else if (remaining.length === 1) openEventById(remaining[0].id, selectedScheduleDate!);
      else { setSelectedEventId(null); setSchedPanelMode("view"); }
showToast("success", "Event removed.");
      // ── Fire DELETE in background — restore on failure ─────────────────
      fetch(`/api/schedules/${targetEvent.id}`, { method: "DELETE" })
        .then(res => { if (!res.ok) throw new Error("Server error"); })
        .catch(() => {
          setAllSchedules(prev => [...prev, targetEvent]); // restore
showToast("error", "Could not remove event. Please try again.");
        });
    }
  });
};

const handleNotifyTeam = async () => {
  if (!editingExisting || isNotifying) return;
  setIsNotifying(true);
  try {
    const cu = getAuth().currentUser;
    const actorName = cu?.displayName || cu?.email?.split("@")[0] || user?.displayName || "Team Admin";
    const res = await fetch(`/api/schedules/${editingExisting.id}/notify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actorName }),
    });
    let data: any = {};
    try { data = await res.json(); } catch { /* empty body */ }
    if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
    // Update local state so cooldown shows immediately
    setAllSchedules(prev => prev.map(s =>
      s.id === editingExisting.id ? { ...s, lastNotifiedAt: new Date().toISOString() } as any : s
    ));
showToast("success", "Team notified via email!");
  } catch (err: any) {
showToast("error", err.message || "Could not send notification.");
  } finally {
    setIsNotifying(false);
  }
};

// ── Lineup acknowledgment (heart) ──────────────────────────────────────────
const handleLineupAck = async (scheduleId: string) => {
  if (isAcking) return;
  const cu = getAuth().currentUser;
if (!cu) { showToast("error", "You must be signed in to acknowledge."); return; }
  const userId = cu.uid;
  const userName = cu.displayName || cu.email?.split("@")[0] || "Team Member";
  const photo = cu.photoURL || "";
  setIsAcking(true);

  // Optimistic update
  const existing = allSchedules.find(s => s.id === scheduleId);
  const acksNow = existing?.lineupAcks ?? [];
  const alreadyAcked = acksNow.some(a => a.userId === userId);
  const optimisticAcks = alreadyAcked
    ? acksNow.filter(a => a.userId !== userId)
    : [...acksNow, { userId, userName, photo }];
  setAllSchedules(prev => prev.map(s =>
    s.id === scheduleId ? { ...s, lineupAcks: optimisticAcks } : s
  ));

  try {
    const res = await fetch(`/api/schedules/${scheduleId}/ack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, userName, photo }),
    });
    if (!res.ok) throw new Error("ack failed");
    const data = await res.json();
    setAllSchedules(prev => prev.map(s =>
      s.id === scheduleId ? { ...s, lineupAcks: data.lineupAcks ?? optimisticAcks } : s
    ));
  } catch {
    // Revert on error
    setAllSchedules(prev => prev.map(s =>
      s.id === scheduleId ? { ...s, lineupAcks: acksNow } : s
    ));
showToast("error", "Could not save acknowledgment. Try again.");
  } finally {
    setIsAcking(false);
  }
};


  useEffect(() => {
    if (allSchedules.length > 0) {
      // Data already seeded from App.tsx cache — silent background refresh
      fetchSchedules({ background: true });
    } else {
      fetchSchedules();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Fetch my assigned Ministry Hub cards ──────────────────────────────────
  // Cards store members as display names (not emails), so we query by memberName.
  // We also pass userEmail as a secondary key in case some cards were stored with email.
  useEffect(() => {
    const email = user?.email?.trim().toLowerCase();
    if (!email) return;
    // myMemberProfile.name is the display name stored in cards' members[] array
    const memberName = myMemberProfile?.name?.trim() ?? "";
    const params = new URLSearchParams();
    params.set("userEmail", email);
    if (memberName) params.set("memberName", memberName);
    fetch(`/api/planner/my-cards?${params.toString()}`)
      .then(r => r.ok ? r.json() : [])
      .then(data => { if (Array.isArray(data)) setMyPlannerCards(data); })
      .catch(() => {});
  }, [user?.email, myMemberProfile?.name]);

  // ── Deep-link: open specific event from notification ─────────────────────
  useEffect(() => {
    if (!deepLinkEventId || !deepLinkEventDate || !allSchedules.length) return;
    openEventById(deepLinkEventId, deepLinkEventDate);
    onDeepLinkHandled?.();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkEventId, deepLinkEventDate, allSchedules.length]);

  // ── Render ────────────────────────────────────────────────────────────────
  const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthSchedules = allSchedules.filter(s => {
    const d = new Date(s.date + "T00:00:00");
    return d.getFullYear() === year && d.getMonth() === month;
  });

  return (
    <>
    <div className="max-w-7xl mx-auto">

      {/* ── Worship Leaders Rotation Schedule Modal ───────────────────── */}
      <WorshipLeadersScheduleModal
        isOpen={showWorshipLeadersModal}
        onClose={() => setShowWorshipLeadersModal(false)}
        allMembers={allMembers}
        allSchedules={allSchedules}
        setAllSchedules={setAllSchedules}
        canWriteSchedule={canWriteSchedule}
        isAdmin={isAdmin}
        isLeader={isLeader}
        user={user}
        showToast={showToast}
        showConfirm={showConfirm}
      />

      {/* ── Team Templates Settings Modal ─────────────────────── */}
      {showTemplateSettings && (
        <TeamTemplatesModal
          onClose={() => {
            setShowTemplateSettings(false);
            fetchTeamTemplates(); // refresh so new templates appear in the dropdown
          }}
          allMembers={allMembers}
          onToast={(msg, type) => showToast(type ?? "success", msg)}
        />
      )}
      {/* ── Toolbar ─────────────────────────────────────────────────────────── */}
      <div className="flex items-center gap-2.5 mb-4 flex-wrap">

        {/* Month title + arrows */}
        <h2 className="font-extrabold text-gray-900 dark:text-white text-xl sm:text-2xl tracking-tight">
          {calendarMonth.toLocaleDateString("en", { month: "long", year: "numeric" })}
        </h2>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setCalendarMonth(new Date(year, month - 1, 1))} aria-label="Previous month" className={`${TOOL_BTN} ${TOOL_IDLE} min-w-[44px]`}><ChevronLeft size={18} /></button>
          <button onClick={() => setCalendarMonth(new Date(year, month + 1, 1))} aria-label="Next month" className={`${TOOL_BTN} ${TOOL_IDLE} min-w-[44px]`}><ChevronRight size={18} /></button>
        </div>

        {/* View tabs */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-gray-100 dark:bg-gray-800">
          {([["month", "Month"], ["list", "List"]] as const).map(([key, label]) => (
            <button key={key} onClick={() => setScheduleView(key)} aria-pressed={scheduleView === key}
              className={`min-h-[36px] px-4 rounded-lg text-sm font-bold ${scheduleView === key ? "bg-indigo-600 text-white" : "text-gray-500 dark:text-gray-400"}`}>
              {label}
            </button>
          ))}
        </div>

        {/* Ministry Schedule, Add Event, Settings */}
        <div className="w-full sm:w-auto sm:ml-auto flex items-center gap-2">
          <button
            onClick={() => setShowWorshipLeadersModal(true)}
            title="View & Manage Ministry Schedule (Worship Leaders, Preachers, Youth Facilitators)"
            className={`${TOOL_BTN} ${TOOL_IDLE} flex-1 sm:flex-none`}
          >
            Ministry Schedule
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {/* Add Event button */}
            {(() => {
              const isListView = scheduleView === "list";
              const hasExisting = selectedDateEvents.length > 0;
              const canBypassPast = false;
              const hasDate = !!selectedScheduleDate && selectedScheduleDate >= todayStr;
              const isPast = !!selectedScheduleDate && selectedScheduleDate < todayStr;
              const isFormOpen = schedPanelMode === "edit";
              const canAdd = (canWriteSchedule || leaderCanAddOnDate) && !isListView && hasDate && !isFormOpen && selectedDateEvents.length === 0;
              const label = hasExisting ? "Add Another" : "Add Event";
              const disabledTitle = isPast && !canBypassPast
                 ? "This date has passed — cannot add events"
                 : (!canWriteSchedule && !isLeader)
                   ? "You don't have permission to add events"
                   : isFormOpen
                     ? "Close the current form before adding a new event"
                     : isListView
                       ? "Switch to Month view to add events"
                       : "Select a date on the calendar first";
              return (
                <button
                  disabled={!canAdd}
                  title={canAdd ? undefined : disabledTitle}
                  onClick={() => { setSelectedEventId(null); setSchedPanelMode("edit"); openBlankEventForm(selectedScheduleDate!); }}
                  className={`${TOOL_BTN} ${canAdd ? "bg-indigo-600 hover:bg-indigo-700 text-white" : "bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-600 cursor-not-allowed"}`}
                >
                  <Plus size={16} /> {label}
                </button>
              );
            })()}

            {/* ⚙ Settings — Team Templates (leaders/admins only) */}
            {(canWriteSchedule || isLeader) && (
              <button
                onClick={() => setShowTemplateSettings(true)}
                title="Scheduling Settings — Team Templates"
                aria-label="Team Templates settings"
                className={`${TOOL_BTN} ${TOOL_IDLE} min-w-[44px]`}
              >
                <Settings size={17} />
              </button>
            )}
          </div>
        </div>
      </div>


      <div className="flex gap-4 relative">
        <div className="flex-1 min-w-0">
          {scheduleView === "month" ? ((() => {
            const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;
            const from = pickedDate?.startsWith(monthKey) ? pickedDate
              : todayStr.startsWith(monthKey) ? todayStr : `${monthKey}-01`;
            const upcoming = monthSchedules.filter(s => s.date >= from).sort((a, b) => a.date.localeCompare(b.date));
            const fromBirthdays = birthdayMap[from.slice(5)] ?? [];
            const fromTasks = myPlannerCards.filter(c => c.dueDate === from || c.startDate === from);
            const panelOpen = !!selectedScheduleDate && (selectedDateEvents.length > 0 || schedPanelMode === "edit"
              || (birthdayMap[selectedScheduleDate.slice(5)] ?? []).length > 0
              || myPlannerCards.some(c => c.dueDate === selectedScheduleDate || c.startDate === selectedScheduleDate));
            return (
            // The list sits beside the calendar when there is room, otherwise below it
            <div className={`grid gap-4 items-start grid-cols-1 ${panelOpen ? "" : "xl:grid-cols-[minmax(0,1fr)_320px]"}`}>
              <div className="min-w-0">
                {/* Day-of-week header */}
                <div className="grid grid-cols-7">
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(d => (
                    <div key={d} className="py-2 text-center text-xs font-bold text-gray-500 dark:text-gray-400">
                      <span className="sm:hidden">{d[0]}</span><span className="hidden sm:inline">{d}</span>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: firstDow }).map((_, i) => <div key={`e${i}`} />)}
                  {Array.from({ length: daysInMonth }).map((_, i) => {
                    const day = i + 1;
                    const dateStr = `${monthKey}-${String(day).padStart(2, "0")}`;
                    const schedEvents = dateEventsMap[dateStr] ?? [];
                    const tasks = myPlannerCards.filter(c => c.dueDate === dateStr || c.startDate === dateStr);
                    const bdays = birthdayMap[dateStr.slice(5)] ?? [];
                    const isToday = dateStr === todayStr;
                    const isSelected = dateStr === pickedDate;
                    const isCellPast = dateStr < todayStr;
                    const isDeadCell = isCellPast && !schedEvents.length && !tasks.length && !bdays.length;
                    const summary = [
                      ...schedEvents.map(scheduleName),
                      ...bdays.map(m => `${m.name}'s birthday`),
                      ...(tasks.length ? [`${tasks.filter(c => c.completed).length} of ${tasks.length} tasks done`] : []),
                    ].join(", ");
                    return (
                      <button
                        key={dateStr}
                        data-day={dateStr}
                        onClick={() => openScheduleEditor(dateStr)}
                        aria-label={summary ? `${day}: ${summary}` : String(day)}
                        title={isDeadCell ? "Past date — no events or tasks" : summary || undefined}
                        className={`group relative flex flex-col items-center justify-start gap-1.5 min-h-[54px] sm:min-h-[68px] pt-1.5 rounded-xl transition-colors hover:bg-gray-100 dark:hover:bg-gray-800 ${
                          isSelected ? "bg-gray-100 dark:bg-gray-800 ring-2 ring-inset ring-indigo-500" : ""
                        } ${isDeadCell ? "opacity-40" : ""}`}
                      >
                        <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-[13px] font-bold ${
                          isToday ? "bg-indigo-600 text-white" : isCellPast ? "text-gray-400 dark:text-gray-500" : "text-gray-800 dark:text-gray-200"
                        }`}>{day}</span>
                        <span className="flex flex-wrap items-center justify-center gap-[3px] px-0.5">
                          {schedEvents.map((ev, ei) => <i key={ei} data-dot className={`w-[7px] h-[7px] rounded-full ${eventColor(scheduleName(ev)).dot}`} />)}
                          {bdays.length > 0 && <i data-dot className="w-[7px] h-[7px] rounded-full bg-pink-500" />}
                          {tasks.length > 0 && <i data-dot className={`w-[7px] h-[7px] rounded-full ${tasks.every(c => c.completed) ? "bg-emerald-400" : "bg-amber-400"}`} />}
                        </span>
                        {(canWriteSchedule || isLeader) && !isCellPast && (
                          <span
                            onClick={e => { e.stopPropagation(); openBlankEventForm(dateStr); }}
                            className="hidden sm:flex absolute top-1 right-1 w-5 h-5 items-center justify-center rounded-full bg-indigo-600 text-white text-xs opacity-0 group-hover:opacity-100 transition-opacity"
                            title="Add event on this day"
                          >+</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Coming up, from the date picked */}
              <div className="min-w-0" data-agenda>
                <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-2">
                  From {new Date(from + "T00:00:00").toLocaleDateString("en", { month: "long", day: "numeric" })}
                </h3>
                {fromBirthdays.length > 0 && (
                  <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">🎂 {fromBirthdays.map(m => m.name).join(", ")}: birthday</p>
                )}
                {fromTasks.length > 0 && (
                  <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">Ministry Hub tasks: {fromTasks.filter(c => c.completed).length}/{fromTasks.length} done</p>
                )}
                {upcoming.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-gray-300 dark:border-gray-700 px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                    No events from this date to the end of the month.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {upcoming.map(ev => {
                      const d = new Date(ev.date + "T00:00:00");
                      const name = scheduleName(ev);
                      return (
                        <button key={ev.id} data-upcoming onClick={() => openEventById(ev.id, ev.date)}
                          className={`w-full flex items-center gap-3 p-3 text-left rounded-2xl bg-white dark:bg-gray-800/90 border border-l-4 border-gray-200 dark:border-gray-700/60 hover:bg-gray-50 dark:hover:bg-gray-800 ${eventColor(name).edge}`}>
                          <span className="w-10 shrink-0 text-center leading-tight">
                            <span className="block text-xs text-gray-500 dark:text-gray-400">{d.toLocaleDateString("en", { weekday: "short" })}</span>
                            <span className="block text-xl font-extrabold text-gray-900 dark:text-white">{d.getDate()}</span>
                          </span>
                          <span className="flex-1 min-w-0">
                            <span className="block truncate text-sm font-bold text-gray-900 dark:text-white">{name}</span>
                            {ev.worshipLeader && <span className="block truncate text-xs text-gray-500 dark:text-gray-400">Led by {ev.worshipLeader.name}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
            );
          })()
          ) : (
            /* LIST VIEW: a timeline grouped by week */
            (() => {
              // Merge schedule events + birthday celebrants into one date-sorted list
              type ListItem =
                | { kind: "event"; date: string; data: typeof monthSchedules[0] }
                | { kind: "bday";  date: string; members: typeof allMembers };

              const items: ListItem[] = [];

              monthSchedules.forEach(s => items.push({ kind: "event", date: s.date, data: s }));

              // Add birthday rows for each day in the current month that has celebrants
              Array.from({ length: daysInMonth }).forEach((_, i) => {
                const day = i + 1;
                const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const mmdd = dateStr.slice(5);
                const bdays = birthdayMap[mmdd] ?? [];
                if (bdays.length > 0) items.push({ kind: "bday", date: dateStr, members: bdays });
              });

              items.sort((a, b) => a.date.localeCompare(b.date));

              if (items.length === 0) {
                return (
                  <div className="rounded-2xl bg-white dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/60 text-center px-4 py-14">
                    <p className="font-bold text-gray-700 dark:text-gray-200">No events or birthdays this month</p>
                    <p className="text-sm mt-1 text-gray-500 dark:text-gray-400">Switch to Month view and tap a date to add one.</p>
                  </div>
                );
              }

              const copyEvent = (s: typeof monthSchedules[0]) => {
                const d = new Date(s.date + "T00:00:00");
                const evName = scheduleName(s);
              const dateLabel = d.toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric" });
                              const isServiceEvt = ["sunday service", "midweek service"].includes(evName.toLowerCase());
                              const lines: string[] = [evName, dateLabel];
                              if (isServiceEvt) {
                                if (s.worshipLeader) { lines.push(""); lines.push(`Worship Leader: ${s.worshipLeader.name}`); }
                                const bs = (s.backupSingers || []);
                                if (bs.length > 0) { lines.push(""); lines.push(`Backup Singers: ${bs.map((b: any) => b.name).join(", ")}`); }
                                const mu = (s.musicians || []);
                                if (mu.length > 0) { lines.push(""); lines.push(`Musicians / Instruments: ${mu.map((m: any) => `${m.name} (${m.role})`).join(", ")}`); }
                                const jSong = allSongs.find(sg => sg.id === s.songLineup?.joyful);
                                const sSong = allSongs.find(sg => sg.id === s.songLineup?.solemn);
                                if (jSong || sSong) {
                                  lines.push(""); lines.push("Song Line-up:");
                                  if (jSong) { lines.push(`Joyful: ${toSafeTitle(jSong.title)}${jSong.artist ? ` - ${jSong.artist}` : ""}`); if (jSong.video_url) lines.push(`Link: ${jSong.video_url}`); }
                                  if (sSong) { lines.push(""); lines.push(`Solemn: ${toSafeTitle(sSong.title)}${sSong.artist ? ` - ${sSong.artist}` : ""}`); if (sSong.video_url) lines.push(`Link: ${sSong.video_url}`); }
                                }
                              } else {
                                (s.assignments || []).forEach((a: any) => { lines.push(""); lines.push(`${a.role}: ${(a.members || []).map((m: any) => m.name).join(", ") || "(none)"}`); });
                              }
                              if (s.notes) { lines.push(""); lines.push("*Notes:"); lines.push(s.notes); }
navigator.clipboard.writeText(lines.join("\n")).then(() => showToast("success", "Copied!"));
              };

              // Weeks run Sunday to Saturday
              const weeks = new Map<string, ListItem[]>();
              items.forEach(item => {
                const d = new Date(item.date + "T00:00:00");
                d.setDate(d.getDate() - d.getDay());
                const key = d.toLocaleDateString("en", { month: "long", day: "numeric" });
                weeks.set(key, [...(weeks.get(key) ?? []), item]);
              });

              return (
                <div className="max-w-3xl mx-auto">
                  {[...weeks].map(([weekStart, weekItems]) => (
                    <section key={weekStart} data-week className="mt-5 first:mt-0">
                      <h3 className="text-sm font-bold text-gray-500 dark:text-gray-400 mb-1.5">Week of {weekStart}</h3>
                      <div className="ml-[7px] pl-5 border-l-2 border-gray-200 dark:border-gray-700 space-y-2">
                        {weekItems.map(item => {
                          const d = new Date(item.date + "T00:00:00");
                          const isPast = item.date < todayStr;
                          const when = `${d.toLocaleDateString("en", { weekday: "short" })} ${d.getDate()}`;
                          const name = item.kind === "event" ? scheduleName(item.data) : "";
                          const dot = item.kind === "event" ? eventColor(name).dot : "bg-pink-500";
                          return (
                            <div key={item.kind === "event" ? item.data.id : `bday-${item.date}`}
                              className={`relative ${isPast ? "opacity-80" : ""}`}>
                              <span className={`absolute -left-[27px] top-[18px] w-3 h-3 rounded-full ${dot}`} />
                              {item.kind === "bday" ? (
                                <div data-bday className={`${LIST_CARD} px-4 py-3`}>
                                  <p className="text-xs text-gray-500 dark:text-gray-400">{when}</p>
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold text-gray-900 dark:text-white">
                                    <span>🎂</span>
                                    {item.members.map(bm => (
                                      <span key={bm.id} className="inline-flex items-center gap-1.5">
                                        {bm.photo && <img src={bm.photo} alt="" className="w-5 h-5 rounded-full object-cover" />}
                                        {bm.name}
                                      </span>
                                    ))}
                                    <span className="font-medium text-gray-500 dark:text-gray-400">birthday</span>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <button type="button" data-event onClick={() => openEventById(item.data.id, item.date)}
                                    className={`${LIST_CARD} block w-full text-left pl-4 pr-16 py-3 transition-colors hover:border-indigo-400 dark:hover:border-indigo-500 ${selectedEventId === item.data.id ? "ring-2 ring-indigo-500" : ""}`}>
                                    <span className="block text-xs text-gray-500 dark:text-gray-400">{when}</span>
                                    <span className="block text-sm font-bold text-gray-900 dark:text-white">{name}</span>
                                    {item.data.worshipLeader && <span className="block text-xs text-gray-500 dark:text-gray-400">Led by {item.data.worshipLeader.name}</span>}
                                    {item.data.notes && <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{item.data.notes}</span>}
                                  </button>
                                  <button type="button" title="Copy event details" aria-label="Copy event details"
                                    onClick={() => copyEvent(item.data)}
                                    className="absolute top-1/2 -translate-y-1/2 right-3 w-11 h-11 flex items-center justify-center rounded-xl text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700">
                                    <Copy size={15} />
                                  </button>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              );
            })()
          )}
        </div>

        {/* SIDE PANEL */}
        {selectedScheduleDate && (() => { const _mmdd = selectedScheduleDate.slice(5); const _hasBd = (birthdayMap[_mmdd] ?? []).length > 0; const _hasTasks = myPlannerCards.some(c => c.dueDate === selectedScheduleDate || c.startDate === selectedScheduleDate); return (selectedDateEvents.length > 0 || schedPanelMode === "edit" || _hasBd || _hasTasks); })() && (
          <div className="md:hidden fixed inset-0 bg-black/50 z-40" onClick={closeScheduleEditor} />
        )}
        {selectedScheduleDate && (() => { const _mmdd = selectedScheduleDate.slice(5); const _hasBd = (birthdayMap[_mmdd] ?? []).length > 0; const _hasTasks = myPlannerCards.some(c => c.dueDate === selectedScheduleDate || c.startDate === selectedScheduleDate); return (selectedDateEvents.length > 0 || schedPanelMode === "edit" || _hasBd || _hasTasks); })() && (() => {
          const isDatePast = selectedScheduleDate < todayStr;
          const tasksOnThisDay = myPlannerCards.filter(c => c.dueDate === selectedScheduleDate || c.startDate === selectedScheduleDate);
          const showDayView = (selectedDateEvents.length >= 1 || (birthdayMap[selectedScheduleDate.slice(5)] ?? []).length > 0 || tasksOnThisDay.length > 0) && !selectedEventId && schedPanelMode !== "edit";
          const bdaysOnDate = birthdayMap[selectedScheduleDate.slice(5)] ?? [];
          if (showDayView) {
            const picked = new Date(selectedScheduleDate + "T00:00:00");
            const doneCount = tasksOnThisDay.filter(c => c.completed).length;
            const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
            const counts = [
              selectedDateEvents.length ? plural(selectedDateEvents.length, "event") : "",
              bdaysOnDate.length ? plural(bdaysOnDate.length, "birthday") : "",
              tasksOnThisDay.length ? `${doneCount} of ${plural(tasksOnThisDay.length, "task")} done` : "",
            ].filter(Boolean);
            return (
              // Bottom sheet on phones, side panel on larger screens
              <div role="dialog" aria-label={picked.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
                className="fixed bottom-0 left-0 right-0 z-50 max-h-[86dvh] rounded-t-3xl md:static md:z-auto md:w-80 md:shrink-0 md:rounded-2xl md:max-h-[calc(100dvh-140px)] md:self-start bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl overflow-hidden flex flex-col">
                <div className="md:hidden shrink-0 w-10 h-1 rounded-full mx-auto mt-2 bg-gray-300 dark:bg-gray-600" />
                <div className="shrink-0 flex items-start gap-3 px-4 pt-2 md:pt-4">
                  <span className="min-w-[68px] h-[68px] rounded-2xl bg-indigo-600 text-white flex items-center justify-center text-[40px] leading-none font-extrabold">{picked.getDate()}</span>
                  <div className="flex-1 min-w-0 pt-1">
                    <h3 className="text-lg font-bold text-gray-900 dark:text-white">{picked.toLocaleDateString("en", { weekday: "long" })}</h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400">{picked.toLocaleDateString("en", { month: "long", year: "numeric" })}</p>
                  </div>
                  <button onClick={closeScheduleEditor} aria-label="Close" className={`shrink-0 w-11 h-11 ${TOOL_BTN} ${TOOL_IDLE} !px-0`}><X size={18} /></button>
                </div>
                <div className="shrink-0 flex flex-wrap gap-1.5 px-4 py-3 border-b border-gray-200 dark:border-gray-700">
                  {counts.map(c => <span key={c} className="text-xs font-bold px-2.5 py-1 rounded-full bg-gray-100 dark:bg-gray-700/70 text-gray-700 dark:text-gray-200">{c}</span>)}
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2">
                  {selectedDateEvents.map(ev => {
                    const evName = scheduleName(ev);
                    return (
                      <button key={ev.id} onClick={() => openEventById(ev.id, selectedScheduleDate!)}
                        className={`${DAY_BOX} border-gray-200 dark:border-gray-700 border-l-4 hover:bg-gray-100 dark:hover:bg-gray-700/60 bg-gray-50 dark:bg-gray-700/30 ${eventColor(evName).edge}`}>
                        <span className="flex-1 min-w-0">
                          <span className="block truncate text-sm font-bold text-gray-900 dark:text-white">{evName}</span>
                          {ev.worshipLeader && <span className="block truncate text-xs text-gray-500 dark:text-gray-400">Led by {ev.worshipLeader.name}</span>}
                        </span>
                        <ChevronRight size={16} className="text-gray-400 shrink-0" />
                      </button>
                    );
                  })}

                  {bdaysOnDate.map(bm => {
                    const alreadyGreeted = !!greetedMap[bm.id];
                    const isToday = selectedScheduleDate === todayStr;
                    return (
                      <button key={bm.id} onClick={() => openBdayModal(bm, selectedScheduleDate!)}
                        className={`${DAY_BOX} border-transparent ${alreadyGreeted ? "bg-gray-50 dark:bg-gray-700/30" : "bg-pink-500/10 hover:bg-pink-500/20"}`}>
                        {bm.photo
                          ? <img src={bm.photo} alt="" className="w-10 h-10 shrink-0 rounded-full object-cover" />
                          : <span className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-sm font-bold text-white ${alreadyGreeted ? "bg-gray-400" : "bg-pink-500"}`}>{bm.name[0].toUpperCase()}</span>}
                        <span className="flex-1 min-w-0">
                          <span className="block truncate text-sm font-bold text-gray-900 dark:text-white">{bm.name}</span>
                          <span className="block text-xs text-gray-500 dark:text-gray-400">🎂 {isToday ? "Tap to view birthday greetings" : "See all birthday wishes"}</span>
                        </span>
                        {alreadyGreeted
                          ? <CheckCircle2 size={16} className="text-gray-400 shrink-0" />
                          : isToday ? <Heart size={16} className="text-pink-500 shrink-0" /> : <ChevronRight size={16} className="text-gray-400 shrink-0" />}
                      </button>
                    );
                  })}

                  {tasksOnThisDay.length > 0 && (
                    <>
                      <p className="pt-3 text-xs font-bold text-gray-500 dark:text-gray-400">My tasks</p>
                      {tasksOnThisDay.map(card => (
                        <button key={card.id} title="Open in Ministry Hub"
                          onClick={() => onNavigateToPlanner?.({ boardId: card.boardId, cardId: card.id })}
                          className={`${DAY_BOX} border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/30 hover:bg-gray-100 dark:hover:bg-gray-700/60`}>
                          {card.completed
                            ? <CheckCircle2 size={18} className="shrink-0 text-emerald-500" />
                            : <span className="w-[18px] h-[18px] shrink-0 rounded-full border-2 border-amber-500" />}
                          <span className="flex-1 min-w-0">
                            <span className={`block text-sm font-bold ${card.completed ? "line-through text-gray-400 dark:text-gray-500" : "text-gray-900 dark:text-white"}`}>{card.title}</span>
                            <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{card.boardTitle}</span>
                          </span>
                        </button>
                      ))}
                    </>
                  )}
                </div>

                <div className="shrink-0 px-4 py-3 border-t border-gray-200 dark:border-gray-700">
                  {isDatePast ? (
                    <div className="flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-gray-100 dark:bg-gray-700/60 text-gray-500 dark:text-gray-400 text-sm font-semibold">
                      <Lock size={14} className="shrink-0" /> This date has passed, view only
                    </div>
                  ) : (
                    <button onClick={() => openBlankEventForm(selectedScheduleDate!)}
                      className="w-full flex items-center justify-center gap-2 min-h-[46px] rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white">
                      <Plus size={16} /> Add Another Event
                    </button>
                  )}
                </div>
              </div>
            );
          }
          // Single event panel
          const isServiceEvent = ["sunday service", "midweek service"].includes(editSchedEventName.toLowerCase());
          const dow = selectedScheduleDate ? new Date(selectedScheduleDate + "T00:00:00").getDay() : -1;
          // All schedule writers (including leaders) see the full preset list
          const presets = dow === 0
              ? ["Sunday Service", "Prayer Night", "Worship Night", "Youth Service", "Revival"]
              : ["Midweek Service", "Prayer Night", "Worship Night", "Youth Service", "Revival"];
          const isOnLeave = (memberId: string) => {
            return leaves.some(l => 
              l.memberId === memberId && 
              l.status !== "rejected" && 
              selectedScheduleDate && 
              selectedScheduleDate >= l.startDate && 
              selectedScheduleDate <= l.endDate
            );
          };
          let pickerMembersSource = allMembers;
          if (isServiceEvent) {
            pickerMembersSource = pickerMembersSource.filter(m => 
              !m.name.toLowerCase().includes("ricknel") && 
              !m.name.toLowerCase().includes("angelica")
            );
          }
          const pickerMembers = schedMemberSearch.trim()
            ? pickerMembersSource.filter(m => m.name.toLowerCase().includes(schedMemberSearch.toLowerCase()))
            : pickerMembersSource;
          const copyShownEvent = () => {
            const label = editSchedEventName || "Event";
                    const dateLabel = new Date(selectedScheduleDate + "T00:00:00").toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric" });
                    const isServiceEvtCopy = ["sunday service", "midweek service"].includes(label.toLowerCase());
                    const lines: string[] = [];
                    lines.push(label);
                    lines.push(dateLabel);
                    if (isServiceEvtCopy) {
                      if (editSchedWorshipLeader) { lines.push(""); lines.push(`Worship Leader: ${editSchedWorshipLeader.name}`); }
                      if (editSchedBackupSingers.length > 0) { lines.push(""); lines.push(`Backup Singers: ${editSchedBackupSingers.map(b => b.name).join(", ")}`); }
                      if (editSchedMusicians.length > 0) { lines.push(""); lines.push(`Musicians / Instruments: ${editSchedMusicians.map(m => `${m.name} (${m.role})`).join(", ")}`); }
                      const jSong = allSongs.find(sg => sg.id === editSchedSongLineup.joyful);
                      const sSong = allSongs.find(sg => sg.id === editSchedSongLineup.solemn);
                      if (jSong || sSong) {
                        lines.push(""); lines.push("Song Line-up:");
                        if (jSong) { lines.push(`Joyful: ${toSafeTitle(jSong.title)}${jSong.artist ? ` - ${jSong.artist}` : ""}`); if (jSong.video_url) lines.push(`Link: ${jSong.video_url}`); }
                        if (sSong) { lines.push(""); lines.push(`Solemn: ${toSafeTitle(sSong.title)}${sSong.artist ? ` - ${sSong.artist}` : ""}`); if (sSong.video_url) lines.push(`Link: ${sSong.video_url}`); }
                      }
                    } else {
                      editSchedAssignments.forEach(asgn => { lines.push(""); lines.push(`${asgn.role}: ${asgn.members.map(m => m.name).join(", ") || "(none)"}`); });
                    }
                    if (editSchedNotes) { lines.push(""); lines.push("*Notes:"); lines.push(editSchedNotes); }
navigator.clipboard.writeText(lines.join("\n")).then(() => showToast("success", "Copied to clipboard!"));
          };

          if (schedPanelMode === "view" && editingExisting) {
            const picked = new Date(selectedScheduleDate + "T00:00:00");
            const myUid = getAuth().currentUser?.uid ?? "";
            const acks = editingExisting.lineupAcks ?? [];
            const iHaveAcked = acks.some(a => a.userId === myUid);
            const ackTooltip = acks.length === 0
              ? "Be the first to acknowledge this event"
              : acks.slice(0, 5).map(a => a.userName).join(", ") + (acks.length > 5 ? ` +${acks.length - 5} more` : "");

            const startEditing = () => {
              // Bug fix: always reload form from latest editingExisting data
                        const ev = editingExisting;
                        setEditSchedEventName((ev as any).eventName || (ev.serviceType === "sunday" ? "Sunday Service" : "Midweek Service"));
                        setEditSchedServiceType((ev.serviceType as any) || "sunday");
                        setEditSchedWorshipLeader(ev.worshipLeader ?? null);
                        setEditSchedBackupSingers(ev.backupSingers ?? []);
                        setEditSchedMusicians(ev.musicians ?? []);
                        setEditSchedAssignments(((ev as any).assignments ?? []).map((a: any) => ({ ...a, search: "" })));
                        setEditSchedSongLineup(ev.songLineup ?? {});
                        setEditSchedNotes(ev.notes ?? "");
                        setSchedMemberSearch("");
                        setJoyfulSearch("");
                        setSolemnSearch("");
                        setPendingRolePick(null);
                        setFormStep(0);
                        setFormPick("");
                        setSchedPanelMode("edit");
            };

            const jSong = allSongs.find(sg => sg.id === editSchedSongLineup.joyful);
            const sSong = allSongs.find(sg => sg.id === editSchedSongLineup.solemn);
            const songs = [["Joyful", jSong], ["Solemn", sSong]].filter(x => !!x[1]) as [string, Song][];
            const tabs = [["team", "Team"], ...(isServiceEvent ? [["songs", "Songs"]] : []), ["notes", "Notes"]] as [typeof detailTab, string][];
            const tab = tabs.some(t => t[0] === detailTab) ? detailTab : "team";

            const groups: { title: string; people: { memberId: string; name: string; photo?: string; role: string }[] }[] = (isServiceEvent
              ? [
                  { title: "Worship Leader", people: editSchedWorshipLeader ? [{ ...editSchedWorshipLeader, role: "Worship Leader" }] : [] },
                  { title: "Backup Singers", people: editSchedBackupSingers.map(m => ({ ...m, role: "Backup Singer" })) },
                  { title: "Musicians", people: editSchedMusicians.map(m => ({ ...m, role: m.role || "Musician" })) },
                ].filter(g => g.people.length > 0)
              : editSchedAssignments.map(a => ({ title: a.role, people: a.members.map(m => ({ ...m, role: a.role })) })));

            const author = editingExisting.created_by_name?.trim();
            const authorParts = author ? author.split(/\s+/) : [];
            const authorPhoto = author
              ? allMembers.find(m => m.name?.toLowerCase().startsWith(authorParts[0].toLowerCase()))?.photo || editingExisting.created_by_photo || ""
              : "";
            const bdays = birthdayMap[selectedScheduleDate!.slice(5)] ?? [];

            const lastNotifiedAt = (editingExisting as any).lastNotifiedAt;
            const lastDate = lastNotifiedAt ? new Date(lastNotifiedAt) : null;
            const hoursSince = lastDate ? (Date.now() - lastDate.getTime()) / 3_600_000 : 999;
            const onCooldown = hoursSince < 24;
            const lastLabel = lastDate ? lastDate.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit", hour12: true }) : null;

            return (
              // Bottom sheet on phones, side panel on larger screens
              <div role="dialog" aria-label={editSchedEventName}
                className="fixed bottom-0 left-0 right-0 z-50 max-h-[92dvh] rounded-t-3xl md:static md:z-auto md:w-80 xl:w-96 md:shrink-0 md:rounded-2xl md:max-h-[calc(100dvh-140px)] md:self-start bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl overflow-hidden flex flex-col">
                <div className="md:hidden shrink-0 w-10 h-1 rounded-full mx-auto mt-2 bg-gray-300 dark:bg-gray-600" />

                <div className="shrink-0 flex items-center gap-1 px-3 pt-2">
                  {selectedDateEvents.length >= 1 && (
                    <button onClick={() => { setSelectedEventId(null); setSchedPanelMode("view"); }}
                      className="flex items-center gap-1 min-h-[44px] text-xs font-bold whitespace-nowrap text-gray-500 dark:text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400">
                      <ChevronLeft size={14} /> All events this day
                    </button>
                  )}
                  <span className="flex-1" />
                  {!isDatePast && (
                    <button onClick={() => handleLineupAck(editingExisting.id)} disabled={isAcking} title={ackTooltip} aria-label="Acknowledge" aria-pressed={iHaveAcked}
                      className={`${DETAIL_BTN} px-2 gap-1 ${iHaveAcked ? "!text-pink-500" : ""}`}>
                      <Heart size={16} className={iHaveAcked ? "fill-pink-500" : ""} />
                      {acks.length > 0 && <span className="text-xs font-bold">{acks.length}</span>}
                    </button>
                  )}
                  {!isDatePast && (canWriteSchedule || leaderCanEditEvent) && (
                    <button onClick={startEditing} title="Edit event" aria-label="Edit event" className={DETAIL_BTN}><Pencil size={16} /></button>
                  )}
                  <button onClick={copyShownEvent} title="Copy event details" aria-label="Copy event details" className={DETAIL_BTN}><Copy size={16} /></button>
                  <button onClick={closeScheduleEditor} aria-label="Close" className={DETAIL_BTN}><X size={17} /></button>
                </div>

                <div className="shrink-0 flex items-center gap-3 px-4 pt-2 pb-3">
                  <span className="min-w-[56px] h-14 rounded-2xl bg-indigo-600 text-white flex items-center justify-center text-3xl leading-none font-extrabold">{picked.getDate()}</span>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-lg font-bold leading-tight text-gray-900 dark:text-white break-words">{editSchedEventName}</h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400">{picked.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</p>
                  </div>
                </div>

                <div role="tablist" className="shrink-0 mx-4 mb-3 grid grid-flow-col auto-cols-fr gap-1 p-1 rounded-2xl bg-gray-100 dark:bg-gray-700/60">
                  {tabs.map(([key, label]) => (
                    <button key={key} role="tab" aria-selected={tab === key} onClick={() => setDetailTab(key)}
                      className={`min-h-[40px] rounded-xl text-sm font-bold transition-colors ${tab === key ? "bg-indigo-600 text-white" : "text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"}`}>
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-1 pb-4 space-y-2 border-t border-gray-200 dark:border-gray-700">
                  {tab === "team" && (
                    <>
                      {groups.length === 0 && <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">No one is assigned yet.</p>}
                      {groups.map((g, gi) => (
                        <div key={gi}>
                          <p className="pt-2 pb-1.5 text-xs font-bold text-gray-500 dark:text-gray-400">{g.title}</p>
                          <div className={`${DETAIL_CARD} divide-y divide-gray-200 dark:divide-gray-700`}>
                            {g.people.map((m, i) => {
                              const photo = allMembers.find(mb => mb.id === m.memberId)?.photo || m.photo || "";
                              return (
                                <div key={i} className="flex items-center gap-3 px-3.5 py-2.5">
                                  {photo
                                    ? <img src={photo} alt="" className="w-9 h-9 shrink-0 rounded-full object-cover" />
                                    : <span className="w-9 h-9 shrink-0 rounded-full bg-indigo-500 text-white text-sm font-bold flex items-center justify-center">{m.name[0]}</span>}
                                  <span className="flex-1 min-w-0">
                                    <span className="block truncate text-sm font-bold text-gray-900 dark:text-white">{m.name}</span>
                                    <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{m.role}</span>
                                  </span>
                                </div>
                              );
                            })}
                            {g.people.length === 0 && <p className="px-3.5 py-3 text-xs text-gray-500 dark:text-gray-400">No members assigned</p>}
                          </div>
                        </div>
                      ))}

                      {bdays.length > 0 && <p className="pt-2 text-xs font-bold text-gray-500 dark:text-gray-400">Birthday celebrants</p>}
                      {bdays.map(bm => {
                        const alreadyGreeted = !!greetedMap[bm.id];
                        const isToday = selectedScheduleDate === todayStr;
                        return (
                          <button key={bm.id} onClick={() => openBdayModal(bm, selectedScheduleDate!)}
                            className={`${DAY_BOX} border-transparent ${alreadyGreeted ? "bg-gray-50 dark:bg-gray-700/30" : "bg-pink-500/10 hover:bg-pink-500/20"}`}>
                            {bm.photo
                              ? <img src={bm.photo} alt="" className="w-9 h-9 shrink-0 rounded-full object-cover" />
                              : <span className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-sm font-bold text-white ${alreadyGreeted ? "bg-gray-400" : "bg-pink-500"}`}>{bm.name[0].toUpperCase()}</span>}
                            <span className="flex-1 min-w-0">
                              <span className="block truncate text-sm font-bold text-gray-900 dark:text-white">{bm.name}</span>
                              <span className="block text-xs text-gray-500 dark:text-gray-400">🎂 {isToday ? "Tap to view birthday greetings" : "See all birthday wishes"}</span>
                            </span>
                            {alreadyGreeted
                              ? <CheckCircle2 size={16} className="text-gray-400 shrink-0" />
                              : isToday && <Heart size={16} className="text-pink-500 shrink-0" />}
                          </button>
                        );
                      })}
                    </>
                  )}

                  {tab === "songs" && (
                    songs.length === 0
                      ? <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">No songs in the line-up yet.</p>
                      : <div className={`${DETAIL_CARD} mt-2 divide-y divide-gray-200 dark:divide-gray-700`}>
                          {songs.map(([kind, song]) => {
                            const inner = (
                              <>
                                <span className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center text-sm ${song.video_url ? "bg-indigo-600 text-white" : "bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-300"}`}>{song.video_url ? "▶" : "♪"}</span>
                                <span className="flex-1 min-w-0">
                                  <span className="block text-sm font-bold text-gray-900 dark:text-white">{toSafeTitle(song.title)}</span>
                                  <span className="block text-xs text-gray-500 dark:text-gray-400">{kind}{song.artist ? ` · ${song.artist}` : ""}</span>
                                </span>
                              </>
                            );
                            return song.video_url
                              ? <button key={kind} onClick={() => onOpenVideo?.(song.video_url!)} className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-gray-100 dark:hover:bg-gray-700/60">{inner}</button>
                              : <div key={kind} className="flex items-center gap-3 px-3.5 py-3">{inner}</div>;
                          })}
                        </div>
                  )}

                  {tab === "notes" && (
                    <>
                      <div className={`${DETAIL_CARD} mt-2 px-3.5 py-3`}>
                        {editSchedNotes
                          ? <p className="text-sm leading-relaxed whitespace-pre-wrap break-words text-gray-800 dark:text-gray-200">{editSchedNotes}</p>
                          : <p className="text-sm text-gray-500 dark:text-gray-400">No notes for this event.</p>}
                      </div>
                      {author && (
                        <div className="flex items-center gap-2 pt-1 text-xs text-gray-500 dark:text-gray-400">
                          {authorPhoto && <img src={authorPhoto} alt="" className="w-5 h-5 rounded-full object-cover" />}
                          Posted by {authorParts.length === 1 ? authorParts[0] : `${authorParts[0]} ${authorParts[authorParts.length - 1][0]}.`}
                        </div>
                      )}
                    </>
                  )}

                  {!isDatePast && (canWriteSchedule || leaderCanAddOnDate) && (
                    <button onClick={() => openBlankEventForm(selectedScheduleDate!)}
                      className="w-full flex items-center justify-center gap-2 !mt-4 min-h-[46px] rounded-xl border border-dashed border-gray-300 dark:border-gray-600 text-sm font-bold text-gray-500 dark:text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-400">
                      <Plus size={16} /> Add Another Event
                    </button>
                  )}
                </div>

                {(isDatePast || isAdmin || isLeader) && (
                  <div className="shrink-0 px-4 py-3 border-t border-gray-200 dark:border-gray-700">
                    {isDatePast ? (
                      <div className="flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-gray-100 dark:bg-gray-700/60 text-gray-500 dark:text-gray-400 text-sm font-semibold">
                        <Lock size={14} className="shrink-0" /> This date has passed, view only
                      </div>
                    ) : (
                      <>
                        <div className="flex gap-2">
                          <button onClick={() => setShowEmailPreview(true)} title="Preview email before sending" aria-label="Preview email"
                            className={`w-12 min-h-[46px] shrink-0 ${TOOL_BTN} ${TOOL_IDLE} !px-0`}><Eye size={17} /></button>
                          <button onClick={handleNotifyTeam} disabled={isNotifying || onCooldown}
                            title={onCooldown ? `Already notified today at ${lastLabel} — wait 24h` : "Send schedule email to all team members"}
                            className={`flex-1 flex items-center justify-center gap-2 min-h-[46px] rounded-xl text-sm font-bold ${onCooldown ? "bg-gray-100 dark:bg-gray-700 text-gray-400 dark:text-gray-500 cursor-not-allowed" : "bg-indigo-600 hover:bg-indigo-700 text-white"}`}>
                            {isNotifying
                              ? <><span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />Sending…</>
                              : <><Mail size={16} />{onCooldown ? `Notified at ${lastLabel}` : "Notify Team"}</>}
                          </button>
                        </div>
                        {onCooldown && <p className="pt-1.5 text-center text-xs text-gray-500 dark:text-gray-400">Next notification available in {Math.ceil(24 - hoursSince)}h</p>}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          }
          if (schedPanelMode !== "edit") return null;

          // Add / edit form: one step at a time
          const steps = [["event", "Event"], ["team", "Team"], ...(!editSchedEventName.trim() || isServiceEvent ? [["songs", "Songs"]] : []), ["notes", "Notes"]];
          const stepIndex = Math.min(formStep, steps.length - 1);
          const stepKey = steps[stepIndex][0];
          const goStep = (i: number) => { setFormStep(i); setFormPick(""); };
          const picked = new Date(selectedScheduleDate + "T00:00:00");
          return (
            // Bottom sheet on phones, side panel on larger screens
            <div role="dialog" aria-label={editingExisting ? "Edit Event" : "New Event"}
              className="fixed bottom-0 left-0 right-0 z-50 h-[92dvh] rounded-t-3xl md:static md:z-auto md:w-80 xl:w-96 md:shrink-0 md:rounded-2xl md:h-[calc(100dvh-140px)] md:self-start bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl overflow-hidden flex flex-col">
              <div className="md:hidden shrink-0 w-10 h-1 rounded-full mx-auto mt-2 bg-gray-300 dark:bg-gray-600" />

              <div className="shrink-0 flex items-center gap-1 px-3 pt-2">
                {selectedDateEvents.length >= 1 && selectedEventId && (
                  <button onClick={() => { setSelectedEventId(null); setSchedPanelMode("view"); }}
                    className="flex items-center gap-1 min-h-[44px] text-xs font-bold whitespace-nowrap text-gray-500 dark:text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400">
                    <ChevronLeft size={14} /> All events this day
                  </button>
                )}
                <span className="flex-1" />
                {editingExisting && (
                  <button onClick={copyShownEvent} title="Copy event details" aria-label="Copy event details" className={DETAIL_BTN}><Copy size={16} /></button>
                )}
                <button onClick={closeScheduleEditor} aria-label="Close" className={DETAIL_BTN}><X size={17} /></button>
              </div>

              <div className="shrink-0 flex items-center gap-3 px-4 pt-2 pb-3">
                <span className="min-w-[56px] h-14 rounded-2xl bg-indigo-600 text-white flex items-center justify-center text-3xl leading-none font-extrabold">{picked.getDate()}</span>
                <div className="flex-1 min-w-0">
                  <h3 className="text-lg font-bold leading-tight text-gray-900 dark:text-white">{editingExisting ? "Edit Event" : "New Event"}</h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400">{picked.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</p>
                </div>
              </div>

              <div className="shrink-0 flex gap-1.5 px-4">
                {steps.map(([key, label], i) => (
                  <button key={key} type="button" onClick={() => goStep(i)} aria-current={i === stepIndex ? "step" : undefined}
                    className={`flex-1 min-h-[40px] border-t-4 text-left text-xs font-bold ${i <= stepIndex ? "border-indigo-600" : "border-gray-200 dark:border-gray-700"} ${i === stepIndex ? "text-gray-900 dark:text-white" : "text-gray-500 dark:text-gray-400"}`}>
                    {label}
                  </button>
                ))}
              </div>

              <div key={stepKey} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 border-t border-gray-200 dark:border-gray-700">
                  {stepKey === "event" && (<>
                  {/* Event Name */}
                  <div>
                    <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 mb-2">Event Name</label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {(() => {
                        return presets.map(preset => (
                          <button key={preset} type="button" onClick={() => setEditSchedEventName(preset)}
                            className={`min-h-[40px] px-3.5 rounded-xl text-sm font-bold transition-colors border ${editSchedEventName === preset ? "bg-indigo-600 text-white border-indigo-600" : "border-gray-300 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:border-indigo-400 hover:text-indigo-500"}`}>
                            {eventEmoji(preset)} {preset}
                          </button>
                        ));
                      })()}
                    </div>
                    {/* Custom event name input — available to all schedule writers */}
                    <input
                      type="text" value={editSchedEventName} onChange={e => setEditSchedEventName(e.target.value)}
                      placeholder="Or type a custom event name…"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-400 placeholder-gray-400"
                    />
                  </div>

                  </>)}

                  {stepKey === "team" && !editSchedEventName.trim() && (
                    <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">Choose an event name first.</p>
                  )}
                  {stepKey === "songs" && !isServiceEvent && (
                    <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">Choose an event name first.</p>
                  )}
                  {stepKey === "team" && (<>
                  {/* Grouped Role Assignments — only for NON-service events */}
                  {editSchedEventName.trim() && !isServiceEvent && (
                    <div className="space-y-3">
                      <label className="flex items-center gap-1.5 text-xs font-bold text-gray-500 dark:text-gray-400">
                        <Users size={12} /> Lead Facilitators
                      </label>

                      {/* Existing role assignment groups */}
                      {editSchedAssignments.map((asgn, gi) => {
                        const suggestions = asgn.search.trim()
                          ? allMembers.filter(m =>
                            m.name.toLowerCase().includes(asgn.search.toLowerCase()) &&
                            !asgn.members.some(am => am.memberId === m.id)
                          )
                          : [];
                        return (
                          <div key={gi} className="bg-gray-50 dark:bg-gray-700/40 rounded-xl p-3 border border-gray-100 dark:border-gray-700">
                            {/* Role label row */}
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">{asgn.role}</span>
                              <button onClick={() => setEditSchedAssignments(prev => prev.filter((_, j) => j !== gi))}
                                className="text-gray-300 dark:text-gray-600 hover:text-red-400 transition-colors"><X size={14} /></button>
                            </div>
                            {/* Assigned member chips */}
                            {asgn.members.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 mb-2">
                                {asgn.members.map((m, mi) => (
                                  <span key={mi} className="flex items-center gap-1 bg-white dark:bg-gray-700 border border-indigo-200 dark:border-indigo-700 text-gray-800 dark:text-gray-200 text-xs px-2 py-1 rounded-full">
                                    {m.photo
                                      ? <img src={m.photo} className="w-4 h-4 rounded-full object-cover" alt="" />
                                      : <span className="w-4 h-4 rounded-full bg-indigo-400 flex items-center justify-center text-white text-[9px] font-bold shrink-0">{m.name[0]}</span>
                                    }
                                    {m.name}
                                    <button onClick={() => setEditSchedAssignments(prev => prev.map((a, j) => j === gi ? { ...a, members: a.members.filter((_, k) => k !== mi) } : a))}
                                      className="ml-0.5 text-gray-400 hover:text-red-400 transition-colors"><X size={9} /></button>
                                  </span>
                                ))}
                              </div>
                            )}
                            {/* Per-role member search */}
                            <div className="relative">
                              <input
                                type="text"
                                autoFocus={gi === newGroupFocusIdx}
                                value={asgn.search}
                                onChange={e => setEditSchedAssignments(prev => prev.map((a, j) => j === gi ? { ...a, search: e.target.value } : a))}
                                onFocus={() => { if (gi === newGroupFocusIdx) setNewGroupFocusIdx(null); }}
                                placeholder="Type a name to add…"
                                className="w-full px-3 py-1.5 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-400 placeholder-gray-400"
                              />
                              {/* Auto-suggest dropdown */}
                              {suggestions.length > 0 && (
                                <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-xl shadow-lg z-50 max-h-36 overflow-y-auto">
                                  {suggestions.map(m => {
                                    const memberRole = (m as any).roles?.join(", ") || "Member";
                                    const onLeave = isOnLeave(m.id);
                                    return (
                                      <button key={m.id} type="button"
                                        disabled={onLeave}
                                        onMouseDown={e => e.preventDefault()}
                                        onClick={() => {
                                          setEditSchedAssignments(prev => prev.map((a, j) => j === gi
                                            ? { ...a, members: [...a.members, { memberId: m.id, name: m.name, photo: m.photo, role: memberRole }], search: "" }
                                            : a
                                          ));
                                        }}
                                        className={`w-full flex items-center gap-2.5 px-3 py-2 transition-colors text-left ${
                                          onLeave ? "opacity-50 cursor-not-allowed bg-gray-50 dark:bg-gray-800" : "hover:bg-indigo-50 dark:hover:bg-indigo-900/20"
                                        }`}>
                                        {m.photo
                                          ? <img src={m.photo} className="w-6 h-6 rounded-full object-cover shrink-0" alt="" />
                                          : <div className="w-6 h-6 rounded-full bg-gradient-to-br from-indigo-400 to-purple-500 flex items-center justify-center text-white text-[10px] font-bold shrink-0">{m.name[0]}</div>
                                        }
                                        <div className="min-w-0">
                                          <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                                            {m.name} {onLeave && <span className="ml-1 text-[10px] font-bold text-amber-500">[On Leave]</span>}
                                          </p>
                                          <p className="text-[10px] text-gray-400 truncate">{memberRole}</p>
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {/* Add new role */}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newRoleInput}
                          onChange={e => setNewRoleInput(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === "Enter" && newRoleInput.trim()) {
                              setEditSchedAssignments(prev => {
                                const next = [...prev, { role: newRoleInput.trim(), members: [], search: "" }];
                                setNewGroupFocusIdx(next.length - 1);
                                return next;
                              });
                              setNewRoleInput("");
                            }
                          }}
                          placeholder="Add assignment group (e.g. Food / Beverages)…"
                          className="flex-1 px-3 py-2 rounded-xl border border-dashed border-indigo-300 dark:border-indigo-600 bg-transparent text-sm text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-400 placeholder-gray-400"
                        />
                        <button
                          type="button"
                          disabled={!newRoleInput.trim()}
                          onClick={() => {
                            if (newRoleInput.trim()) {
                              setEditSchedAssignments(prev => {
                                const next = [...prev, { role: newRoleInput.trim(), members: [], search: "" }];
                                setNewGroupFocusIdx(next.length - 1);
                                return next;
                              });
                              setNewRoleInput("");
                            }
                          }}
                          className="px-3 py-2 bg-indigo-600 text-white rounded-xl text-sm font-semibold hover:bg-indigo-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1">
                          <Plus size={14} /> Add
                        </button>
                      </div>
                    </div>
                  )}

                  </>)}

                  {/* Service fields — only for Sunday/Midweek */}
                  {isServiceEvent && (stepKey === "team" || stepKey === "songs") && (() => {
                    // Role-based filtering using exact ROLE_CATEGORIES values
                    const INSTRUMENTALIST_ROLES = ["Drummer", "Bassist", "Rhythm Guitar", "Lead Guitar", "Keys / Pianist"];
                    const isWLRole = (m: typeof allMembers[0]) => m.roles.includes("Worship Leader");
                    const isBSRole = (m: typeof allMembers[0]) => m.roles.includes("Backup Singer");
                    const isMuRole = (m: typeof allMembers[0]) => m.roles.some(r => INSTRUMENTALIST_ROLES.includes(r));
                    // Exclusions: selected members don't appear in other sections
                    const wlCandidates = allMembers.filter(m =>
                      isWLRole(m) &&
                      m.id !== editSchedWorshipLeader?.memberId &&
                      !editSchedBackupSingers.some(b => b.memberId === m.id) &&
                      !editSchedMusicians.some(mu => mu.memberId === m.id)
                    );
                    const bsCandidates = allMembers.filter(m =>
                      isBSRole(m) &&
                      m.id !== editSchedWorshipLeader?.memberId &&
                      !editSchedBackupSingers.some(b => b.memberId === m.id) &&
                      !editSchedMusicians.some(mu => mu.memberId === m.id)
                    );
                    const muCandidates = allMembers.filter(m =>
                      isMuRole(m) &&
                      m.id !== editSchedWorshipLeader?.memberId &&
                      !editSchedBackupSingers.some(b => b.memberId === m.id) &&
                      !editSchedMusicians.some(mu => mu.memberId === m.id)
                    );
                    const isMidweek = editSchedEventName.toLowerCase() === "midweek service";
                    // Helper: check if a song tagged Future Line-Up is eligible (< 7 days old is held in queue, >= 7 days is eligible)
                    const isFutureLineupEligible = (s: typeof allSongs[0]): boolean => {
                      return !isSongFutureLineup(s);
                    };
                    // Filter songs by mood tag, then optionally by search
                    // Songs tagged as Future Line-Up are excluded unless they are ≥ 1 week old
                    const joyfulTagged = allSongs.filter(s => isFutureLineupEligible(s) && s.tags?.some(t => /joyful/i.test(t.name)));
                    const solemnTagged = allSongs.filter(s => isFutureLineupEligible(s) && s.tags?.some(t => /solemn/i.test(t.name)));
                    // Fall back to all eligible songs if no tagged songs found (avoids empty list)
                    const eligibleSongs = allSongs.filter(isFutureLineupEligible);
                    const joyfulBase = joyfulTagged.length > 0 ? joyfulTagged : eligibleSongs;
                    const solemnBase = solemnTagged.length > 0 ? solemnTagged : eligibleSongs;
                    const joyfulSongs = joyfulSearch.trim()
                      ? joyfulBase.filter(s => s.title.toLowerCase().includes(joyfulSearch.toLowerCase()) || s.artist?.toLowerCase().includes(joyfulSearch.toLowerCase()))
                      : joyfulBase;
                    const solemnSongs = solemnSearch.trim()
                      ? solemnBase.filter(s => s.title.toLowerCase().includes(solemnSearch.toLowerCase()) || s.artist?.toLowerCase().includes(solemnSearch.toLowerCase()))
                      : solemnBase;
                    return (
                      <>
                        {stepKey === "team" && (<>
                        {/* ── WORSHIP LEADER ─────────────────────── */}
                        <div>
                          <p className="block text-xs font-bold text-gray-500 dark:text-gray-400 mb-2">Worship Leader</p>
                          {editSchedWorshipLeader && (
                            <div className="flex items-center gap-3 bg-indigo-500/10 dark:bg-indigo-900/30 border border-indigo-300 dark:border-indigo-700 rounded-xl px-3 py-2.5 mb-2">
                              {editSchedWorshipLeader.photo
                                ? <img src={editSchedWorshipLeader.photo} className="w-9 h-9 rounded-full object-cover shrink-0" alt="" />
                                : <div className="w-9 h-9 rounded-full bg-indigo-500 flex items-center justify-center text-white text-sm font-bold shrink-0">{editSchedWorshipLeader.name[0]}</div>
                              }
                              <div className="flex-1 min-w-0">
                                <p className="font-semibold text-sm text-gray-900 dark:text-white truncate">{editSchedWorshipLeader.name}</p>
                                <p className="text-[11px] text-indigo-500 dark:text-indigo-400">Worship Leader</p>
                              </div>
                              <button onClick={() => { setEditSchedWorshipLeader(null); setFormPick(""); }} className="text-gray-400 hover:text-red-400 transition-colors shrink-0"><X size={16} /></button>
                            </div>
                          )}
                          {!editSchedWorshipLeader && (
                            <>
                            <button type="button" onClick={() => setFormPick(formPick === "wl" ? "" : "wl")} aria-expanded={formPick === "wl"} className={FORM_ADD}>
                              {formPick === "wl" ? "Close list" : "+ Add worship leader"}
                            </button>
                            {formPick === "wl" && (
                          <div className="space-y-0.5 max-h-44 overflow-y-auto pr-1">
                            {wlCandidates.map(m => {
                              const memberRoles = ((m as any).roles || []).join(", ") || "Member";
                              const onLeave = isOnLeave(m.id);
                              return (
                                <button key={m.id} type="button"
                                  disabled={onLeave}
                                  onClick={() => setEditSchedWorshipLeader({ memberId: m.id, name: m.name, photo: m.photo, role: "Worship Leader" })}
                                  className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl transition-colors ${
                                    onLeave ? "opacity-50 cursor-not-allowed bg-gray-50 dark:bg-gray-800" : "hover:bg-gray-50 dark:hover:bg-gray-700/60"
                                  }`}>
                                  {m.photo
                                    ? <img src={m.photo} className="w-9 h-9 rounded-full object-cover shrink-0" alt="" />
                                    : <div className="w-9 h-9 rounded-full bg-gradient-to-br from-indigo-400 to-purple-500 flex items-center justify-center text-white text-sm font-bold shrink-0">{m.name[0]}</div>
                                  }
                                  <div className="flex-1 text-left min-w-0">
                                    <p className="font-semibold text-sm truncate text-gray-900 dark:text-white">
                                      {m.name} {onLeave && <span className="ml-1 text-[10px] font-bold text-amber-500">[On Leave]</span>}
                                    </p>
                                    <p className="text-[10px] text-gray-400 truncate">{memberRoles}</p>
                                  </div>
                                  {!onLeave && <Plus size={18} className="text-gray-400 shrink-0" />}
                                </button>
                              );
                            })}
                            {wlCandidates.length === 0 && !editSchedWorshipLeader && <p className="text-xs text-gray-400 italic px-2">No members with Worship Leader role found</p>}
                          </div>
                            )}
                            </>
                          )}
                        </div>

                        {/* ── BACKUP SINGERS ─────────────────────── */}
                        <div>
                          <p className="block text-xs font-bold text-gray-500 dark:text-gray-400 mb-2">Backup Singers</p>
                          {editSchedBackupSingers.length > 0 && (
                            <div className="space-y-1.5 mb-2">
                              {editSchedBackupSingers.map((bs, i) => (
                                <div key={i} className="flex items-center gap-3 bg-pink-500/10 dark:bg-pink-900/20 border border-pink-200 dark:border-pink-800 rounded-xl px-3 py-2">
                                  {bs.photo
                                    ? <img src={bs.photo} className="w-8 h-8 rounded-full object-cover shrink-0" alt="" />
                                    : <div className="w-8 h-8 rounded-full bg-pink-500 flex items-center justify-center text-white text-xs font-bold shrink-0">{bs.name[0]}</div>
                                  }
                                  <p className="flex-1 font-semibold text-sm text-gray-900 dark:text-white truncate">{bs.name}</p>
                                  <span className="text-[11px] font-medium text-pink-500 shrink-0">Backup Singer</span>
                                  <button onClick={() => setEditSchedBackupSingers(prev => prev.filter((_, j) => j !== i))} className="text-gray-300 hover:text-red-400 ml-1 shrink-0"><X size={15} /></button>
                                </div>
                              ))}
                            </div>
                          )}
                          <button type="button" onClick={() => setFormPick(formPick === "bs" ? "" : "bs")} aria-expanded={formPick === "bs"} className={FORM_ADD}>
                              {formPick === "bs" ? "Done adding" : "+ Add backup singer"}
                            </button>
                          {formPick === "bs" && (
                          <div className="space-y-0.5 max-h-36 overflow-y-auto pr-1">
                            {bsCandidates.map(m => {
                              const memberRoles = ((m as any).roles || []).join(", ") || "Member";
                              const onLeave = isOnLeave(m.id);
                              return (
                                <button key={m.id} type="button"
                                  disabled={onLeave}
                                  onClick={() => setEditSchedBackupSingers(prev => [...prev, { memberId: m.id, name: m.name, photo: m.photo, role: "Backup Singer" }])}
                                  className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl transition-colors ${
                                    onLeave ? "opacity-50 cursor-not-allowed bg-gray-50 dark:bg-gray-800" : "hover:bg-gray-50 dark:hover:bg-gray-700/60"
                                  }`}>
                                  {m.photo
                                    ? <img src={m.photo} className="w-9 h-9 rounded-full object-cover shrink-0" alt="" />
                                    : <div className="w-9 h-9 rounded-full bg-gradient-to-br from-pink-400 to-rose-500 flex items-center justify-center text-white text-sm font-bold shrink-0">{m.name[0]}</div>
                                  }
                                  <div className="flex-1 text-left min-w-0">
                                    <p className="font-semibold text-sm truncate text-gray-900 dark:text-white">
                                      {m.name} {onLeave && <span className="ml-1 text-[10px] font-bold text-amber-500">[On Leave]</span>}
                                    </p>
                                    <p className="text-[10px] text-gray-400 truncate">{memberRoles}</p>
                                  </div>
                                  {!onLeave && <Plus size={18} className="text-gray-400 shrink-0" />}
                                </button>
                              );
                            })}
                            {bsCandidates.length === 0 && editSchedBackupSingers.length === 0 && <p className="text-xs text-gray-400 italic px-2">No members with Backup Singer role found</p>}
                          </div>
                          )}
                        </div>

                        {/* ── MUSICIANS / INSTRUMENTS ─────────────── */}
                        <div>
                          <p className="block text-xs font-bold text-gray-500 dark:text-gray-400 mb-2">Musicians / Instruments</p>

                          {/* ── Template picker row ── */}
                          <div className="mb-3 rounded-xl overflow-hidden border border-gray-100 dark:border-white/[0.08] bg-gray-50 dark:bg-gray-800/60">
                            {/* Header: label + Manual Assign pill */}
                            <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
                              <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest">Team Template</p>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = !assignMusiciansManual;
                                  setAssignMusiciansManual(next);
                                  if (next) {
                                    setSelectedTemplateId("");
                                  } else {
                                    setEditSchedMusicians([]);
                                    setSelectedTemplateId("");
                                  }
                                }}
                                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold transition-all ${
                                  assignMusiciansManual
                                    ? "bg-indigo-600 text-white shadow-sm"
                                    : "bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400"
                                }`}
                              >
                                <div className={`w-2 h-2 rounded-full ${assignMusiciansManual ? "bg-white" : "bg-gray-400 dark:bg-gray-500"}`} />
                                Manual Assign
                              </button>
                            </div>
                            {/* Template options — hidden in manual mode */}
                            {!assignMusiciansManual && (
                              <div className="px-3 pb-3 space-y-1">
                                {teamTemplates.length === 0 ? (
                                  <div className="flex items-center justify-between py-2">
                                    <span className="text-xs text-gray-400 dark:text-gray-500 italic">No templates yet</span>
                                    <button type="button" onClick={() => setShowTemplateSettings(true)} className="text-[11px] font-bold text-indigo-500 hover:text-indigo-400 transition-colors">+ Create one</button>
                                  </div>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => { setSelectedTemplateId(""); setEditSchedMusicians([]); }}
                                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left transition-all ${selectedTemplateId === "" ? "bg-indigo-600 text-white shadow-sm" : "bg-white dark:bg-gray-700/60 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-100 dark:border-gray-600/50"}`}
                                    >
                                      <div className={`w-3 h-3 rounded-full border-2 shrink-0 flex items-center justify-center ${selectedTemplateId === "" ? "border-white" : "border-gray-300 dark:border-gray-500"}`}>
                                        {selectedTemplateId === "" && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                                      </div>
                                      <span className="text-xs font-medium">No template</span>
                                    </button>
                                    {teamTemplates.map(t => (
                                      <div key={t.id} className="relative flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => { setSelectedTemplateId(t.id); setEditSchedMusicians([...t.musicians]); setDeletingTemplateId(null); }}
                                          className={`flex-1 flex items-center gap-2.5 px-3 py-2 rounded-xl text-left transition-all ${selectedTemplateId === t.id ? "bg-indigo-600 text-white shadow-sm" : "bg-white dark:bg-gray-700/60 text-gray-900 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-100 dark:border-gray-600/50"}`}
                                        >
                                          <div className={`w-3 h-3 rounded-full border-2 shrink-0 flex items-center justify-center ${selectedTemplateId === t.id ? "border-white" : "border-gray-300 dark:border-gray-500"}`}>
                                            {selectedTemplateId === t.id && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                                          </div>
                                          <div className="flex-1 min-w-0">
                                            <span className="text-sm font-semibold block truncate">{t.name}</span>
                                            <span className={`text-[10px] block ${selectedTemplateId === t.id ? "text-indigo-200" : "text-gray-400 dark:text-gray-500"}`}>{t.musicians.length} musician{t.musicians.length !== 1 ? "s" : ""}</span>
                                          </div>
                                        </button>
                                        {/* Inline delete — first tap shows confirm (red), second tap deletes */}
                                        <button
                                          type="button"
                                          title={deletingTemplateId === t.id ? "Tap again to confirm delete" : "Delete template"}
                                          onClick={async () => {
                                            if (deletingTemplateId !== t.id) {
                                              setDeletingTemplateId(t.id);
                                              // Auto-dismiss confirm after 3s
                                              setTimeout(() => setDeletingTemplateId(prev => prev === t.id ? null : prev), 3000);
                                            } else {
                                              await deleteDoc(doc(db, "team_templates", t.id));
                                              if (selectedTemplateId === t.id) { setSelectedTemplateId(""); setEditSchedMusicians([]); }
                                              setDeletingTemplateId(null);
                                              fetchTeamTemplates();
                                            }
                                          }}
                                          className={`shrink-0 w-7 h-7 flex items-center justify-center rounded-lg transition-all ${
                                            deletingTemplateId === t.id
                                              ? "bg-red-500 text-white shadow-sm"
                                              : "bg-gray-100 dark:bg-gray-700 text-gray-400 hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                                          }`}
                                        >
                                          <Trash2 size={12} />
                                        </button>
                                      </div>
                                    ))}
                                  </>
                                )}
                              </div>
                            )}
                          </div>


                          {/* Selected musicians (from template or manual) */}
                          {editSchedMusicians.length > 0 && (
                            <div className="space-y-1.5 mb-2">
                              {editSchedMusicians.map((mu, i) => {
                                // Fallback: look up live photo from allMembers if template stripped it
                                const livePhoto = mu.photo || allMembers.find(m => m.id === mu.memberId)?.photo || "";
                                return (
                                <div key={i} className="flex items-center gap-3 bg-indigo-600/10 dark:bg-indigo-900/30 border border-indigo-200 dark:border-indigo-700 rounded-xl px-3 py-2">
                                  {livePhoto
                                    ? <img src={livePhoto} className="w-8 h-8 rounded-full object-cover shrink-0" alt="" />
                                    : <div className="w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center text-white text-xs font-bold shrink-0">{mu.name[0]}</div>
                                  }
                                  <div className="flex-1 min-w-0">
                                    <p className="font-semibold text-sm text-gray-900 dark:text-white truncate">{mu.name}</p>
                                    <p className="text-[11px] text-indigo-500 dark:text-indigo-400 truncate">{mu.role}</p>
                                  </div>
                                  <button onClick={() => setEditSchedMusicians(prev => prev.filter((_, j) => j !== i))} className="text-gray-400 hover:text-red-400 shrink-0"><X size={15} /></button>
                                </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Manual picker — shown only when Assign Manual is checked */}
                          {assignMusiciansManual && (
                            <>
                            <button type="button" onClick={() => setFormPick(formPick === "mu" ? "" : "mu")} aria-expanded={formPick === "mu"} className={FORM_ADD}>
                              {formPick === "mu" ? "Done adding" : "+ Add musician"}
                            </button>
                            {formPick === "mu" && (
                            <div className="space-y-0.5 max-h-52 overflow-y-auto pr-1">
                            {muCandidates.map(m => {
                                const allRoles: string[] = ((m as any).roles || []).filter((r: string) => r.trim());
                                const instrumentRoles = allRoles.filter(r => INSTRUMENTALIST_ROLES.includes(r));
                                const memberRoles = instrumentRoles.length > 0 ? instrumentRoles : allRoles;
                                const isPending = pendingRolePick?.m.id === m.id;
                                const onLeave = isOnLeave(m.id);
                                return (
                                  <div key={m.id}>
                                    <button type="button"
                                      disabled={onLeave}
                                      onClick={() => {
                                        if (memberRoles.length <= 1) {
                                          setEditSchedMusicians(prev => [...prev, { memberId: m.id, name: m.name, photo: m.photo, role: memberRoles[0] || "Musician" }]);
                                          setPendingRolePick(null);
                                        } else {
                                          setPendingRolePick(isPending ? null : { m, roles: memberRoles });
                                        }
                                      }}
                                      className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl transition-colors ${
                                        onLeave ? "opacity-50 cursor-not-allowed bg-gray-50 dark:bg-gray-800" :
                                        isPending ? "bg-indigo-50 dark:bg-indigo-900/30" : "hover:bg-gray-50 dark:hover:bg-gray-700/60"
                                      }`}>
                                      {m.photo
                                        ? <img src={m.photo} className="w-9 h-9 rounded-full object-cover shrink-0" alt="" />
                                        : <div className="w-9 h-9 rounded-full bg-gradient-to-br from-violet-400 to-indigo-600 flex items-center justify-center text-white text-sm font-bold shrink-0">{m.name[0]}</div>
                                      }
                                      <div className="flex-1 text-left min-w-0">
                                        <p className="font-semibold text-sm truncate text-gray-900 dark:text-white">
                                          {m.name} {onLeave && <span className="ml-1 text-[10px] font-bold text-amber-500">[On Leave]</span>}
                                        </p>
                                        <p className="text-[10px] text-gray-400 truncate">{memberRoles.join(", ") || "Musician"}</p>
                                      </div>
                                      {!onLeave && (
                                        memberRoles.length > 1
                                          ? <span className="text-[10px] text-indigo-400 shrink-0 font-medium">{isPending ? "▲ pick role" : "▼ pick role"}</span>
                                          : <Plus size={18} className="text-gray-400 shrink-0" />
                                      )}
                                    </button>
                                    {isPending && (
                                      <div className="px-2.5 pb-2 pt-1 flex flex-wrap gap-1.5">
                                        {memberRoles.map(role => (
                                          <button key={role} type="button"
                                            onClick={() => {
                                              setEditSchedMusicians(prev => [...prev, { memberId: m.id, name: m.name, photo: m.photo, role }]);
                                              setPendingRolePick(null);
                                            }}
                                            className="px-2.5 py-1 text-[11px] font-medium rounded-full bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-200 dark:hover:bg-indigo-800 transition-colors border border-indigo-200 dark:border-indigo-700">
                                            {role}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                              {muCandidates.length === 0 && editSchedMusicians.length === 0 && <p className="text-xs text-gray-400 italic px-2">No members with instrument roles found</p>}
                            </div>
                            )}
                            </>
                          )}
                        </div>

                        </>)}
                        {/* ── SONG LINE-UP ─────────────────────────── */}
                        {stepKey === "songs" && (
                        <div>
                          <p className="block text-xs font-bold text-gray-500 dark:text-gray-400 mb-2">Song Line-Up</p>
                          <div className="flex items-start gap-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 rounded-xl px-3 py-2.5 mb-3 text-xs text-amber-700 dark:text-amber-400">
                            <BookOpen size={14} className="shrink-0" />
                            <span>Add new songs in <strong className="text-amber-800 dark:text-amber-300">Song Management</strong> before building the lineup, especially for new songs.</span>
                          </div>

                          {/* Joyful — hidden for Midweek Service */}
                          {!isMidweek && (
                            <div className="mb-3">
                              <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 mb-1.5 flex items-center gap-1.5"><Sun size={12} /> JOYFUL <span className="text-gray-400 font-normal normal-case">(pick one)</span></p>
                              {editSchedSongLineup.joyful ? (
                              <div className={`${DETAIL_CARD} flex items-center gap-3 px-3.5 py-2.5`}>
                                <span className="w-10 h-10 shrink-0 rounded-xl bg-indigo-600 text-white flex items-center justify-center">♪</span>
                                <span className="flex-1 min-w-0">
                                  <span className="block truncate text-sm font-bold text-gray-900 dark:text-white">{toSafeTitle(allSongs.find(sg => sg.id === editSchedSongLineup.joyful)?.title ?? "Unknown song")}</span>
                                  <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{allSongs.find(sg => sg.id === editSchedSongLineup.joyful)?.artist}</span>
                                </span>
                                <button type="button" aria-label="Remove joyful song" onClick={() => { setEditSchedSongLineup(prev => ({ ...prev, joyful: undefined })); setFormPick(""); }} className="w-10 h-10 shrink-0 flex items-center justify-center text-gray-400 hover:text-red-400"><X size={16} /></button>
                              </div>
                            ) : (
                              <>
                                <button type="button" onClick={() => setFormPick(formPick === "joyful" ? "" : "joyful")} aria-expanded={formPick === "joyful"} className={FORM_ADD}>
                              {formPick === "joyful" ? "Close list" : "+ Choose joyful song"}
                            </button>
                                {formPick === "joyful" && (
                                  <div>
                                    <input type="text" value={joyfulSearch} onChange={e => setJoyfulSearch(e.target.value)}
                                placeholder="Search joyful songs…"
                                className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700/50 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 placeholder-gray-400 mb-2" />
                              <div className="space-y-0.5 max-h-40 overflow-y-auto pr-1">
                                {joyfulSongs.map(sg => (
                                  <button key={sg.id} type="button"
                                    onClick={() => setEditSchedSongLineup(prev => ({ ...prev, joyful: prev.joyful === sg.id ? undefined : sg.id }))}
                                    className={`w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl text-sm transition-colors ${editSchedSongLineup.joyful === sg.id ? "bg-amber-500 text-white" : "hover:bg-gray-50 dark:hover:bg-gray-700/60 text-gray-900 dark:text-white"}`}>
                                    <div className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${editSchedSongLineup.joyful === sg.id ? "border-white" : "border-gray-300 dark:border-gray-500"}`}>
                                      {editSchedSongLineup.joyful === sg.id && <div className="w-2 h-2 rounded-full bg-white" />}
                                    </div>
                                    <div className="flex-1 text-left min-w-0">
                                      <p className="font-medium truncate">{sg.title}</p>
                                      {sg.artist && <p className={`text-[11px] truncate ${editSchedSongLineup.joyful === sg.id ? "text-amber-100" : "text-gray-400"}`}>{sg.artist}</p>}
                                    </div>
                                  </button>
                                ))}
                              </div>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                          )}

                          {/* Solemn */}
                          <div>
                            <p className="text-xs font-semibold text-indigo-500 dark:text-indigo-400 mb-1.5 flex items-center gap-1.5"><Music size={12} /> SOLEMN <span className="text-gray-400 font-normal normal-case">(pick one)</span></p>
                            {editSchedSongLineup.solemn ? (
                              <div className={`${DETAIL_CARD} flex items-center gap-3 px-3.5 py-2.5`}>
                                <span className="w-10 h-10 shrink-0 rounded-xl bg-indigo-600 text-white flex items-center justify-center">♪</span>
                                <span className="flex-1 min-w-0">
                                  <span className="block truncate text-sm font-bold text-gray-900 dark:text-white">{toSafeTitle(allSongs.find(sg => sg.id === editSchedSongLineup.solemn)?.title ?? "Unknown song")}</span>
                                  <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{allSongs.find(sg => sg.id === editSchedSongLineup.solemn)?.artist}</span>
                                </span>
                                <button type="button" aria-label="Remove solemn song" onClick={() => { setEditSchedSongLineup(prev => ({ ...prev, solemn: undefined })); setFormPick(""); }} className="w-10 h-10 shrink-0 flex items-center justify-center text-gray-400 hover:text-red-400"><X size={16} /></button>
                              </div>
                            ) : (
                              <>
                                <button type="button" onClick={() => setFormPick(formPick === "solemn" ? "" : "solemn")} aria-expanded={formPick === "solemn"} className={FORM_ADD}>
                              {formPick === "solemn" ? "Close list" : "+ Choose solemn song"}
                            </button>
                                {formPick === "solemn" && (
                                  <div>
                                    <input type="text" value={solemnSearch} onChange={e => setSolemnSearch(e.target.value)}
                              placeholder="Search solemn songs…"
                              className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700/50 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 placeholder-gray-400 mb-2" />
                            <div className="space-y-0.5 max-h-40 overflow-y-auto pr-1">
                              {solemnSongs.map(sg => (
                                <button key={sg.id} type="button"
                                  onClick={() => setEditSchedSongLineup(prev => ({ ...prev, solemn: prev.solemn === sg.id ? undefined : sg.id }))}
                                  className={`w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl text-sm transition-colors ${editSchedSongLineup.solemn === sg.id ? "bg-indigo-600 text-white" : "hover:bg-gray-50 dark:hover:bg-gray-700/60 text-gray-900 dark:text-white"}`}>
                                  <div className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${editSchedSongLineup.solemn === sg.id ? "border-white" : "border-gray-300 dark:border-gray-500"}`}>
                                    {editSchedSongLineup.solemn === sg.id && <div className="w-2 h-2 rounded-full bg-white" />}
                                  </div>
                                  <div className="flex-1 text-left min-w-0">
                                    <p className="font-medium truncate">{toSafeTitle(sg.title)}</p>
                                    {sg.artist && <p className={`text-[11px] truncate ${editSchedSongLineup.solemn === sg.id ? "text-indigo-200" : "text-gray-400"}`}>{sg.artist}</p>}
                                  </div>
                                </button>
                              ))}
                            </div>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                        )}
                      </>
                    );
                  })()}

                  {stepKey === "notes" && (<>
                  {/* Notes */}
                  <div>
                    <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 mb-2">Notes / Announcements</label>
                    <AutoTextarea
                      value={editSchedNotes}
                      onChange={e => setEditSchedNotes(e.target.value)}
                      minRows={3}
                      maxRows={8}
                      placeholder="Add notes, reminders, or announcements…"
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-400 placeholder-gray-400"
                    />
                  </div>

                  </>)}
              </div>

              {!isDatePast && (
                <div className="shrink-0 px-4 py-3 border-t border-gray-200 dark:border-gray-700">
                  <div className="flex gap-2">
                    {stepIndex > 0 && (
                      <button type="button" onClick={() => goStep(stepIndex - 1)} className="w-24 min-h-[46px] shrink-0 rounded-xl text-sm font-bold bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700">Back</button>
                    )}
                    {stepIndex < steps.length - 1 ? (
                      <button type="button" onClick={() => goStep(stepIndex + 1)} className="flex-1 min-h-[46px] rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white">
                        Next: {steps[stepIndex + 1][1]}
                      </button>
                    ) : (
                      <button
                        onClick={() => { setPreviewTab("summary"); setShowPreviewBeforeSave(true); }}
                        disabled={isSavingSchedule}
                        className="flex-1 min-h-[46px] flex items-center justify-center gap-2 rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60">
                        <Eye size={16} />
                        {editingExisting ? "Review & Update" : "Review & Save"}
                      </button>
                    )}
                  </div>
                  {editingExisting && stepIndex === steps.length - 1 && (
                    <button onClick={handleDeleteSchedule} className="w-full min-h-[40px] mt-1 text-red-500 hover:text-red-600 text-sm font-bold rounded-xl hover:bg-red-50 dark:hover:bg-red-900/20">
                      Remove Event
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </div>
    </div>

    {/* ── Pre-Save Event Preview Modal ───────────────────────────────────── */}
    {showPreviewBeforeSave && (() => {
      const _evName = editSchedEventName || "Worship Event";
      const _date = selectedScheduleDate || "";
      const dateLabel = _date ? new Date(_date + "T00:00:00").toLocaleDateString("en", { weekday: "long", year: "numeric", month: "long", day: "numeric" }) : "—";
      const st = editSchedServiceType || "";
      const _isStandardSvc = ["sunday service", "midweek service"].includes(_evName.trim().toLowerCase());
      const serviceLabel = _isStandardSvc
        ? (st === "sunday" ? "Sunday Service" : st === "midweek" ? "Mid-Week Service" : "Event")
        : "Event";
      const jSong = allSongs.find(sg => sg.id === editSchedSongLineup.joyful);
      const sSong = allSongs.find(sg => sg.id === editSchedSongLineup.solemn);
      return (
        <div className="fixed inset-0 z-[700] flex items-center justify-center bg-black/60 backdrop-blur-md px-4 py-8" style={{ touchAction: "none", overscrollBehavior: "none" }} onClick={() => setShowPreviewBeforeSave(false)}>
          <div
            className="relative w-full max-w-[460px] flex flex-col bg-white dark:bg-gray-900 rounded-2xl overflow-hidden shadow-2xl ring-1 ring-black/20"
            onClick={e => e.stopPropagation()}
            style={{ maxHeight: "min(80dvh, 680px)" }}
          >
            {/* ── Header ── */}
            <div className="shrink-0 bg-gradient-to-135 bg-gradient-to-br from-violet-600 via-indigo-600 to-blue-600 px-5 py-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                    <Eye size={15} className="text-white" />
                  </div>
                  <div>
                    <p className="text-white font-extrabold text-sm tracking-tight leading-tight">Review Before Saving</p>
                    <p className="text-indigo-200 text-[11px] mt-0.5">Check everything looks right</p>
                  </div>
                </div>
                <button onClick={() => setShowPreviewBeforeSave(false)} className="w-7 h-7 flex items-center justify-center rounded-lg bg-white/20 hover:bg-white/30 text-white transition-all">
                  <X size={14} />
                </button>
              </div>
              {/* Tabs */}
              <div className="flex gap-1 bg-white/10 rounded-xl p-1">
                {(["summary", "email"] as const).map(tab => (
                  <button
                    key={tab}
                    onClick={() => setPreviewTab(tab)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      previewTab === tab ? "bg-white text-violet-700 shadow-sm" : "text-white/70 hover:text-white"
                    }`}
                  >
                    {tab === "summary" ? "📋 Event Summary" : "📧 Email Preview"}
                  </button>
                ))}
              </div>
            </div>

            {/* ── Scrollable Body ── */}
            <div className="flex-1 overflow-y-auto" style={{ WebkitOverflowScrolling: "touch", touchAction: "pan-y", overscrollBehavior: "contain" }}>

              {/* ── SUMMARY TAB ── */}
              {previewTab === "summary" && (
                <div className="p-4 space-y-3">
                  {/* Event name + date */}
                  <div className="rounded-2xl bg-gradient-to-br from-violet-50 to-indigo-50 dark:from-violet-900/20 dark:to-indigo-900/20 border border-violet-100 dark:border-violet-700/30 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-block text-[10px] font-bold text-violet-600 dark:text-violet-400 uppercase tracking-widest mb-1">{serviceLabel}</span>
                        <h3 className="font-extrabold text-lg text-gray-900 dark:text-white leading-tight">{_evName}</h3>
                        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 flex items-center gap-1.5"><span>📅</span>{dateLabel}</p>
                      </div>
                      <div className="text-3xl shrink-0">{eventEmoji(_evName)}</div>
                    </div>
                  </div>

                  {/* Worship Leader */}
                  {editSchedWorshipLeader && (() => {
                    const wlPhoto = editSchedWorshipLeader.photo || allMembers.find(m => m.id === editSchedWorshipLeader.memberId)?.photo || "";
                    return (
                      <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-white/[0.08] p-3">
                        <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-2">🎤 Worship Leader</p>
                        <div className="flex items-center gap-3">
                          {wlPhoto
                            ? <img src={wlPhoto} className="w-10 h-10 rounded-full object-cover ring-2 ring-violet-300 dark:ring-violet-600" alt="" />
                            : <div className="w-10 h-10 rounded-full bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center text-white font-bold text-sm ring-2 ring-violet-300 dark:ring-violet-600">{editSchedWorshipLeader.name[0]}</div>
                          }
                          <div>
                            <span className="font-bold text-sm text-gray-900 dark:text-white block">{editSchedWorshipLeader.name}</span>
                            <span className="text-[11px] text-violet-500 dark:text-violet-400">Worship Leader</span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Backup Singers */}
                  {editSchedBackupSingers.length > 0 && (
                    <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-white/[0.08] p-3">
                      <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-2.5">🎙️ Backup Singers</p>
                      <div className="space-y-2">
                        {editSchedBackupSingers.map((m, i) => {
                          const bsPhoto = m.photo || allMembers.find(mb => mb.id === m.memberId)?.photo || "";
                          return (
                            <div key={i} className="flex items-center gap-2.5">
                              {bsPhoto
                                ? <img src={bsPhoto} className="w-8 h-8 rounded-full object-cover shrink-0 ring-1 ring-pink-200 dark:ring-pink-700" alt="" />
                                : <div className="w-8 h-8 rounded-full bg-gradient-to-br from-pink-500 to-rose-500 text-white flex items-center justify-center text-xs font-bold shrink-0">{m.name[0]}</div>
                              }
                              <div className="min-w-0">
                                <span className="text-sm font-semibold text-gray-900 dark:text-white block truncate">{m.name}</span>
                                {m.role && <span className="text-[11px] text-pink-500 dark:text-pink-400">{m.role}</span>}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Musicians */}
                  {editSchedMusicians.length > 0 && (
                    <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-white/[0.08] p-3">
                      <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-2.5">🎸 Musicians</p>
                      <div className="space-y-2">
                        {editSchedMusicians.map((m, i) => {
                          const muPhoto = m.photo || allMembers.find(mb => mb.id === m.memberId)?.photo || "";
                          return (
                            <div key={i} className="flex items-center gap-2.5">
                              {muPhoto
                                ? <img src={muPhoto} className="w-8 h-8 rounded-full object-cover shrink-0 ring-1 ring-indigo-200 dark:ring-indigo-700" alt="" />
                                : <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-blue-600 text-white flex items-center justify-center text-xs font-bold shrink-0">{m.name[0]}</div>
                              }
                              <span className="text-sm font-semibold text-gray-900 dark:text-white min-w-0 flex-1 truncate">{m.name}</span>
                              <span className="text-[11px] font-medium text-indigo-500 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/40 px-2 py-0.5 rounded-full shrink-0">{m.role}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Other Assignments */}
                  {editSchedAssignments.filter(a => a.members.length > 0).length > 0 && (
                    <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-white/[0.08] p-3">
                      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">👥 Other Roles</p>
                      <div className="space-y-2">
                        {editSchedAssignments.filter(a => a.members.length > 0).map((asgn, i) => (
                          <div key={i}>
                            <p className="text-[10px] font-bold text-violet-500 dark:text-violet-400 uppercase tracking-wide">{asgn.role}</p>
                            <p className="text-sm text-gray-800 dark:text-gray-200">{asgn.members.map(m => m.name).join(", ")}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Song Lineup */}
                  {(jSong || sSong) && (
                    <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-white/[0.08] p-3">
                      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">🎵 Song Lineup</p>
                      <div className="space-y-1.5">
                        {sSong && (
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 text-[10px] font-bold uppercase tracking-wide shrink-0">Solemn</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white truncate">{toSafeTitle(sSong.title)}</span>
                          </div>
                        )}
                        {jSong && (
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-full bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300 text-[10px] font-bold uppercase tracking-wide shrink-0">Joyful</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white truncate">{toSafeTitle(jSong.title)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Notes */}
                  {editSchedNotes?.trim() && (
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-700/30 p-3">
                      <p className="text-[10px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-widest mb-1.5">📝 Notes</p>
                      <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap leading-relaxed">{editSchedNotes.trim()}</p>
                    </div>
                  )}
                </div>
              )}

              {/* ── EMAIL TAB ── */}
              {previewTab === "email" && (
                <div style={{ background: "#f1f5f9", padding: "16px 12px", fontFamily: "'Segoe UI', Arial, sans-serif", minHeight: "100%" }}>
                  <div style={{ background: "#ffffff", borderRadius: 14, overflow: "hidden", border: "1px solid #e2e8f0", boxShadow: "0 2px 12px rgba(0,0,0,0.06)" }}>
                    <div style={{ background: "linear-gradient(135deg,#6d28d9,#4f46e5)", padding: "22px 20px", textAlign: "center" }}>
                      <div style={{ fontSize: 32, marginBottom: 6 }}>🎵</div>
                      <div style={{ color: "#fff", fontSize: 19, fontWeight: 800 }}>WorshipFlow</div>
                      <div style={{ color: "#ddd6fe", fontSize: 11, marginTop: 4, letterSpacing: "0.5px", textTransform: "uppercase" }}>Team Schedule Update</div>
                    </div>
                    <div style={{ padding: "18px 18px 14px" }}>
                      <p style={{ color: "#475569", fontSize: 13, margin: "0 0 14px", lineHeight: 1.6 }}>🎉 <strong style={{ color: "#1e293b" }}>A leader</strong> has scheduled a new event for your team.</p>
                      <div style={{ background: "#f8fafc", borderRadius: 10, border: "1px solid #e2e8f0", padding: "12px 14px" }}>
                        <div style={{ fontSize: 10, color: "#6d28d9", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 3 }}>{serviceLabel}</div>
                        <div style={{ color: "#0f172a", fontSize: 16, fontWeight: 800, marginBottom: 12 }}>{_evName}</div>
                        <div style={{ paddingTop: 8, paddingBottom: 8, borderTop: "1px solid #e2e8f0" }}>
                          <div style={{ color: "#94a3b8", fontSize: 10, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>📅 Date</div>
                          <div style={{ color: "#1e293b", fontSize: 13, fontWeight: 600, marginTop: 3 }}>{dateLabel}</div>
                        </div>
                        {editSchedWorshipLeader && (
                          <div style={{ paddingTop: 8, paddingBottom: 8, borderTop: "1px solid #e2e8f0" }}>
                            <div style={{ color: "#94a3b8", fontSize: 10, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>🎤 Worship Leader</div>
                            <div style={{ color: "#1e293b", fontSize: 13, fontWeight: 600, marginTop: 3 }}>{editSchedWorshipLeader.name}</div>
                          </div>
                        )}
                        {editSchedBackupSingers.length > 0 && (
                          <div style={{ paddingTop: 8, paddingBottom: 8, borderTop: "1px solid #e2e8f0" }}>
                            <div style={{ color: "#94a3b8", fontSize: 10, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>🎙️ Backup Singers</div>
                            {editSchedBackupSingers.map((m, i) => <div key={i} style={{ color: "#1e293b", fontSize: 12, fontWeight: 500, marginTop: 3 }}>{m.name}{m.role ? <span style={{ color: "#7c3aed", fontSize: 10, marginLeft: 4 }}>({m.role})</span> : null}</div>)}
                          </div>
                        )}
                        {editSchedMusicians.length > 0 && (
                          <div style={{ paddingTop: 8, paddingBottom: 8, borderTop: "1px solid #e2e8f0" }}>
                            <div style={{ color: "#94a3b8", fontSize: 10, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>🎸 Musicians</div>
                            {editSchedMusicians.map((m, i) => <div key={i} style={{ color: "#1e293b", fontSize: 12, fontWeight: 500, marginTop: 3 }}>{m.name}{m.role ? <span style={{ color: "#0891b2", fontSize: 10, marginLeft: 4 }}>({m.role})</span> : null}</div>)}
                          </div>
                        )}
                        {editSchedAssignments.filter(a => a.members.length > 0).length > 0 && (
                          <div style={{ paddingTop: 8, paddingBottom: 8, borderTop: "1px solid #e2e8f0" }}>
                            <div style={{ color: "#94a3b8", fontSize: 10, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>👥 Other Roles</div>
                            {editSchedAssignments.filter(a => a.members.length > 0).map((asgn, gi) => (
                              <div key={gi} style={{ marginTop: 6 }}>
                                <div style={{ color: "#6d28d9", fontSize: 10, fontWeight: 700, textTransform: "uppercase" }}>{asgn.role}</div>
                                {asgn.members.map((m, mi) => <div key={mi} style={{ color: "#1e293b", fontSize: 12, fontWeight: 500, marginTop: 2 }}>{m.name}</div>)}
                              </div>
                            ))}
                          </div>
                        )}
                        {(sSong || jSong) && (
                          <div style={{ paddingTop: 8, paddingBottom: 8, borderTop: "1px solid #e2e8f0" }}>
                            <div style={{ color: "#94a3b8", fontSize: 10, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>🎵 Song Lineup</div>
                            {sSong && <div style={{ color: "#1e293b", fontSize: 12, fontWeight: 500, marginTop: 4 }}><span style={{ background: "#ede9fe", color: "#6d28d9", fontSize: 9, fontWeight: 700, textTransform: "uppercase", padding: "2px 6px", borderRadius: 4, marginRight: 5 }}>Solemn</span>{toSafeTitle(sSong.title)}</div>}
                            {jSong && <div style={{ color: "#1e293b", fontSize: 12, fontWeight: 500, marginTop: 4 }}><span style={{ background: "#dcfce7", color: "#166534", fontSize: 9, fontWeight: 700, textTransform: "uppercase", padding: "2px 6px", borderRadius: 4, marginRight: 5 }}>Joyful</span>{toSafeTitle(jSong.title)}</div>}
                          </div>
                        )}
                        {editSchedNotes?.trim() && (
                          <div style={{ paddingTop: 8, borderTop: "1px solid #e2e8f0" }}>
                            <div style={{ color: "#94a3b8", fontSize: 10, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>📝 Notes</div>
                            <div style={{ color: "#475569", fontSize: 12, lineHeight: 1.6, marginTop: 4, whiteSpace: "pre-wrap" }}>{editSchedNotes.trim()}</div>
                          </div>
                        )}
                      </div>
                      <div style={{ textAlign: "center", marginTop: 16 }}>
                        <div style={{ display: "inline-block", background: "linear-gradient(135deg,#6d28d9,#4f46e5)", color: "#fff", padding: "10px 26px", borderRadius: 10, fontSize: 13, fontWeight: 700 }}>View Schedule →</div>
                      </div>
                    </div>
                  </div>
                  <p style={{ textAlign: "center", color: "#94a3b8", fontSize: 10, marginTop: 12 }}>This is a preview — actual email sent after saving.</p>
                </div>
              )}
            </div>

            {/* ── Footer ── */}
            <div className="shrink-0 border-t border-gray-100 dark:border-white/[0.08] bg-white dark:bg-gray-900 px-4 py-3 flex gap-3">
              <button
                onClick={() => setShowPreviewBeforeSave(false)}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-semibold text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 transition-all"
              >
                Back to Edit
              </button>
              <button
                onClick={() => { setShowPreviewBeforeSave(false); handleSaveSchedule(); }}
                disabled={isSavingSchedule}
                className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-sm font-bold hover:from-violet-500 hover:to-indigo-500 transition-all shadow-lg shadow-violet-500/20 flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isSavingSchedule
                  ? <><Loader2 size={15} className="animate-spin" /> Saving…</>
                  : editingExisting ? "Confirm Update" : "Confirm & Save"
                }
              </button>
            </div>
          </div>
        </div>
      );
    })()}

    {/* ── Email Preview Modal — rendered at root so it truly covers the full screen ── */}
    {showEmailPreview && editingExisting && (() => {
      const _ev = editingExisting as any;
      const dateLabel = new Date(_ev.date + "T00:00:00").toLocaleDateString("en", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
      const st = _ev.serviceType || "";
      const _evName = editSchedEventName || "";
      const _isStandardSvc = ["sunday service", "midweek service"].includes(_evName.trim().toLowerCase());
      // Redundancy fix: custom events just say "Event" — no need to repeat the event name as the badge
      const serviceLabel = _isStandardSvc
        ? (st === "sunday" ? "Sunday Service" : st === "midweek" ? "Mid-Week Service" : "Event")
        : "Event";
      const jSong = allSongs.find(sg => sg.id === editSchedSongLineup.joyful);
      const sSong = allSongs.find(sg => sg.id === editSchedSongLineup.solemn);
      return (
        <div
          className="fixed inset-0 z-[600] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setShowEmailPreview(false)}
        >
          <div
            className="relative w-full max-w-[480px] max-h-[90dvh] flex flex-col rounded-2xl overflow-hidden shadow-2xl ring-1 ring-black/10"
            onClick={e => e.stopPropagation()}
          >
            {/* ─ Sticky top bar ─ */}
            <div className="flex-shrink-0 flex items-center justify-between bg-white border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2">
                <Eye size={14} className="text-violet-600" />
                <span className="text-xs font-semibold text-violet-600 tracking-wide">Email Preview</span>
                <span className="text-xs text-slate-400">— what your team will receive</span>
              </div>
              <button
                onClick={() => setShowEmailPreview(false)}
                className="w-7 h-7 flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-700 transition-all"
              >
                <X size={14} />
              </button>
            </div>
            {/* ─ Scrollable email body (light theme matching actual email) ─ */}
            <div className="overflow-y-auto" style={{ background: "#f1f5f9", fontFamily: "'Segoe UI', Arial, sans-serif" }}>
              <div style={{ padding: "20px 14px" }}>
                <div style={{ background: "#ffffff", borderRadius: 14, overflow: "hidden", border: "1px solid #e2e8f0", boxShadow: "0 2px 12px rgba(0,0,0,0.06)" }}>
                  {/* Header gradient */}
                  <div style={{ background: "linear-gradient(135deg,#6d28d9,#4f46e5)", padding: "24px 20px", textAlign: "center" }}>
                    <div style={{ fontSize: 34, marginBottom: 8 }}>🎵</div>
                    <div style={{ color: "#fff", fontSize: 20, fontWeight: 800 }}>WorshipFlow</div>
                    <div style={{ color: "#ddd6fe", fontSize: 11, marginTop: 5, letterSpacing: "0.5px", textTransform: "uppercase" }}>Team Schedule Update</div>
                  </div>
                  {/* Body */}
                  <div style={{ padding: "20px 20px 16px" }}>
                    <p style={{ color: "#475569", fontSize: 13, margin: "0 0 16px", lineHeight: 1.6 }}>
                      🎉 <strong style={{ color: "#1e293b" }}>You</strong> has scheduled a new event for your team.
                    </p>
                    {/* Event card */}
                    <div style={{ background: "#f8fafc", borderRadius: 10, border: "1px solid #e2e8f0", padding: "14px 16px" }}>
                      <div style={{ fontSize: 10, color: "#6d28d9", fontWeight: 700, textTransform: "uppercase", letterSpacing: 1.5, marginBottom: 3 }}>{serviceLabel}</div>
                      <div style={{ color: "#0f172a", fontSize: 17, fontWeight: 800, marginBottom: 14 }}>{editSchedEventName || "Worship Service"}</div>
                      {/* Date */}
                      <div style={{ paddingTop: 10, paddingBottom: 10, borderTop: "1px solid #e2e8f0" }}>
                        <div style={{ color: "#94a3b8", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>📅 Date</div>
                        <div style={{ color: "#1e293b", fontSize: 14, fontWeight: 600, marginTop: 4 }}>{dateLabel}</div>
                      </div>
                      {/* Lead Facilitators — non-service events only */}
                      {editSchedAssignments.length > 0 && (
                        <div style={{ paddingTop: 10, paddingBottom: 10, borderTop: "1px solid #e2e8f0" }}>
                          <div style={{ color: "#94a3b8", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>👥 Lead Facilitators</div>
                          {editSchedAssignments.map((asgn, gi) => (
                            <div key={gi} style={{ marginTop: 8 }}>
                              <div style={{ color: "#6d28d9", fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: 3 }}>{asgn.role}</div>
                              {asgn.members.length > 0
                                ? asgn.members.map((m, mi) => (
                                    <div key={mi} style={{ color: "#1e293b", fontSize: 13, fontWeight: 500, marginTop: 2 }}>{m.name}</div>
                                  ))
                                : <div style={{ color: "#94a3b8", fontSize: 12, fontStyle: "italic" }}>No members assigned</div>
                              }
                            </div>
                          ))}
                        </div>
                      )}
                      {/* Worship Leader */}
                      {editSchedWorshipLeader && (
                        <div style={{ paddingTop: 10, paddingBottom: 10, borderTop: "1px solid #e2e8f0" }}>
                          <div style={{ color: "#94a3b8", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>🎤 Worship Leader</div>
                          <div style={{ color: "#1e293b", fontSize: 14, fontWeight: 600, marginTop: 4 }}>{editSchedWorshipLeader.name}</div>
                        </div>
                      )}
                      {/* Backup Singers */}
                      {editSchedBackupSingers.length > 0 && (
                        <div style={{ paddingTop: 10, paddingBottom: 10, borderTop: "1px solid #e2e8f0" }}>
                          <div style={{ color: "#94a3b8", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>🎙️ Backup Singers</div>
                          {editSchedBackupSingers.map((m, i) => (
                            <div key={i} style={{ color: "#1e293b", fontSize: 13, fontWeight: 500, marginTop: 4 }}>
                              {m.name}{m.role ? <span style={{ color: "var(--wf-c2-hex)", fontSize: 11, fontWeight: 600, marginLeft: 4 }}>({m.role})</span> : null}
                            </div>
                          ))}
                        </div>
                      )}
                      {/* Musicians */}
                      {editSchedMusicians.length > 0 && (
                        <div style={{ paddingTop: 10, paddingBottom: 10, borderTop: "1px solid #e2e8f0" }}>
                          <div style={{ color: "#94a3b8", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>🎸 Musicians</div>
                          {editSchedMusicians.map((m, i) => (
                            <div key={i} style={{ color: "#1e293b", fontSize: 13, fontWeight: 500, marginTop: 4 }}>
                              {m.name}{m.role ? <span style={{ color: "#0891b2", fontSize: 11, fontWeight: 600, marginLeft: 4 }}>({m.role})</span> : null}
                            </div>
                          ))}
                        </div>
                      )}
                      {/* Song Lineup */}
                      {(sSong || jSong) && (
                        <div style={{ paddingTop: 10, paddingBottom: 10, borderTop: "1px solid #e2e8f0" }}>
                          <div style={{ color: "#94a3b8", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>🎵 Song Lineup</div>
                          {sSong && (
                            <div style={{ color: "#1e293b", fontSize: 13, fontWeight: 500, marginTop: 5 }}>
                              <span style={{ display: "inline-block", background: "#ede9fe", color: "#6d28d9", fontSize: 10, fontWeight: 700, textTransform: "uppercase", padding: "2px 7px", borderRadius: 4, marginRight: 6 }}>Solemn</span>
                              {sSong.title ? toSafeTitle(sSong.title) : ""}
                            </div>
                          )}
                          {jSong && (
                            <div style={{ color: "#1e293b", fontSize: 13, fontWeight: 500, marginTop: 5 }}>
                              <span style={{ display: "inline-block", background: "#dcfce7", color: "#166534", fontSize: 10, fontWeight: 700, textTransform: "uppercase", padding: "2px 7px", borderRadius: 4, marginRight: 6 }}>Joyful</span>
                              {jSong.title ? toSafeTitle(jSong.title) : ""}
                            </div>
                          )}
                        </div>
                      )}
                      {/* Notes */}
                      {editSchedNotes?.trim() && (
                        <div style={{ paddingTop: 10, paddingBottom: 10, borderTop: "1px solid #e2e8f0" }}>
                          <div style={{ color: "#94a3b8", fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px" }}>📝 Notes</div>
                          <div style={{ color: "#475569", fontSize: 13, lineHeight: 1.6, marginTop: 5, whiteSpace: "pre-wrap" }}>{editSchedNotes.trim()}</div>
                        </div>
                      )}
                    </div>
                    {/* CTA */}
                    <div style={{ textAlign: "center", marginTop: 18 }}>
                      <div style={{ display: "inline-block", background: "linear-gradient(135deg,#6d28d9,#4f46e5)", color: "#fff", padding: "11px 30px", borderRadius: 10, fontSize: 14, fontWeight: 700 }}>View Schedule →</div>
                    </div>
                  </div>
                  {/* Footer */}
                  <div style={{ padding: "12px 20px", borderTop: "1px solid #e2e8f0", background: "#f8fafc", textAlign: "center" }}>
                    <div style={{ color: "#94a3b8", fontSize: 10 }}>WorshipFlow · worshipflow.dev · You're receiving this because you're part of the worship team.</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    })()}
    {/* ── BIRTHDAY GREETING MODAL ──────────────────────────────────────────── */}
    {bdayModal && (() => {
      const modalAlreadyGreeted =
        !!greetedMap[bdayModal.member.id] ||
        bdaySending === "sent" ||
        (!bdayLoadingWishes && !!user?.uid && bdayWishers.includes(user.uid));
      return (
      <div className="fixed inset-0 z-[700] flex items-center justify-center bg-black/50 backdrop-blur-sm px-4" onClick={() => setBdayModal(null)}>
        <div className="w-full max-w-sm bg-white dark:bg-gray-800 border border-pink-200 dark:border-pink-800/60 rounded-2xl shadow-2xl p-5 space-y-4" onClick={e => e.stopPropagation()}>

          {/* Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-2xl">🎂</span>
              <div>
                <p className="text-sm font-bold text-gray-800 dark:text-white">Birthday Greetings</p>
                <p className="text-xs text-pink-500 font-medium">{bdayModal.member.name}</p>
              </div>
            </div>
            <button onClick={() => setBdayModal(null)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 p-1 transition-colors">
              <X size={16} />
            </button>
          </div>

          {/* Celebrant avatar */}
          <div className="flex justify-center">
            {bdayModal.member.photo
              ? <img src={bdayModal.member.photo} alt={bdayModal.member.name} className="w-16 h-16 rounded-full object-cover ring-4 ring-pink-300 dark:ring-pink-600" />
              : <div className="w-16 h-16 rounded-full bg-gradient-to-br from-pink-400 to-rose-500 flex items-center justify-center text-white text-2xl font-bold ring-4 ring-pink-300 dark:ring-pink-600">{bdayModal.member.name[0].toUpperCase()}</div>
            }
          </div>

          {/* ── READ-ONLY: Birthday Wishes Wall ── */}
          <div className="space-y-3">
            {/* Wishes count header */}
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider text-center">
              💖 Birthday Wishes {bdayLoadingWishes ? "" : bdayWishes.length > 0 ? `· ${bdayWishes.length} sent` : "· Be the first!"}
            </p>

            {/* Scrollable wishes list */}
            {bdayLoadingWishes ? (
              <div className="flex justify-center py-6"><Loader2 size={20} className="animate-spin text-pink-400" /></div>
            ) : bdayWishes.length === 0 ? (
              <p className="text-xs text-gray-400 italic text-center py-6">No greetings yet.</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {bdayWishes.map((w: any, i: number) => {
                  const isMe = w.userId === user?.uid;
                  // For the current user: fetch live photo from allMembers by email (most reliable)
                  // For others: use stored w.photo, then fallback to name-match in allMembers
                  const myMemberPhoto = isMe
                    ? allMembers.find((m: Member) =>
                        m.email && user?.email &&
                        m.email.toLowerCase().trim() === user.email.toLowerCase().trim()
                      )?.photo || ""
                    : "";
                  const fullNameMatch = allMembers.find((m: Member) =>
                    m.email && w.name && m.name?.toLowerCase().trim() === w.name?.toLowerCase().trim()
                  )?.photo || "";
                  // Last-resort: match on first name only (handles stored name drift e.g. "jessica alora" vs "Jessica Barja")
                  const wishFirstName = (w.name || "").split(" ")[0].toLowerCase();
                  const firstNameMatches = allMembers.filter((m: Member) =>
                    m.photo && wishFirstName && m.name?.split(" ")[0]?.toLowerCase() === wishFirstName
                  );
                  const firstNameMatch = firstNameMatches.length === 1 ? firstNameMatches[0].photo : "";
                  const memberPhoto = myMemberPhoto || w.photo || fullNameMatch || firstNameMatch || "";
                  return (
                    <div key={i} className={`flex items-start gap-2.5 rounded-xl p-2.5 border transition-all ${
                      isMe
                        ? "bg-pink-100/60 dark:bg-pink-900/20 border-pink-300 dark:border-pink-700/50"
                        : "bg-pink-50 dark:bg-pink-900/10 border-pink-100 dark:border-pink-800/20"
                    }`}>
                      <WishAvatar photo={memberPhoto} name={w.name} isMe={isMe} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-semibold text-gray-700 dark:text-gray-300 leading-tight">
                          {w.name}{isMe && <span className="ml-1 text-pink-400 text-[9px] font-bold">(you)</span>}
                        </p>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed mt-0.5 break-words">{w.message || "Happy Birthday! 🎉"}</p>
                      </div>
                      {isMe && (
                        <button
                          onClick={async () => {
                            if (!bdayModal) return;
                            const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
                            try {
                              const res = await fetch("/api/birthday-wish", {
                                method: "DELETE",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ memberId: bdayModal.member.id, date: today, senderUserId: user?.uid }),
                              });
                              if (res.ok) {
                                setBdayWishes(prev => prev.filter((_: any, idx: number) => idx !== i));
                                setBdayWishers(prev => prev.filter((id: string) => id !== user?.uid));
                                setGreetedMap(prev => ({ ...prev, [bdayModal.member.id]: false }));
                                try { localStorage.removeItem(`wf_bday_sent_${user?.uid}_${bdayModal.member.id}_${today}`); } catch {}
                              }
                            } catch { /* silent */ }
                          }}
                          title="Delete my greeting"
                          className="shrink-0 p-1 rounded-lg text-gray-300 hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors mt-0.5"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <button onClick={() => setBdayModal(null)} className="w-full py-2 text-sm text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors rounded-xl border border-gray-200 dark:border-gray-600">
              Close
            </button>
          </div>
        </div>
      </div>
      );
    })()}
    </>
  );
}

