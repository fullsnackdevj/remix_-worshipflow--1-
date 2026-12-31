import React, { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { activeOnly } from "./activeMembers";
import {
  Member,
  Schedule,
  WorshipLeaderScheduleItem,
  MinistryScheduleCategory,
  PreacherServiceType,
} from "./types";
import { db } from "./firebase";
import {
  collection,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
  writeBatch,
  query,
  orderBy,
} from "firebase/firestore";
import {
  X,
  Plus,
  Calendar,
  Upload,
  Pencil,
  Trash2,
  Loader2,
  Sparkles,
  Users,
  User,
  Check,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Flame,
  Filter,
  Copy,
  Bell,
  Utensils,
  GraduationCap,
  HeartHandshake,
  HandHeart,
  Droplets,
  Sparkle,
  UserCheck,
} from "lucide-react";
import {
  formatMinistryScheduleForClipboard,
  copyTextToClipboard,
  getRoleLabel,
} from "./utils/rosterUtils";
import { inChurch } from "./church";

interface WorshipLeadersScheduleModalProps {
  isOpen: boolean;
  embedded?: boolean; // shown as a page inside Scheduling, not as a popup
  onClose: () => void;
  allMembers: Member[];
  allSchedules: Schedule[];
  setAllSchedules: React.Dispatch<React.SetStateAction<Schedule[]>>;
  canWriteSchedule: boolean;
  isAdmin: boolean;
  isLeader: boolean;
  user?: any;
  showToast: (type: string, msg: string) => void;
  showConfirm: (config: {
    title: string;
    message: string;
    confirmText: string;
    confirmClass?: string;
    onConfirm: () => void;
  }) => void;
}

const LOCAL_STORAGE_KEY = "wf_worship_leader_schedules_cache";

const FELLOWSHIP_GROUPS = [
  "Mothers",
  "Fathers",
  "Gentlemen",
  "Young Gentlemen",
  "Young Ladies",
  "Ladies",
];

interface RoleMeta {
  category: MinistryScheduleCategory;
  label: string;
  shortLabel: string;
  supportsMidweek: boolean;
  midweekOnly?: boolean;
  isMultiPerson?: boolean;
  isGroupRole?: boolean;
  badgeClass: string;
  iconColor: string;
}

const ROLE_DISPLAY_ORDER: MinistryScheduleCategory[] = [
  "preacher",
  "worship_leader",
  "reminder",
  "youth_facilitator",
  "ushers",
  "childrens_food_prep",
  "childrens_teachers",
  "discipleship_teacher",
  "dishwashers",
  "cleaners",
];

const MINISTRY_ROLES: Record<MinistryScheduleCategory, RoleMeta> = {
  preacher: {
    category: "preacher",
    label: "Preacher",
    shortLabel: "Preachers",
    supportsMidweek: true,
    badgeClass: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
    iconColor: "text-amber-600 dark:text-amber-400",
  },
  worship_leader: {
    category: "worship_leader",
    label: "Worship Leader",
    shortLabel: "Worship Leaders",
    supportsMidweek: true,
    badgeClass: "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200",
    iconColor: "text-violet-600 dark:text-violet-400",
  },
  reminder: {
    category: "reminder",
    label: "Reminder",
    shortLabel: "Reminders",
    supportsMidweek: true,
    badgeClass: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
    iconColor: "text-sky-600 dark:text-sky-400",
  },
  youth_facilitator: {
    category: "youth_facilitator",
    label: "Youth Facilitator",
    shortLabel: "Youth Facilitators",
    supportsMidweek: true,
    badgeClass: "bg-pink-100 text-pink-800 dark:bg-pink-900/40 dark:text-pink-200",
    iconColor: "text-pink-600 dark:text-pink-400",
  },
  ushers: {
    category: "ushers",
    label: "Ushers",
    shortLabel: "Ushers",
    supportsMidweek: true,
    isMultiPerson: true,
    badgeClass: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
    iconColor: "text-emerald-600 dark:text-emerald-400",
  },
  childrens_food_prep: {
    category: "childrens_food_prep",
    label: "Children’s Ministry Food Prep",
    shortLabel: "Children's Food Prep",
    supportsMidweek: true,
    isMultiPerson: true,
    badgeClass: "bg-lime-100 text-lime-800 dark:bg-lime-900/40 dark:text-lime-200",
    iconColor: "text-lime-600 dark:text-lime-400",
  },
  childrens_teachers: {
    category: "childrens_teachers",
    label: "Children’s Ministry Teachers",
    shortLabel: "Children's Teachers",
    supportsMidweek: true,
    isMultiPerson: true,
    badgeClass: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200",
    iconColor: "text-orange-600 dark:text-orange-400",
  },
  discipleship_teacher: {
    category: "discipleship_teacher",
    label: "Discipleship Teacher",
    shortLabel: "Discipleship Teachers",
    supportsMidweek: true,
    badgeClass: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200",
    iconColor: "text-indigo-600 dark:text-indigo-400",
  },
  dishwashers: {
    category: "dishwashers",
    label: "Dishwashers",
    shortLabel: "Dishwashers",
    supportsMidweek: true,
    isGroupRole: true,
    badgeClass: "bg-cyan-100 text-cyan-800 dark:bg-cyan-900/40 dark:text-cyan-200",
    iconColor: "text-cyan-600 dark:text-cyan-400",
  },
  cleaners: {
    category: "cleaners",
    label: "Cleaners",
    shortLabel: "Cleaners",
    supportsMidweek: true,
    isGroupRole: true,
    badgeClass: "bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200",
    iconColor: "text-teal-600 dark:text-teal-400",
  },
  prayer_leader: {
    category: "prayer_leader",
    label: "Prayer Leader",
    shortLabel: "Prayer Leaders (Mid-week)",
    supportsMidweek: true,
    midweekOnly: true,
    badgeClass: "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-200",
    iconColor: "text-purple-600 dark:text-purple-400",
  },
};

function renderRoleIcon(category: MinistryScheduleCategory, isMidweek?: boolean, size = 14) {
  switch (category) {
    case "worship_leader":
      return <User size={size} className="text-violet-600 dark:text-violet-400 shrink-0" />;
    case "preacher":
      return (
        <BookOpen
          size={size}
          className={
            isMidweek
              ? "text-blue-600 dark:text-blue-400 shrink-0"
              : "text-amber-600 dark:text-amber-400 shrink-0"
          }
        />
      );
    case "reminder":
      return <Bell size={size} className="text-sky-600 dark:text-sky-400 shrink-0" />;
    case "ushers":
      return <UserCheck size={size} className="text-emerald-600 dark:text-emerald-400 shrink-0" />;
    case "childrens_teachers":
      return <GraduationCap size={size} className="text-orange-600 dark:text-orange-400 shrink-0" />;
    case "childrens_food_prep":
      return <Utensils size={size} className="text-lime-600 dark:text-lime-400 shrink-0" />;
    case "youth_facilitator":
      return <Flame size={size} className="text-pink-600 dark:text-pink-400 shrink-0" />;
    case "discipleship_teacher":
      return <HeartHandshake size={size} className="text-indigo-600 dark:text-indigo-400 shrink-0" />;
    case "prayer_leader":
      return <HandHeart size={size} className="text-purple-600 dark:text-purple-400 shrink-0" />;
    case "cleaners":
      return <Sparkle size={size} className="text-teal-600 dark:text-teal-400 shrink-0" />;
    case "dishwashers":
      return <Droplets size={size} className="text-cyan-600 dark:text-cyan-400 shrink-0" />;
    default:
      return <Users size={size} className="text-violet-500 shrink-0" />;
  }
}

export default function WorshipLeadersScheduleModal({
  isOpen,
  embedded = false,
  onClose,
  allMembers,
  allSchedules,
  isAdmin,
  user,
  showToast,
  showConfirm,
}: WorshipLeadersScheduleModalProps) {
  const [items, setItems] = useState<WorshipLeaderScheduleItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedServiceFilter, setSelectedServiceFilter] = useState<"all" | "sunday" | "midweek">("all");
  const [selectedMonth, setSelectedMonth] = useState<string>("all");
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [isCopied, setIsCopied] = useState(false);

  // Manual Edit/Add Modal State
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingItem, setEditingItem] = useState<WorshipLeaderScheduleItem | null>(null);
  const [formCategory, setFormCategory] = useState<MinistryScheduleCategory>("preacher");
  const [formServiceType, setFormServiceType] = useState<PreacherServiceType>("sunday");
  const [formDate, setFormDate] = useState("");
  const [formLeader, setFormLeader] = useState(""); // Primary person or fellowship group
  const [formAssignedMembers, setFormAssignedMembers] = useState<string[]>([]);
  const [formCustomMemberInput, setFormCustomMemberInput] = useState("");
  const [formBackup1, setFormBackup1] = useState("");
  const [formBackup2, setFormBackup2] = useState("");
  const [formSermonTitle, setFormSermonTitle] = useState("");
  const [formTopicSharing, setFormTopicSharing] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formIsGuestSpeaker, setFormIsGuestSpeaker] = useState(false);
  const [formGuestSpeakerName, setFormGuestSpeakerName] = useState("");
  const [isSavingForm, setIsSavingForm] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState<Date>(new Date());

  // OCR Processing & Preview State
  const [isOcrProcessing, setIsOcrProcessing] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<{ current: number; total: number } | null>(null);
  const [ocrPreviewItems, setOcrPreviewItems] = useState<Partial<WorshipLeaderScheduleItem>[] | null>(null);
  const [isSavingOcr, setIsSavingOcr] = useState(false);
  // Entries removed on the review popup, so they can be put back
  const [removedOcr, setRemovedOcr] = useState<{ item: Partial<WorshipLeaderScheduleItem>; index: number }[]>([]);
  useEffect(() => { if (!ocrPreviewItems) setRemovedOcr([]); }, [ocrPreviewItems]);

  // File Inputs
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  // ── Permission Rules ────────────────────────────────────────────────────────
  const isUserMayArnuncio = (u: any) => {
    if (!u) return false;
    const nameStr = `${u.displayName || ""} ${u.email || ""}`.toLowerCase();
    if (nameStr.includes("may arnuncio") || nameStr.includes("mayarnuncio") || nameStr.includes("may.arnuncio")) return true;
    const myMem = allMembers.find(
      (m) => m.userId === u?.uid || (m.email && u?.email && m.email.toLowerCase() === u.email.toLowerCase())
    );
    if (myMem && myMem.name.toLowerCase().includes("may arnuncio")) return true;
    return false;
  };

  const canManageItem = (item: WorshipLeaderScheduleItem) => {
    if (item.fromCalendar) return false; // Managed on the main Service Calendar
    if (isAdmin) return true;
    if (isUserMayArnuncio(user)) return true;
    return false;
  };

  const canAddRotation = isAdmin || isUserMayArnuncio(user);

  // ── 1. Real-time Firestore Listener for Ministry Schedules ──────────────────
  useEffect(() => {
    if (!isOpen) return;

    try {
      const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (cached) {
        const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
        const parsed = JSON.parse(cached).filter((it: any) => it.date >= todayStr);
        if (parsed.length > 0) {
          setItems(parsed);
          setIsLoading(false);
        } else {
          setIsLoading(true);
        }
      } else {
        setIsLoading(true);
      }
    } catch {
      setIsLoading(true);
    }

    const safetyTimer = setTimeout(() => setIsLoading(false), 4000);
    const q = query(collection(db, inChurch("worship_leader_schedules")), orderBy("date", "asc"));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        clearTimeout(safetyTimer);
        const fetched: WorshipLeaderScheduleItem[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            category: data.category || "worship_leader",
            preacherServiceType:
              data.preacherServiceType ||
              (data.category === "prayer_leader" ? "midweek" : "sunday"),
            ...data,
            // rows saved without a month label were grouped under "undefined"
            month: data.month || new Date(`${data.date}T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" }),
            assignedMembers: Array.isArray(data.assignedMembers) ? data.assignedMembers : [],
            backupSingers: Array.isArray(data.backupSingers) ? data.backupSingers : [],
          };
        }) as WorshipLeaderScheduleItem[];

        const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
        const pastItems = fetched.filter((it) => it.date < todayStr);
        const currentItems = fetched.filter((it) => it.date >= todayStr);

        setItems(currentItems);
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(currentItems));
        setIsLoading(false);

        if (pastItems.length > 0) {
          Promise.all(
            pastItems.map((pastItem) =>
              deleteDoc(doc(db, inChurch("worship_leader_schedules"), pastItem.id)).catch((e) =>
                console.warn("Failed to auto-delete past rotation:", pastItem.id, e)
              )
            )
          );
        }
      },
      (err) => {
        clearTimeout(safetyTimer);
        console.warn("Failed to listen to ministry schedules from Firestore:", err);
        setIsLoading(false);
      }
    );

    return () => {
      clearTimeout(safetyTimer);
      unsubscribe();
    };
  }, [isOpen]);

  // ── 2. Auto-Pull Worship Leaders from the Main Service Calendar (`allSchedules`) ─
  const mergedItems = useMemo(() => {
    const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
    const calendarWLItems: WorshipLeaderScheduleItem[] = [];
    const calendarWLDates = new Set<string>();

    (allSchedules || []).forEach((ev) => {
      if (!ev.date || ev.date < todayStr) return;
      if (!ev.worshipLeader?.name?.trim()) return;

      const dObj = new Date(ev.date + "T00:00:00");
      if (isNaN(dObj.getTime())) return;
      const monthStr = dObj.toLocaleDateString("en-US", { month: "long", year: "numeric" });
      const isMidweek = ev.serviceType === "midweek" || dObj.getDay() === 3;

      calendarWLDates.add(ev.date);
      calendarWLItems.push({
        id: `cal_wl_${ev.id}`,
        date: ev.date,
        month: monthStr,
        category: "worship_leader",
        preacherServiceType: isMidweek ? "midweek" : "sunday",
        worshipLeader: ev.worshipLeader.name.trim(),
        worshipLeaderId: ev.worshipLeader.memberId || "",
        worshipLeaderPhoto: ev.worshipLeader.photo || "",
        backupSingers: (ev.backupSingers || []).map((b) => b.name).filter(Boolean),
        assignedMembers: [],
        fromCalendar: true,
        notes: ev.eventName && ev.eventName !== "Sunday Service" ? ev.eventName : "",
      });
    });

    // Exclude manual worship_leader items on dates that already have a live Calendar Worship Leader
    const manualFiltered = items.filter((it) => {
      const cat = it.category || "worship_leader";
      if (cat === "worship_leader" && calendarWLDates.has(it.date)) return false;
      return true;
    });

    return [...calendarWLItems, ...manualFiltered].sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return (a.category || "").localeCompare(b.category || "");
    });
  }, [items, allSchedules]);

  if (!isOpen) return null;

  // ── Member Helpers ──────────────────────────────────────────────────────────
  const excludedNames = ["angelica", "ricknel", "iclc project 8", "test account"];
  const isExcludedName = (nameStr: string) => {
    if (!nameStr) return false;
    const lower = nameStr.toLowerCase();
    return excludedNames.some((ex) => lower.includes(ex));
  };
  const selectableMembers = activeOnly(allMembers).filter((m) => !isExcludedName(m.name));

  const findMemberByName = (name: string): Member | undefined => {
    if (!name) return undefined;
    const clean = name.trim().toLowerCase();
    return selectableMembers.find(
      (m) =>
        m.name.toLowerCase() === clean ||
        m.name.toLowerCase().includes(clean) ||
        clean.includes(m.name.toLowerCase())
    );
  };

  // ── 3. Manual Add / Edit Helpers ────────────────────────────────────────────
  const computeNextServiceDate = (serviceType: PreacherServiceType) => {
    const today = new Date();
    const dayOfWeek = today.getDay();
    const targetDay = serviceType === "midweek" ? 3 : 0; // Wed=3, Sun=0
    const diff = (targetDay - dayOfWeek + 7) % 7 || 7;
    const targetDate = new Date(today);
    targetDate.setDate(today.getDate() + diff);
    return targetDate;
  };

  const openManualAdd = (
    cat: MinistryScheduleCategory = "preacher",
    serviceType?: PreacherServiceType
  ) => {
    const meta = MINISTRY_ROLES[cat];
    const resolvedService: PreacherServiceType = meta.midweekOnly
      ? "midweek"
      : meta.supportsMidweek && serviceType
      ? serviceType
      : "sunday";

    setEditingItem(null);
    setFormCategory(cat);
    setFormServiceType(resolvedService);

    const targetDate = computeNextServiceDate(resolvedService);
    setFormDate(targetDate.toISOString().split("T")[0]);
    setCalendarMonth(new Date(targetDate.getFullYear(), targetDate.getMonth(), 1, 12, 0, 0));

    setFormLeader("");
    setFormAssignedMembers([]);
    setFormCustomMemberInput("");
    setFormBackup1("");
    setFormBackup2("");
    setFormSermonTitle("");
    setFormTopicSharing("");
    setFormNotes("");
    setFormIsGuestSpeaker(false);
    setFormGuestSpeakerName("");
    setShowAddMenu(false);
    setShowEditModal(true);
  };

  const openManualEdit = (item: WorshipLeaderScheduleItem) => {
    if (item.fromCalendar) {
      showToast("info", "Worship Leaders synced from the Calendar can be edited directly on the Service Calendar.");
      return;
    }
    const cat = item.category || "worship_leader";
    const meta = MINISTRY_ROLES[cat];
    const svc: PreacherServiceType = meta.midweekOnly
      ? "midweek"
      : item.preacherServiceType || "sunday";

    setEditingItem(item);
    setFormCategory(cat);
    setFormServiceType(svc);
    setFormDate(item.date);
    if (item.date) {
      const d = new Date(item.date + "T12:00:00");
      setCalendarMonth(new Date(d.getFullYear(), d.getMonth(), 1, 12, 0, 0));
    }

    if (meta.isMultiPerson) {
      const list =
        item.assignedMembers && item.assignedMembers.length > 0
          ? item.assignedMembers
          : item.worshipLeader
          ? item.worshipLeader.split(",").map((s) => s.trim()).filter(Boolean)
          : [];
      setFormAssignedMembers(list);
      setFormLeader("");
      setFormIsGuestSpeaker(false);
      setFormGuestSpeakerName("");
    } else if (meta.isGroupRole) {
      setFormLeader(item.worshipLeader || "");
      setFormAssignedMembers([]);
      setFormIsGuestSpeaker(false);
      setFormGuestSpeakerName("");
    } else {
      const isGuest =
        Boolean(item.worshipLeader) &&
        !selectableMembers.some((m) => m.name.toLowerCase() === item.worshipLeader.toLowerCase());
      setFormIsGuestSpeaker(isGuest);
      setFormGuestSpeakerName(isGuest ? item.worshipLeader : "");
      setFormLeader(isGuest ? "__guest__" : item.worshipLeader);
      setFormAssignedMembers([]);
    }

    setFormCustomMemberInput("");
    setFormBackup1(item.backupSingers?.[0] || "");
    setFormBackup2(item.backupSingers?.[1] || "");
    setFormSermonTitle(item.sermonTitle || "");
    setFormTopicSharing(item.topicSharing || "");
    setFormNotes(item.notes || "");
    setShowEditModal(true);
  };

  const handleAddTeamMember = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    if (formAssignedMembers.some((m) => m.toLowerCase() === clean.toLowerCase())) return;
    setFormAssignedMembers((prev) => [...prev, clean]);
  };

  const handleRemoveTeamMember = (name: string) => {
    setFormAssignedMembers((prev) => prev.filter((m) => m !== name));
  };

  const handleSaveManualForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
    const meta = MINISTRY_ROLES[formCategory];

    if (!formDate) {
      showToast("error", "Date is required.");
      return;
    }
    if (formDate < todayStr) {
      showToast("error", "Past dates cannot be scheduled. Please select today or a future date.");
      return;
    }

    const dateObj = new Date(formDate + "T00:00:00");
    const dayOfWeek = dateObj.getDay();
    const effectiveService: PreacherServiceType = meta.midweekOnly
      ? "midweek"
      : meta.supportsMidweek
      ? formServiceType
      : "sunday";

    if (effectiveService === "midweek" && dayOfWeek !== 3) {
      showToast("error", `Mid-week ${meta.label} schedules must be on a Wednesday.`);
      return;
    }
    if (effectiveService === "sunday" && dayOfWeek !== 0) {
      showToast("error", `Sunday ${meta.label} schedules must be on a Sunday.`);
      return;
    }

    let resolvedPrimary = "";
    let resolvedMembers: string[] = [];

    if (meta.isMultiPerson) {
      if (formAssignedMembers.length === 0) {
        showToast("error", `Please assign at least 1 person for ${meta.label}.`);
        return;
      }
      resolvedMembers = formAssignedMembers;
      resolvedPrimary = formAssignedMembers.join(", ");
    } else if (meta.isGroupRole) {
      if (!formLeader.trim()) {
        showToast("error", `Please select or enter a fellowship group for ${meta.label}.`);
        return;
      }
      resolvedPrimary = formLeader.trim();
    } else {
      resolvedPrimary = formIsGuestSpeaker ? formGuestSpeakerName.trim() : formLeader.trim();
      if (!resolvedPrimary) {
        showToast("error", `${meta.label} name is required.`);
        return;
      }
    }

    if (formCategory === "worship_leader") {
      const backups = [formBackup1.trim(), formBackup2.trim()].filter(Boolean);
      if (backups.length === 0) {
        showToast("error", "At least 1 Backup Singer must be assigned for Worship Leader rotations.");
        return;
      }
      if (resolvedPrimary === formBackup1.trim() || resolvedPrimary === formBackup2.trim()) {
        showToast("error", "The Worship Leader cannot also be selected as a Backup Singer.");
        return;
      }
      if (formBackup1.trim() && formBackup2.trim() && formBackup1.trim() === formBackup2.trim()) {
        showToast("error", "Backup Singer 1 and Backup Singer 2 cannot be the same person.");
        return;
      }
    }

    // Duplicate check for same date + category + serviceType
    const existingDuplicate = items.find(
      (it) =>
        it.date === formDate &&
        (it.category || "worship_leader") === formCategory &&
        (it.preacherServiceType || "sunday") === effectiveService &&
        it.id !== editingItem?.id
    );
    if (existingDuplicate) {
      showToast(
        "error",
        `A ${getRoleLabel(existingDuplicate)} entry for ${formDate} already exists (${existingDuplicate.worshipLeader}). Please edit that entry instead.`
      );
      return;
    }

    setIsSavingForm(true);
    try {
      const monthStr = dateObj.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      });
      const backups =
        formCategory === "worship_leader"
          ? [formBackup1.trim(), formBackup2.trim()].filter(Boolean)
          : [];
      const leaderMem =
        !meta.isMultiPerson && !meta.isGroupRole && !formIsGuestSpeaker
          ? findMemberByName(resolvedPrimary)
          : undefined;
      const docId = editingItem ? editingItem.id : `ms_${formCategory}_${formDate}_${Date.now()}`;

      const newItem: WorshipLeaderScheduleItem = {
        id: docId,
        date: formDate,
        month: monthStr,
        category: formCategory,
        preacherServiceType: effectiveService,
        worshipLeader: resolvedPrimary,
        worshipLeaderId: leaderMem?.id || "",
        worshipLeaderPhoto: leaderMem?.photo || "",
        assignedMembers: resolvedMembers,
        isGuestSpeaker: formIsGuestSpeaker || undefined,
        backupSingers: backups,
        sermonTitle: formCategory === "preacher" ? formSermonTitle.trim() : undefined,
        topicSharing: formCategory === "youth_facilitator" ? formTopicSharing.trim() : undefined,
        completed: editingItem ? editingItem.completed : false,
        notes: formNotes.trim(),
        created_at: editingItem?.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      let savedToCloud = true;
      try {
        const firestoreData = JSON.parse(JSON.stringify(newItem));
        await setDoc(doc(db, inChurch("worship_leader_schedules"), docId), firestoreData);
      } catch (dbErr) {
        savedToCloud = false;
        console.warn("Firestore save warning (persisting locally):", dbErr);
      }

      setItems((prev) => {
        const filtered = prev.filter((it) => it.id !== docId);
        const next = [...filtered, newItem].sort((a, b) => a.date.localeCompare(b.date));
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
        return next;
      });

      if (savedToCloud) {
        showToast("success", editingItem ? "Schedule entry updated!" : "New ministry schedule added!");
      } else {
        showToast("error", "Saved offline only — check your connection.");
      }
      setShowEditModal(false);
    } catch (err) {
      console.error("Save error:", err);
      showToast("error", "Failed to save schedule entry.");
    } finally {
      setIsSavingForm(false);
    }
  };

  // ── 4. Delete Schedule Entry ────────────────────────────────────────────────
  const handleDeleteItem = (item: WorshipLeaderScheduleItem) => {
    if (item.fromCalendar) return;
    const roleLabel = getRoleLabel(item);
    showConfirm({
      title: `Delete ${roleLabel} Schedule?`,
      message: `Are you sure you want to remove ${item.worshipLeader} on ${item.date}?`,
      confirmText: "Delete",
      confirmClass: "bg-red-600 hover:bg-red-700 text-white",
      onConfirm: async () => {
        let deletedFromCloud = true;
        try {
          await deleteDoc(doc(db, inChurch("worship_leader_schedules"), item.id));
        } catch (e) {
          deletedFromCloud = false;
          console.warn("Firestore delete warning (removing locally):", e);
        }
        setItems((prev) => {
          const next = prev.filter((it) => it.id !== item.id);
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
          return next;
        });
        showToast(
          deletedFromCloud ? "success" : "error",
          deletedFromCloud
            ? "Schedule entry removed."
            : "Removed locally only — check your connection."
        );
      },
    });
  };

  const handleDeleteMonth = (monthName: string, monthList: WorshipLeaderScheduleItem[]) => {
    const deletable = monthList.filter((it) => !it.fromCalendar);
    if (deletable.length === 0) {
      showToast("info", "Only Calendar-synced Worship Leaders exist in this month. Edit them on the Service Calendar.");
      return;
    }

    showConfirm({
      title: `Delete ${monthName} Schedule?`,
      message: `Are you sure you want to permanently delete all ${deletable.length} ministry schedule entr${deletable.length === 1 ? "y" : "ies"} for ${monthName}?`,
      confirmText: `Delete ${deletable.length} ${deletable.length === 1 ? "Entry" : "Entries"}`,
      confirmClass: "bg-red-600 hover:bg-red-700 text-white",
      onConfirm: async () => {
        let failures = 0;
        const BATCH_LIMIT = 450;
        for (let i = 0; i < deletable.length; i += BATCH_LIMIT) {
          const chunk = deletable.slice(i, i + BATCH_LIMIT);
          try {
            const batch = writeBatch(db);
            for (const it of chunk) {
              batch.delete(doc(db, inChurch("worship_leader_schedules"), it.id));
            }
            await batch.commit();
          } catch (e) {
            failures += chunk.length;
            console.warn("Failed to batch-delete month entries:", e);
          }
        }
        const deletedIds = new Set(deletable.map((it) => it.id));
        setItems((prev) => {
          const next = prev.filter((it) => !deletedIds.has(it.id));
          try {
            localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
          } catch (storageErr) {
            console.warn("localStorage cache skip (quota):", storageErr);
          }
          return next;
        });
        if (failures > 0) {
          showToast("error", `Deleted locally, but ${failures} entries failed to delete from cloud.`);
        } else {
          showToast("success", `Deleted ${deletable.length} entries for ${monthName}.`);
        }
      },
    });
  };

  // ── 5. OCR / Multi-Image Schedule Import (Supports Sunday + Mid-week Photos) ─
  const processSingleScheduleImage = async (file: File): Promise<Partial<WorshipLeaderScheduleItem>[]> => {
    // Resize large photos to max 1800px JPEG so OCR uploads & processes fast without timing out
    const { base64Data, mimeType } = await new Promise<{ base64Data: string; mimeType: string }>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        const img = new Image();
        img.onload = () => {
          const MAX_DIM = 1800;
          let { width, height } = img;
          if (width > MAX_DIM || height > MAX_DIM) {
            if (width >= height) {
              height = Math.round((height * MAX_DIM) / width);
              width = MAX_DIM;
            } else {
              width = Math.round((width * MAX_DIM) / height);
              height = MAX_DIM;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve({ base64Data: dataUrl.split(",")[1], mimeType: file.type || "image/jpeg" });
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const compressedUrl = canvas.toDataURL("image/jpeg", 0.88);
          resolve({ base64Data: compressedUrl.split(",")[1], mimeType: "image/jpeg" });
        };
        img.onerror = () => resolve({ base64Data: dataUrl.split(",")[1], mimeType: file.type || "image/png" });
        img.src = dataUrl;
      };
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
    });

    const res = await fetch("/api/ocr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        base64Data,
        mimeType,
        type: "worship_leader_schedule",
      }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || "OCR processing failed.");
    }

    const data = await res.json();
    const rawText: string = data.text || "";

    let cleanJsonStr = rawText.trim();
    cleanJsonStr = cleanJsonStr.replace(/^```(json)?\n?/i, "").replace(/\n?```$/i, "").trim();
    const jsonArrayMatch = cleanJsonStr.match(/(\[\s*\{[\s\S]*\}\s*\])/m);
    if (jsonArrayMatch) cleanJsonStr = jsonArrayMatch[1];

    const parsed: any[] = JSON.parse(cleanJsonStr);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error(`No schedule entries detected in "${file.name}".`);
    }

    const validCategories = Object.keys(MINISTRY_ROLES) as MinistryScheduleCategory[];

    // Normalize aliases/nicknames on uploaded schedule screens (e.g. Mheljun / Meljun / Meljhun / Mhel jun -> Jay)
    const normalizeRosterName = (raw: string): string => {
      const trimmed = raw.trim();
      if (!trimmed) return "";
      if (/^(?:mhel\s*jh?un|mel\s*jh?un)$/i.test(trimmed)) return "Jay";
      return trimmed.replace(/\b(?:mhel\s*jh?un|mel\s*jh?un)\b/gi, "Jay");
    };

    const normalizeScheduleDate = (rawDate: string): string => {
      const m = String(rawDate || "").trim().match(/^(\d{4})-(\d{2}-\d{2})$/);
      if (!m) return String(rawDate || "").trim();
      const yr = Number(m[1]);
      return `${yr < 2026 ? 2026 : yr}-${m[2]}`;
    };

    const deriveMonthLabel = (isoDate: string, fallbackMonth?: string): string => {
      if (fallbackMonth && fallbackMonth.trim()) return fallbackMonth.trim();
      const d = new Date(`${isoDate}T00:00:00`);
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
      }
      return "";
    };

    return parsed.map((entry, idx) => {
      const cat: MinistryScheduleCategory = validCategories.includes(entry.category)
        ? entry.category
        : "worship_leader";
      const svc: PreacherServiceType =
        entry.preacherServiceType === "midweek" || cat === "prayer_leader" ? "midweek" : "sunday";
      const normalizedDate = normalizeScheduleDate(entry.date || "");
      const assigned: string[] = Array.isArray(entry.assignedMembers)
        ? entry.assignedMembers.map((n: any) => normalizeRosterName(String(n))).filter(Boolean)
        : [];
      const backups: string[] = Array.isArray(entry.backupSingers)
        ? entry.backupSingers.map((n: any) => normalizeRosterName(String(n))).filter(Boolean)
        : [];
      const primary =
        (entry.worshipLeader && normalizeRosterName(String(entry.worshipLeader))) ||
        (assigned.length > 0 ? assigned.join(", ") : "");

      return {
        id: `ocr_${cat}_${normalizedDate || idx}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${idx}`,
        date: normalizedDate,
        month: deriveMonthLabel(normalizedDate, entry.month),
        category: cat,
        preacherServiceType: svc,
        worshipLeader: primary,
        assignedMembers: assigned,
        backupSingers: backups,
        completed: false,
      };
    });
  };

  const processImageFiles = async (files: File[]) => {
    if (!files || files.length === 0) return;
    setShowAddMenu(false);
    setIsOcrProcessing(true);
    setOcrProgress({ current: 1, total: files.length });

    try {
      const combined: Partial<WorshipLeaderScheduleItem>[] = [];
      const failedNames: string[] = [];

      for (let i = 0; i < files.length; i++) {
        setOcrProgress({ current: i + 1, total: files.length });
        try {
          const itemsFromFile = await processSingleScheduleImage(files[i]);
          combined.push(...itemsFromFile);
        } catch (err: any) {
          console.warn(`OCR failed for ${files[i].name}:`, err);
          failedNames.push(`${files[i].name}: ${err?.message || "Failed"}`);
        }
      }

      if (combined.length === 0) {
        throw new Error(failedNames[0] || "No schedule entries could be detected from the uploaded image(s).");
      }

      // Deduplicate by date + category + serviceType while keeping latest, and exclude passed dates
      const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
      const dedupMap = new Map<string, Partial<WorshipLeaderScheduleItem>>();
      for (const entry of combined) {
        if (!entry.date || entry.date < todayStr) continue;
        const key = `${entry.date}_${entry.category}_${entry.preacherServiceType}`;
        dedupMap.set(key, entry);
      }
      const finalList = Array.from(dedupMap.values()).sort((a, b) =>
        (a.date || "").localeCompare(b.date || "")
      );

      if (finalList.length === 0) {
        throw new Error("All detected schedule dates have already passed.");
      }

      setOcrPreviewItems(finalList);
      if (failedNames.length > 0) {
        showToast(
          "error",
          `Recognized ${finalList.length} entries, but ${failedNames.length} photo failed (${failedNames[0]}).`
        );
      } else {
        showToast(
          "success",
          `Recognized ${finalList.length} entries across ${files.length} photo${files.length > 1 ? "s" : ""}!`
        );
      }
    } catch (e: any) {
      console.error("OCR parse failure:", e);
      showToast("error", e.message || "Failed to parse schedule image(s).");
    } finally {
      setIsOcrProcessing(false);
      setOcrProgress(null);
    }
  };

  const handleSaveOcrPreview = async () => {
    if (!ocrPreviewItems || !ocrPreviewItems.length) return;
    setIsSavingOcr(true);

    try {
      const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
      const newItemsToSave: WorshipLeaderScheduleItem[] = [];

      for (const item of ocrPreviewItems) {
        if (!item.date || item.date < todayStr || !item.worshipLeader) continue;
        const cat = (item.category || "worship_leader") as MinistryScheduleCategory;
        const svc = (item.preacherServiceType || "sunday") as PreacherServiceType;

        const dateObj = new Date(item.date + "T00:00:00");
        const monthStr =
          item.month ||
          (!isNaN(dateObj.getTime())
            ? dateObj.toLocaleDateString("en-US", { month: "long", year: "numeric" })
            : "");

        const leaderMem = findMemberByName(item.worshipLeader);
        const existingForSlot = items.find(
          (it) =>
            it.date === item.date &&
            (it.category || "worship_leader") === cat &&
            (it.preacherServiceType || "sunday") === svc
        );
        const docId = existingForSlot
          ? existingForSlot.id
          : `ms_${cat}_${item.date}_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`;

        const safePhoto =
          leaderMem?.photo && !leaderMem.photo.startsWith("data:") ? leaderMem.photo : "";

        newItemsToSave.push({
          id: docId,
          date: item.date,
          month: monthStr,
          category: cat,
          preacherServiceType: svc,
          worshipLeader: item.worshipLeader.trim(),
          worshipLeaderId: leaderMem?.id || "",
          worshipLeaderPhoto: safePhoto,
          assignedMembers: item.assignedMembers || [],
          backupSingers: item.backupSingers || [],
          completed: existingForSlot ? existingForSlot.completed : false,
          notes: existingForSlot?.notes || "",
          created_at: existingForSlot?.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }

      let cloudWriteFailures = 0;
      const BATCH_LIMIT = 450;
      for (let i = 0; i < newItemsToSave.length; i += BATCH_LIMIT) {
        const chunk = newItemsToSave.slice(i, i + BATCH_LIMIT);
        try {
          const batch = writeBatch(db);
          for (const newItem of chunk) {
            const firestoreData = JSON.parse(JSON.stringify(newItem));
            batch.set(doc(db, inChurch("worship_leader_schedules"), newItem.id), firestoreData);
          }
          await batch.commit();
        } catch (dbErr) {
          cloudWriteFailures += chunk.length;
          console.warn("Firestore batch save warning (persisting locally):", dbErr);
        }
      }

      setItems((prev) => {
        const savedIds = new Set(newItemsToSave.map((it) => it.id));
        const filtered = prev.filter((it) => !savedIds.has(it.id));
        const next = [...filtered, ...newItemsToSave].sort((a, b) => a.date.localeCompare(b.date));
        try {
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
        } catch (storageErr) {
          console.warn("localStorage cache skip (quota):", storageErr);
        }
        return next;
      });
      if (cloudWriteFailures > 0) {
        showToast("error", `Saved ${newItemsToSave.length} items locally, but ${cloudWriteFailures} failed to sync to cloud.`);
      } else {
        showToast("success", `Imported & synced ${newItemsToSave.length} ministry schedule entries!`);
      }
      setOcrPreviewItems(null);
    } catch (e) {
      console.error(e);
      showToast("error", "Failed to save imported schedule items.");
    } finally {
      setIsSavingOcr(false);
    }
  };

  // ── 6. Filtering & Grouping ─────────────────────────────────────────────────
  const availableMonths = Array.from(new Set(mergedItems.map((i) => i.month)));

  const filteredItems = mergedItems
    .filter((item) => {
      const cat = item.category || "worship_leader";
      const isMidweek = item.preacherServiceType === "midweek" || cat === "prayer_leader";

      if (selectedServiceFilter === "sunday" && isMidweek) return false;
      if (selectedServiceFilter === "midweek" && !isMidweek) return false;

      if (selectedMonth !== "all" && item.month !== selectedMonth) return false;
      return true;
    })
    .sort((a, b) => {
      const dateCmp = (a.date || "").localeCompare(b.date || "");
      if (dateCmp !== 0) return dateCmp;
      const idxA = ROLE_DISPLAY_ORDER.indexOf((a.category || "worship_leader") as MinistryScheduleCategory);
      const idxB = ROLE_DISPLAY_ORDER.indexOf((b.category || "worship_leader") as MinistryScheduleCategory);
      return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB);
    });

  const groupedByMonth: Record<string, WorshipLeaderScheduleItem[]> = {};
  filteredItems.forEach((it) => {
    if (!groupedByMonth[it.month]) groupedByMonth[it.month] = [];
    groupedByMonth[it.month].push(it);
  });

  const handleCopyRoster = async (itemsToCopy = filteredItems, customTitle?: string) => {
    if (!itemsToCopy || itemsToCopy.length === 0) {
      showToast("warning", "No schedule items to copy");
      return;
    }
    let sub = "";
    if (selectedMonth !== "all") sub = `Month: ${selectedMonth}`;
    if (selectedServiceFilter !== "all") {
      const svcName = selectedServiceFilter === "midweek" ? "Mid-Week Service" : "Sunday Service";
      sub = sub ? `${sub} • ${svcName}` : `Service: ${svcName}`;
    }

    const text = formatMinistryScheduleForClipboard(itemsToCopy, {
      title: customTitle || "📋 MINISTRY SCHEDULE / ROSTER",
      subtitle: sub || undefined,
    });

    const ok = await copyTextToClipboard(text);
    if (ok) {
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
      showToast("success", "Ministry roster copied to clipboard!");
    } else {
      showToast("error", "Failed to copy roster to clipboard");
    }
  };

  const triggerAddFromCurrentFilter = () => {
    setShowAddMenu((prev) => !prev);
  };

  const activeFormMeta = MINISTRY_ROLES[formCategory];
  const isFormMidweek =
    activeFormMeta.midweekOnly || (activeFormMeta.supportsMidweek && formServiceType === "midweek");

  return (
    <div className={embedded ? "w-full" : "fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"}>
      <input
        type="file"
        ref={fileInputRef}
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) processImageFiles(files);
          e.target.value = "";
        }}
      />
      <input
        type="file"
        ref={cameraInputRef}
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) processImageFiles(files);
          e.target.value = "";
        }}
      />

      {/* Main Modal Container */}
      <div role={embedded ? "region" : "dialog"} aria-label="Ministry Schedule" className={embedded ? "relative w-full flex flex-col" : "relative w-full max-w-2xl max-h-[92dvh] bg-white dark:bg-gray-900 rounded-3xl shadow-2xl border border-gray-200 dark:border-gray-700 flex flex-col overflow-hidden"}>
        {!embedded && (
        <div className="shrink-0 flex items-center gap-3 px-4 sm:px-5 py-4 border-b border-gray-200 dark:border-gray-700">
          <h3 className="flex-1 min-w-0 text-xl font-extrabold text-gray-900 dark:text-white">Ministry Schedule</h3>
          <button onClick={onClose} aria-label="Close" className="w-10 h-10 shrink-0 flex items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">
            <X size={18} />
          </button>
        </div>
        )}

        <div className={embedded ? "space-y-3" : "flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 pt-4 pb-4 space-y-3"}>
          {/* Service and month filters */}
          <div className={`grid grid-cols-1 min-[360px]:grid-cols-2 gap-2 ${embedded ? "max-w-md" : ""}`}>
            <select aria-label="Service" value={selectedServiceFilter}
              onChange={(e) => setSelectedServiceFilter(e.target.value as "all" | "sunday" | "midweek")}
              className="min-w-0 w-full min-h-[42px] pl-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-[13px] font-bold truncate">
              <option value="all">All services</option>
              <option value="sunday">Sunday Service</option>
              <option value="midweek">Mid-Week Service</option>
            </select>
            <select aria-label="Month" value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="min-w-0 w-full min-h-[42px] pl-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-[13px] font-bold truncate">
              <option value="all">All months</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          {isOcrProcessing && (
            <div className="p-6 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/50 flex items-center gap-4 animate-pulse">
              <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white shrink-0">
                <Loader2 size={20} className="animate-spin" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                  <Sparkles size={16} className="text-indigo-600 dark:text-indigo-400" />
                  {ocrProgress && ocrProgress.total > 1
                    ? `Scanning Ministry Schedule Photo ${ocrProgress.current} of ${ocrProgress.total}...`
                    : "Scanning Ministry Schedule Image..."}
                </h4>
                <p className="text-xs text-indigo-700 dark:text-indigo-300 mt-0.5">
                  Extracting Sunday & Mid-week dates and all ministry assignments from your photo(s).
                </p>
              </div>
            </div>
          )}

          {!isLoading && filteredItems.length === 0 && !isOcrProcessing && (
            <div className="rounded-2xl border border-dashed border-gray-300 dark:border-gray-700 px-4 py-10 text-center">
              <p className="text-base font-bold text-gray-900 dark:text-white">No ministry schedules found</p>
              <p className="text-[13px] text-gray-500 dark:text-gray-400 mt-1">
                Add an assignment, schedule Worship Leaders on the Calendar (they show here), or upload a photo of your church board schedule.
              </p>
            </div>
          )}

          {isLoading && filteredItems.length === 0 && (
            <div className="py-16 flex flex-col items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
              <Loader2 size={28} className="animate-spin text-indigo-500" /> Loading ministry schedules…
            </div>
          )}

          {/* One card per service date, grouped by month */}
          {Object.entries(groupedByMonth).map(([monthName, monthList]) => {
            const days: { key: string; date: string; service: string; items: WorshipLeaderScheduleItem[] }[] = [];
            monthList.forEach((item) => {
              const isMidweek = item.preacherServiceType === "midweek" || item.category === "prayer_leader";
              const service = isMidweek ? "Mid-week Service" : item.category === "youth_facilitator" ? "Youth Fellowship" : "Sunday Service";
              const key = `${item.date}|${service}`;
              const day = days.find(d => d.key === key);
              if (day) day.items.push(item); else days.push({ key, date: item.date, service, items: [item] });
            });
            const iconBtn = "w-9 h-9 shrink-0 flex items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700";
            return (
              <section key={monthName} className={embedded ? "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 items-start" : "space-y-2.5"}>
                <div className="col-span-full flex items-center gap-2 pt-1">
                  <h4 className="flex-1 min-w-0 text-[15px] font-bold text-gray-900 dark:text-white">{monthName}</h4>
                  <button type="button" aria-label={`Copy ${monthName}`} title="Copy month" className={iconBtn}
                    onClick={() => handleCopyRoster(monthList, `📋 MINISTRY SCHEDULE — ${monthName.toUpperCase()}`)}>
                    <Copy size={16} />
                  </button>
                  {canAddRotation && monthList.some((it) => !it.fromCalendar) && (
                    <button type="button" aria-label={`Delete ${monthName}`} title="Delete month" className={`${iconBtn} !text-red-600 dark:!text-red-400`}
                      onClick={() => handleDeleteMonth(monthName, monthList)}>
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>

                {days.map((day) => {
                  const date = new Date(day.date + "T00:00:00");
                  return (
                    <div key={day.key} data-day className="rounded-2xl px-3.5 pt-3 pb-1 bg-white dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/60">
                      <div className="flex items-center gap-3 mb-2.5">
                        <span className="w-12 shrink-0 py-1.5 rounded-xl flex flex-col items-center leading-tight bg-gray-100 dark:bg-gray-700/60">
                          <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400">{date.toLocaleDateString("en-US", { weekday: "short" })}</span>
                          <span className="text-xl font-extrabold text-gray-900 dark:text-white">{date.getDate()}</span>
                        </span>
                        <span className="text-sm font-bold text-gray-900 dark:text-white">{day.service}</span>
                      </div>

                      {day.items.map((item) => {
                        const category = (item.category || "worship_leader") as MinistryScheduleCategory;
                        const meta = MINISTRY_ROLES[category] || MINISTRY_ROLES.worship_leader;
                        const teamList =
                          meta.isMultiPerson && item.assignedMembers && item.assignedMembers.length > 0
                            ? item.assignedMembers
                            : meta.isMultiPerson && item.worshipLeader
                            ? item.worshipLeader.split(",").map((s) => s.trim()).filter(Boolean)
                            : [];
                        const extra =
                          category === "worship_leader" && (item.backupSingers || []).length > 0 ? `Backups: ${item.backupSingers.join(", ")}`
                          : category === "preacher" && item.sermonTitle ? `"${item.sermonTitle}"`
                          : category === "youth_facilitator" && item.topicSharing ? `"${item.topicSharing}"`
                          : "";
                        const role = getRoleLabel(item);
                        return (
                          <div key={item.id} className="flex items-start gap-2 py-2.5 border-t border-gray-200 dark:border-gray-700">
                            <span className="w-24 sm:w-40 shrink-0 pt-0.5 text-xs font-bold text-gray-500 dark:text-gray-400 break-words">{role}</span>
                            <span className="flex-1 min-w-0 break-words">
                              <span className="text-sm font-bold text-gray-900 dark:text-white">
                                {teamList.length > 0 ? teamList.join(", ") : item.worshipLeader}
                              </span>
                              {item.isGuestSpeaker && (
                                <span className="inline-block ml-1.5 px-2 py-0.5 rounded-full align-middle text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">Guest</span>
                              )}
                              {item.fromCalendar && (
                                <span className="inline-block ml-1.5 px-2 py-0.5 rounded-full align-middle text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">From Calendar</span>
                              )}
                              {extra && <span className="block text-xs text-gray-500 dark:text-gray-400">{extra}</span>}
                            </span>
                            {canManageItem(item) && (
                              <span className="flex gap-1 shrink-0">
                                <button onClick={() => openManualEdit(item)} aria-label={`Edit ${role}`} title="Edit" className={iconBtn}>
                                  <Pencil size={15} />
                                </button>
                                <button onClick={() => handleDeleteItem(item)} aria-label={`Delete ${role}`} title="Delete" className={`${iconBtn} !text-red-600 dark:!text-red-400`}>
                                  <Trash2 size={15} />
                                </button>
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>

        {canAddRotation && (
          <div className={embedded ? "order-first flex gap-2 mb-3 sm:justify-end [&>button]:sm:flex-none [&>button]:sm:px-5" : "shrink-0 relative flex gap-2 px-4 sm:px-5 py-3.5 border-t border-gray-200 dark:border-gray-700"}>
            <button onClick={() => fileInputRef.current?.click()} title="Import Church Board Schedule Photo"
              className="min-h-[46px] px-4 flex items-center justify-center gap-2 rounded-2xl text-sm font-bold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200">
              <Upload size={16} /> Upload photo
            </button>
            <button onClick={triggerAddFromCurrentFilter} aria-expanded={showAddMenu}
              className="flex-1 min-h-[46px] flex items-center justify-center gap-2 rounded-2xl text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700">
              <Plus size={16} /> Add schedule
            </button>
          </div>
        )}
      </div>

      {/* Role picker: its own layer, so the window around it can never cut it off */}
      {showAddMenu && createPortal(
        <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center sm:p-4 bg-black/60" onClick={() => setShowAddMenu(false)}>
          <div role="dialog" aria-label="Select ministry role" onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl">
            <div className="flex items-center gap-3 mb-3">
              <h4 className="flex-1 text-base font-bold text-gray-900 dark:text-white">Who are you scheduling?</h4>
              <button type="button" onClick={() => setShowAddMenu(false)} aria-label="Close role list" className="w-10 h-10 flex items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                    {(() => {
                      const defaultSvc = selectedServiceFilter === "midweek" ? "midweek" : "sunday";
                      const menuRoles: Array<{ cat: MinistryScheduleCategory; label: string; hover: string }> = [
                        { cat: "preacher", label: "Preacher", hover: "hover:bg-amber-50 dark:hover:bg-white/5" },
                        { cat: "worship_leader", label: "Worship Leader", hover: "hover:bg-violet-50 dark:hover:bg-white/5" },
                        { cat: "reminder", label: "Reminder", hover: "hover:bg-sky-50 dark:hover:bg-white/5" },
                        { cat: "youth_facilitator", label: "Youth Facilitator", hover: "hover:bg-pink-50 dark:hover:bg-white/5" },
                        { cat: "ushers", label: "Ushers", hover: "hover:bg-emerald-50 dark:hover:bg-white/5" },
                        { cat: "childrens_food_prep", label: "Children's Ministry Food Prep", hover: "hover:bg-lime-50 dark:hover:bg-white/5" },
                        { cat: "childrens_teachers", label: "Children's Ministry Teachers", hover: "hover:bg-orange-50 dark:hover:bg-white/5" },
                        { cat: "discipleship_teacher", label: "Discipleship Teacher", hover: "hover:bg-indigo-50 dark:hover:bg-white/5" },
                        { cat: "dishwashers", label: "Dishwashers", hover: "hover:bg-cyan-50 dark:hover:bg-white/5" },
                        { cat: "cleaners", label: "Cleaners", hover: "hover:bg-teal-50 dark:hover:bg-white/5" },
                      ];
                      return menuRoles.map((r) => (
                        <button
                          key={r.cat}
                          onClick={() => openManualAdd(r.cat, defaultSvc)}
                          className={`min-w-0 min-h-[48px] flex items-center gap-2.5 px-3.5 rounded-xl text-left text-[13px] font-bold bg-gray-50 dark:bg-gray-700/40 text-gray-700 dark:text-gray-200 ${r.hover}`}
                        >
                          {renderRoleIcon(r.cat)}
                          <span>{r.label}</span>
                        </button>
                      ));
                    })()}
            </div>
          </div>
        </div>
      , document.body)}

      {/* ── Manual Add / Edit Modal ──────────────────────────────────────────── */}
      {showEditModal && createPortal((() => {
        const SOFT = "min-h-[46px] rounded-2xl text-sm font-bold bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200";
        const INPUT = "mt-1.5 w-full min-w-0 min-h-[44px] rounded-xl px-3.5 text-sm font-normal bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white placeholder-gray-400 outline-none focus:ring-2 focus:ring-indigo-500";
        const LABEL = "block text-[13px] font-bold text-gray-900 dark:text-white";
        const navBtn = "w-9 h-9 flex items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200 disabled:opacity-30";

        const year = calendarMonth.getFullYear();
        const month = calendarMonth.getMonth();
        const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
        const targetDay = isFormMidweek ? 3 : 0;
        const isoOf = (d: number) => `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const showMonth = (by: number) => setCalendarMonth(new Date(year, month + by, 1, 12, 0, 0));

        const same = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase();
        const isMulti = !!activeFormMeta.isMultiPerson && !activeFormMeta.isGroupRole;
        const isGroup = !!activeFormMeta.isGroupRole;
        const chosen = isMulti
          ? formAssignedMembers
          : formLeader && formLeader !== "__guest__" ? [formLeader] : [];
        const base = isGroup ? FELLOWSHIP_GROUPS : selectableMembers.map(m => m.name);
        // Names already saved that are not in the list stay visible, so they can be unticked
        const names = [...chosen.filter(c => !base.some(n => same(n, c))), ...base];
        const search = formCustomMemberInput.trim();
        const shown = names.filter(n => n.toLowerCase().includes(search.toLowerCase()));
        const canAddTyped = (isMulti || isGroup) && !!search && !names.some(n => same(n, search));
        const isChosen = (name: string) => chosen.some(c => same(c, name));
        const clearGuest = () => { setFormIsGuestSpeaker(false); setFormGuestSpeakerName(""); };
        const toggle = (name: string) => {
          if (isMulti) {
            const saved = formAssignedMembers.find(c => same(c, name));
            if (saved) handleRemoveTeamMember(saved); else handleAddTeamMember(name);
          } else {
            clearGuest();
            setFormLeader(isChosen(name) ? "" : name);
          }
        };
        const addTyped = () => {
          if (!canAddTyped) return;
          if (isMulti) handleAddTeamMember(search); else setFormLeader(search);
          setFormCustomMemberInput("");
        };
        const row = (key: string, label: string, on: boolean, onClick: () => void, initial: string) => (
          <button key={key} type="button" onClick={onClick} aria-pressed={on}
            className={`w-full flex items-center gap-3 px-2 py-2 rounded-xl text-left ${on ? "bg-indigo-50 dark:bg-indigo-900/30" : "hover:bg-gray-50 dark:hover:bg-gray-700/50"}`}>
            <span className="w-8 h-8 shrink-0 rounded-full bg-indigo-600 text-white text-xs font-extrabold flex items-center justify-center">{initial}</span>
            <span className="flex-1 min-w-0 truncate text-sm font-bold text-gray-900 dark:text-white">{label}</span>
            <span className={`w-6 h-6 shrink-0 rounded-lg border-2 flex items-center justify-center ${on ? "bg-indigo-600 border-indigo-600 text-white" : "border-gray-300 dark:border-gray-600"}`}>
              {on && <Check size={14} strokeWidth={3} />}
            </span>
          </button>
        );
        const title = `${editingItem ? "Edit" : "Add"} schedule`;

        return (
          <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4">
            <div role="dialog" aria-label={title}
              className="w-full sm:max-w-md max-h-[94dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl">
              <div className="shrink-0 flex items-center gap-3 px-5 py-4 border-b border-gray-200 dark:border-gray-700">
                <h4 className="flex-1 min-w-0 text-xl font-extrabold text-gray-900 dark:text-white">
                  {title}
                  {editingItem && <span className="block text-[13px] font-bold text-gray-500 dark:text-gray-400">{activeFormMeta.label}</span>}
                </h4>
                <button type="button" onClick={() => setShowEditModal(false)} aria-label="Close"
                  className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300">
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleSaveManualForm} className="flex-1 min-h-0 flex flex-col">
                <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3">
                  {!editingItem && (
                    <label className={LABEL}>Ministry
                      <select
                        value={formCategory}
                        onChange={(e) => {
                          const nextCat = e.target.value as MinistryScheduleCategory;
                          const nextMeta = MINISTRY_ROLES[nextCat];
                          setFormCategory(nextCat);
                          const nextSvc: PreacherServiceType = nextMeta.midweekOnly
                            ? "midweek"
                            : nextMeta.supportsMidweek
                            ? formServiceType
                            : "sunday";
                          setFormServiceType(nextSvc);
                          const nextDate = computeNextServiceDate(nextSvc);
                          setFormDate(nextDate.toISOString().split("T")[0]);
                          setCalendarMonth(new Date(nextDate.getFullYear(), nextDate.getMonth(), 1, 12, 0, 0));
                          setFormLeader("");
                          setFormAssignedMembers([]);
                          setFormCustomMemberInput("");
                          clearGuest();
                        }}
                        className={INPUT}
                      >
                        {ROLE_DISPLAY_ORDER.map((cat) => (
                          <option key={cat} value={cat}>{MINISTRY_ROLES[cat].label}</option>
                        ))}
                      </select>
                    </label>
                  )}

                  {activeFormMeta.supportsMidweek && !activeFormMeta.midweekOnly && (
                    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Service type">
                      {(["sunday", "midweek"] as PreacherServiceType[]).map((svc) => (
                        <button key={svc} type="button" aria-pressed={formServiceType === svc}
                          onClick={() => {
                            setFormServiceType(svc);
                            const d = computeNextServiceDate(svc);
                            setFormDate(d.toISOString().split("T")[0]);
                            setCalendarMonth(new Date(d.getFullYear(), d.getMonth(), 1, 12, 0, 0));
                          }}
                          className={`min-h-[42px] rounded-xl text-[13px] font-bold ${formServiceType === svc ? "bg-indigo-600 text-white" : "bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200"}`}>
                          {svc === "sunday" ? "Sunday Service" : "Mid-week (Wed)"}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="rounded-2xl p-2.5 border border-gray-200 dark:border-gray-700">
                    <div className="flex items-center justify-between mb-1.5">
                      <button type="button" onClick={() => showMonth(-1)} disabled={isoOf(1).slice(0, 7) <= todayStr.slice(0, 7)} aria-label="Previous month" className={navBtn}><ChevronLeft size={16} /></button>
                      <span className="text-sm font-bold text-gray-900 dark:text-white">{calendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>
                      <button type="button" onClick={() => showMonth(1)} aria-label="Next month" className={navBtn}><ChevronRight size={16} /></button>
                    </div>
                    <div className="grid grid-cols-7 gap-y-0.5 text-center">
                      {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                        <span key={i} className="text-[11px] font-bold text-gray-400">{d}</span>
                      ))}
                      {Array.from({ length: new Date(year, month, 1).getDay() }, (_, i) => <span key={`blank${i}`} />)}
                      {Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => {
                        const iso = isoOf(i + 1);
                        const off = iso < todayStr || new Date(year, month, i + 1).getDay() !== targetDay;
                        return (
                          <button key={iso} type="button" data-date={iso} disabled={off} aria-pressed={formDate === iso} onClick={() => setFormDate(iso)}
                            className={`min-h-[36px] rounded-xl text-[13px] font-bold ${formDate === iso ? "bg-indigo-600 text-white" : off ? "text-gray-300 dark:text-gray-600" : "text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-gray-700"}`}>
                            {i + 1}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <p className="text-sm font-bold text-gray-900 dark:text-white" aria-live="polite">
                    {formDate
                      ? new Date(formDate + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
                      : "Pick a date"}
                  </p>

                  <div>
                    <label className={LABEL}>
                      {isGroup ? "Fellowship group" : isMulti ? `Team members (${formAssignedMembers.length})` : activeFormMeta.label}
                      <input type="text" value={formCustomMemberInput}
                        onChange={(e) => setFormCustomMemberInput(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTyped(); } }}
                        placeholder={isMulti || isGroup ? "Search or type a name" : "Search"}
                        className={INPUT} />
                    </label>
                    <div className="mt-2 max-h-56 overflow-y-auto rounded-2xl p-1 border border-gray-200 dark:border-gray-700">
                      {canAddTyped && (
                        <button type="button" onClick={addTyped} className="w-full px-2 py-2.5 rounded-xl text-left text-sm font-bold text-indigo-600 dark:text-indigo-300 break-words">
                          Add “{search}”
                        </button>
                      )}
                      {shown.map(n => row(n, n, isChosen(n), () => toggle(n), n[0]?.toUpperCase() || "?"))}
                      {!isMulti && !isGroup && formCategory !== "worship_leader" &&
                        row("__guest__", "Guest or other name", formIsGuestSpeaker, () => {
                          if (formIsGuestSpeaker) { clearGuest(); setFormLeader(""); }
                          else { setFormIsGuestSpeaker(true); setFormLeader("__guest__"); setFormGuestSpeakerName(search); }
                        }, "+")}
                      {shown.length === 0 && !canAddTyped && (
                        <p className="px-2 py-2 text-[13px] text-gray-500 dark:text-gray-400">No matches found.</p>
                      )}
                    </div>
                  </div>

                  {formIsGuestSpeaker && !isMulti && !isGroup && (
                    <label className={LABEL}>Guest name
                      <input type="text" value={formGuestSpeakerName} onChange={(e) => setFormGuestSpeakerName(e.target.value)}
                        placeholder="e.g. Pastor, Mommy, Guest" className={INPUT} />
                    </label>
                  )}

                  {formCategory === "worship_leader" && (
                    <div className="grid grid-cols-2 gap-2">
                      {([["Backup singer 1", formBackup1, setFormBackup1], ["Backup singer 2", formBackup2, setFormBackup2]] as const).map(([label, value, set]) => (
                        <label key={label} className={`${LABEL} min-w-0`}>{label}
                          <select value={value} onChange={(e) => set(e.target.value)} className={INPUT}>
                            <option value="">Choose</option>
                            {selectableMembers.map((m) => (
                              <option key={m.id} value={m.name}>{m.name}</option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>
                  )}

                  {formCategory === "preacher" && (
                    <label className={LABEL}>Sermon title <span className="font-normal text-gray-500 dark:text-gray-400">(optional)</span>
                      <input type="text" placeholder="e.g. Living in Faith & Grace" value={formSermonTitle} onChange={(e) => setFormSermonTitle(e.target.value)} className={INPUT} />
                    </label>
                  )}

                  {formCategory === "youth_facilitator" && (
                    <label className={LABEL}>Sharing topic <span className="font-normal text-gray-500 dark:text-gray-400">(optional)</span>
                      <input type="text" placeholder="e.g. Identity in Christ" value={formTopicSharing} onChange={(e) => setFormTopicSharing(e.target.value)} className={INPUT} />
                    </label>
                  )}

                  <label className={LABEL}>Notes <span className="font-normal text-gray-500 dark:text-gray-400">(optional)</span>
                    <input type="text" placeholder="e.g. Thanksgiving Sunday" value={formNotes} onChange={(e) => setFormNotes(e.target.value)} className={INPUT} />
                  </label>
                </div>

                <div className="shrink-0 flex gap-2 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-200 dark:border-gray-700">
                  <button type="button" onClick={() => setShowEditModal(false)} className={`${SOFT} px-5`}>Cancel</button>
                  <button type="submit" disabled={isSavingForm}
                    className="flex-1 min-h-[46px] flex items-center justify-center gap-2 rounded-2xl text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60">
                    {isSavingForm && <Loader2 size={15} className="animate-spin" />}
                    Save schedule
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })(), document.body)}

      {/* ── AI OCR Preview & Confirmation Modal ─────────────────────────────── */}
      {ocrPreviewItems && createPortal((() => {
        const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
        // Same checks the save uses, so what is marked here is what happens
        const skipReason = (it: Partial<WorshipLeaderScheduleItem>) =>
          !it.date ? "No date, skipped" : it.date < todayStr ? "Past date, skipped" : !it.worshipLeader ? "No name, skipped" : "";
        const replaces = (it: Partial<WorshipLeaderScheduleItem>) => items.some(x =>
          x.date === it.date &&
          (x.category || "worship_leader") === (it.category || "worship_leader") &&
          (x.preacherServiceType || "sunday") === (it.preacherServiceType || "sunday"));
        const saveCount = ocrPreviewItems.filter(it => !skipReason(it)).length;
        const found = ocrPreviewItems.length + removedOcr.length;
        const remove = (index: number) => {
          setRemovedOcr(prev => [...prev, { item: ocrPreviewItems[index], index }]);
          setOcrPreviewItems(ocrPreviewItems.filter((_, i) => i !== index));
        };
        const undo = () => {
          const last = removedOcr[removedOcr.length - 1];
          const next = [...ocrPreviewItems];
          next.splice(last.index, 0, last.item);
          setOcrPreviewItems(next);
          setRemovedOcr(removedOcr.slice(0, -1));
        };
        const tag = "inline-block mt-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200";

        return (
          <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4">
            <div role="dialog" aria-label="Check the entries"
              className="w-full sm:max-w-md max-h-[94dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl">
              <div className="shrink-0 flex items-center gap-3 px-5 py-4 border-b border-gray-200 dark:border-gray-700">
                <h4 className="flex-1 min-w-0 text-xl font-extrabold text-gray-900 dark:text-white">Check the entries</h4>
                <button type="button" onClick={() => setOcrPreviewItems(null)} disabled={isSavingOcr} aria-label="Close"
                  className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300">
                  <X size={16} />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-2.5">
                <p className="text-[13px] text-gray-500 dark:text-gray-400">
                  {found} upcoming entr{found === 1 ? "y" : "ies"} found in your photo (past dates are left out). Nothing is saved yet.
                </p>
                {ocrPreviewItems.map((item, idx) => {
                  const date = item.date ? new Date(item.date + "T00:00:00") : null;
                  const skipped = skipReason(item);
                  const role = getRoleLabel(item);
                  return (
                    <div key={idx} data-entry className="flex items-center gap-3 rounded-2xl p-3 border border-gray-200 dark:border-gray-700">
                      <span className={`w-12 shrink-0 min-h-[50px] rounded-xl flex flex-col items-center justify-center leading-tight bg-gray-100 dark:bg-gray-700/60 ${skipped ? "opacity-50" : ""}`}>
                        {date && !isNaN(date.getTime()) ? (
                          <>
                            <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400">{date.toLocaleDateString("en-US", { month: "short" })}</span>
                            <span className="text-xl font-extrabold text-gray-900 dark:text-white">{date.getDate()}</span>
                          </>
                        ) : <span className="text-lg font-extrabold text-gray-400">?</span>}
                      </span>
                      <div className="flex-1 min-w-0 break-words">
                        <p className="text-xs text-gray-500 dark:text-gray-400">{role}</p>
                        <p className={`text-sm font-bold text-gray-900 dark:text-white ${skipped ? "opacity-60" : ""}`}>{item.worshipLeader || "(Empty)"}</p>
                        {(item.backupSingers || []).length > 0 && (
                          <p className="text-xs text-gray-500 dark:text-gray-400">Backups: {item.backupSingers!.join(", ")}</p>
                        )}
                        {skipped ? <span className={tag}>{skipped}</span> : replaces(item) ? <span className={tag}>Replaces existing</span> : null}
                      </div>
                      <button type="button" onClick={() => remove(idx)} disabled={isSavingOcr} aria-label={`Remove ${role}, ${item.worshipLeader || "empty"}`} title="Remove entry"
                        className="w-9 h-9 shrink-0 flex items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-700/60 text-red-600 dark:text-red-400">
                        <Trash2 size={15} />
                      </button>
                    </div>
                  );
                })}
                {removedOcr.length > 0 && (
                  <button type="button" onClick={undo} disabled={isSavingOcr} className="w-full min-h-[38px] text-[13px] font-bold text-indigo-600 dark:text-indigo-300">
                    Undo remove
                  </button>
                )}
              </div>

              <div className="shrink-0 flex gap-2 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-200 dark:border-gray-700">
                <button type="button" onClick={() => setOcrPreviewItems(null)} disabled={isSavingOcr}
                  className="min-h-[46px] px-5 rounded-2xl text-sm font-bold bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200">
                  Cancel
                </button>
                <button type="button" onClick={handleSaveOcrPreview} disabled={isSavingOcr || saveCount === 0}
                  className="flex-1 min-h-[46px] flex items-center justify-center gap-2 rounded-2xl text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50">
                  {isSavingOcr && <Loader2 size={15} className="animate-spin" />}
                  Save {saveCount} {saveCount === 1 ? "entry" : "entries"}
                </button>
              </div>
            </div>
          </div>
        );
      })(), document.body)}
    </div>
  );
}
