import React, { useState, useEffect, useRef, useMemo } from "react";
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
  ChevronDown,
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

interface WorshipLeadersScheduleModalProps {
  isOpen: boolean;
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

const MINISTRY_ROLES: Record<MinistryScheduleCategory, RoleMeta> = {
  worship_leader: {
    category: "worship_leader",
    label: "Worship Leader",
    shortLabel: "Worship Leaders",
    supportsMidweek: false,
    badgeClass: "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200",
    iconColor: "text-violet-600 dark:text-violet-400",
  },
  preacher: {
    category: "preacher",
    label: "Preacher",
    shortLabel: "Preachers",
    supportsMidweek: true,
    badgeClass: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
    iconColor: "text-amber-600 dark:text-amber-400",
  },
  reminder: {
    category: "reminder",
    label: "Reminder",
    shortLabel: "Reminders",
    supportsMidweek: true,
    badgeClass: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
    iconColor: "text-sky-600 dark:text-sky-400",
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
  childrens_teachers: {
    category: "childrens_teachers",
    label: "Children's Ministry Teachers",
    shortLabel: "Children's Teachers",
    supportsMidweek: true,
    isMultiPerson: true,
    badgeClass: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200",
    iconColor: "text-orange-600 dark:text-orange-400",
  },
  childrens_food_prep: {
    category: "childrens_food_prep",
    label: "Children's Ministry Food Prep.",
    shortLabel: "Children's Food Prep",
    supportsMidweek: false,
    isMultiPerson: true,
    badgeClass: "bg-lime-100 text-lime-800 dark:bg-lime-900/40 dark:text-lime-200",
    iconColor: "text-lime-600 dark:text-lime-400",
  },
  youth_facilitator: {
    category: "youth_facilitator",
    label: "Youth Fellowship Facilitator",
    shortLabel: "Youth Facilitators",
    supportsMidweek: false,
    badgeClass: "bg-pink-100 text-pink-800 dark:bg-pink-900/40 dark:text-pink-200",
    iconColor: "text-pink-600 dark:text-pink-400",
  },
  discipleship_teacher: {
    category: "discipleship_teacher",
    label: "Discipleship Teacher",
    shortLabel: "Discipleship Teachers",
    supportsMidweek: false,
    badgeClass: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200",
    iconColor: "text-indigo-600 dark:text-indigo-400",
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
  cleaners: {
    category: "cleaners",
    label: "Cleaners",
    shortLabel: "Cleaners",
    supportsMidweek: false,
    isGroupRole: true,
    badgeClass: "bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200",
    iconColor: "text-teal-600 dark:text-teal-400",
  },
  dishwashers: {
    category: "dishwashers",
    label: "Dishwashers",
    shortLabel: "Dishwashers",
    supportsMidweek: false,
    isGroupRole: true,
    badgeClass: "bg-cyan-100 text-cyan-800 dark:bg-cyan-900/40 dark:text-cyan-200",
    iconColor: "text-cyan-600 dark:text-cyan-400",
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
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>("all");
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
  const [showCalendarPopover, setShowCalendarPopover] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState<Date>(new Date());

  // OCR Processing & Preview State
  const [isOcrProcessing, setIsOcrProcessing] = useState(false);
  const [ocrPreviewItems, setOcrPreviewItems] = useState<Partial<WorshipLeaderScheduleItem>[] | null>(null);
  const [isSavingOcr, setIsSavingOcr] = useState(false);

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

    const q = query(collection(db, "worship_leader_schedules"), orderBy("date", "asc"));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const fetched: WorshipLeaderScheduleItem[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            category: data.category || "worship_leader",
            preacherServiceType:
              data.preacherServiceType ||
              (data.category === "prayer_leader" ? "midweek" : "sunday"),
            ...data,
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
              deleteDoc(doc(db, "worship_leader_schedules", pastItem.id)).catch((e) =>
                console.warn("Failed to auto-delete past rotation:", pastItem.id, e)
              )
            )
          );
        }
      },
      (err) => {
        console.warn("Failed to listen to ministry schedules from Firestore:", err);
        setIsLoading(false);
      }
    );

    return () => unsubscribe();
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
  const selectableMembers = allMembers.filter((m) => !isExcludedName(m.name));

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
    setShowCalendarPopover(false);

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
    setShowCalendarPopover(false);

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
        await setDoc(doc(db, "worship_leader_schedules", docId), firestoreData);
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
          await deleteDoc(doc(db, "worship_leader_schedules", item.id));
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

  // ── 5. OCR / Image Schedule Import (Supports Full Sunday & Mid-week Charts) ─
  const processImageFile = async (file: File) => {
    setShowAddMenu(false);
    setIsOcrProcessing(true);

    try {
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
        throw new Error("No schedule entries could be detected from the image.");
      }

      const validCategories = Object.keys(MINISTRY_ROLES) as MinistryScheduleCategory[];

      // Normalize aliases/nicknames on uploaded schedule screens (e.g. Mheljun / Meljun / Meljhun / Mhel jun -> Jay)
      const normalizeRosterName = (raw: string): string => {
        const trimmed = raw.trim();
        if (!trimmed) return "";
        if (/^(?:mhel\s*jh?un|mel\s*jh?un)$/i.test(trimmed)) return "Jay";
        return trimmed.replace(/\b(?:mhel\s*jh?un|mel\s*jh?un)\b/gi, "Jay");
      };

      const formatted: Partial<WorshipLeaderScheduleItem>[] = parsed.map((entry, idx) => {
        const cat: MinistryScheduleCategory = validCategories.includes(entry.category)
          ? entry.category
          : "worship_leader";
        const svc: PreacherServiceType =
          entry.preacherServiceType === "midweek" || cat === "prayer_leader" ? "midweek" : "sunday";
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
          id: `ocr_${cat}_${entry.date || idx}_${Date.now()}_${idx}`,
          date: entry.date || "",
          month: entry.month || "",
          category: cat,
          preacherServiceType: svc,
          worshipLeader: primary,
          assignedMembers: assigned,
          backupSingers: backups,
          completed: false,
        };
      });

      setOcrPreviewItems(formatted);
      showToast("success", `Recognized ${formatted.length} ministry schedule entries!`);
    } catch (e: any) {
      console.error("OCR parse failure:", e);
      showToast("error", e.message || "Failed to parse schedule image.");
    } finally {
      setIsOcrProcessing(false);
    }
  };

  const handleSaveOcrPreview = async () => {
    if (!ocrPreviewItems || !ocrPreviewItems.length) return;
    setIsSavingOcr(true);

    try {
      const newItemsToSave: WorshipLeaderScheduleItem[] = [];

      for (const item of ocrPreviewItems) {
        if (!item.date || !item.worshipLeader) continue;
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

        newItemsToSave.push({
          id: docId,
          date: item.date,
          month: monthStr,
          category: cat,
          preacherServiceType: svc,
          worshipLeader: item.worshipLeader.trim(),
          worshipLeaderId: leaderMem?.id || "",
          worshipLeaderPhoto: leaderMem?.photo || "",
          assignedMembers: item.assignedMembers || [],
          backupSingers: item.backupSingers || [],
          completed: existingForSlot ? existingForSlot.completed : false,
          notes: existingForSlot?.notes || "",
          created_at: existingForSlot?.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }

      let cloudWriteFailures = 0;
      await Promise.all(
        newItemsToSave.map(async (newItem) => {
          try {
            const firestoreData = JSON.parse(JSON.stringify(newItem));
            await setDoc(doc(db, "worship_leader_schedules", newItem.id), firestoreData);
          } catch (dbErr) {
            cloudWriteFailures++;
            console.warn("Firestore save warning (persisting locally):", dbErr);
          }
        })
      );

      setItems((prev) => {
        const savedIds = new Set(newItemsToSave.map((it) => it.id));
        const filtered = prev.filter((it) => !savedIds.has(it.id));
        const next = [...filtered, ...newItemsToSave].sort((a, b) => a.date.localeCompare(b.date));
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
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

  const filteredItems = mergedItems.filter((item) => {
    const cat = item.category || "worship_leader";
    const isMidweek = item.preacherServiceType === "midweek";

    if (selectedCategoryFilter !== "all") {
      if (selectedCategoryFilter === "preacher_sunday" && (cat !== "preacher" || isMidweek)) return false;
      else if (selectedCategoryFilter === "preacher_midweek" && (cat !== "preacher" || !isMidweek)) return false;
      else if (selectedCategoryFilter === "reminder_sunday" && (cat !== "reminder" || isMidweek)) return false;
      else if (selectedCategoryFilter === "reminder_midweek" && (cat !== "reminder" || !isMidweek)) return false;
      else if (selectedCategoryFilter === "ushers_sunday" && (cat !== "ushers" || isMidweek)) return false;
      else if (selectedCategoryFilter === "ushers_midweek" && (cat !== "ushers" || !isMidweek)) return false;
      else if (selectedCategoryFilter === "childrens_teachers_sunday" && (cat !== "childrens_teachers" || isMidweek)) return false;
      else if (selectedCategoryFilter === "childrens_teachers_midweek" && (cat !== "childrens_teachers" || !isMidweek)) return false;
      else if (
        !selectedCategoryFilter.endsWith("_sunday") &&
        !selectedCategoryFilter.endsWith("_midweek") &&
        cat !== selectedCategoryFilter
      ) {
        return false;
      }
    }

    if (selectedMonth !== "all" && item.month !== selectedMonth) return false;
    return true;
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
    if (selectedCategoryFilter !== "all") {
      const labelMap: Record<string, string> = {
        worship_leader: "Worship Leaders",
        preacher_sunday: "Sunday Preachers",
        preacher_midweek: "Mid-week Preachers",
        reminder_sunday: "Sunday Reminders",
        reminder_midweek: "Mid-week Reminders",
        ushers_sunday: "Sunday Ushers",
        ushers_midweek: "Mid-week Ushers",
        childrens_teachers_sunday: "Sunday Children's Teachers",
        childrens_teachers_midweek: "Mid-week Children's Teachers",
        childrens_food_prep: "Children's Ministry Food Prep",
        youth_facilitator: "Youth Facilitators",
        discipleship_teacher: "Discipleship Teachers",
        prayer_leader: "Mid-week Prayer Leaders",
        cleaners: "Cleaners",
        dishwashers: "Dishwashers",
      };
      const roleName = labelMap[selectedCategoryFilter] || selectedCategoryFilter;
      sub = sub ? `${sub} • ${roleName}` : `Role: ${roleName}`;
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
    if (selectedCategoryFilter === "all") {
      setShowAddMenu((prev) => !prev);
      return;
    }
    if (selectedCategoryFilter === "preacher_sunday") openManualAdd("preacher", "sunday");
    else if (selectedCategoryFilter === "preacher_midweek") openManualAdd("preacher", "midweek");
    else if (selectedCategoryFilter === "reminder_sunday") openManualAdd("reminder", "sunday");
    else if (selectedCategoryFilter === "reminder_midweek") openManualAdd("reminder", "midweek");
    else if (selectedCategoryFilter === "ushers_sunday") openManualAdd("ushers", "sunday");
    else if (selectedCategoryFilter === "ushers_midweek") openManualAdd("ushers", "midweek");
    else if (selectedCategoryFilter === "childrens_teachers_sunday") openManualAdd("childrens_teachers", "sunday");
    else if (selectedCategoryFilter === "childrens_teachers_midweek") openManualAdd("childrens_teachers", "midweek");
    else if (selectedCategoryFilter === "prayer_leader") openManualAdd("prayer_leader", "midweek");
    else openManualAdd(selectedCategoryFilter as MinistryScheduleCategory, "sunday");
  };

  const activeFormMeta = MINISTRY_ROLES[formCategory];
  const isFormMidweek =
    activeFormMeta.midweekOnly || (activeFormMeta.supportsMidweek && formServiceType === "midweek");

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <input
        type="file"
        ref={fileInputRef}
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) processImageFile(e.target.files[0]);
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
          if (e.target.files?.[0]) processImageFile(e.target.files[0]);
          e.target.value = "";
        }}
      />

      {/* Main Modal Container */}
      <div className="relative w-full max-w-4xl max-h-[90vh] bg-white dark:bg-gray-900 rounded-3xl shadow-2xl border border-gray-200 dark:border-white/10 flex flex-col overflow-hidden">
        {/* Header (Stacks cleanly on mobile, inline on sm+) */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-gray-100 dark:border-white/10 bg-gray-50/50 dark:bg-white/5 gap-3">
          <div className="flex items-center justify-between gap-2.5 min-w-0 sm:flex-1">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-gradient-to-tr from-violet-600 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-violet-500/20 shrink-0">
                <Users size={18} className="sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-base sm:text-lg font-black text-gray-900 dark:text-white tracking-tight leading-tight whitespace-nowrap">
                    Ministry Schedule
                  </h3>
                  <span className="hidden sm:inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 shrink-0">
                    Sunday & Mid-week Rosters
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">
                  Sunday & Mid-week Ministry Rosters
                </p>
              </div>
            </div>

            {/* Mobile Close Button (Top-Right) */}
            <button
              onClick={onClose}
              className="sm:hidden w-8 h-8 rounded-xl flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/10 transition-all shrink-0"
            >
              <X size={18} />
            </button>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 w-full sm:w-auto">
            <button
              onClick={() => handleCopyRoster(filteredItems)}
              disabled={filteredItems.length === 0}
              title="Copy current ministry roster to clipboard"
              className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 ${
                filteredItems.length === 0
                  ? "opacity-50 cursor-not-allowed bg-gray-100 dark:bg-white/5 text-gray-400"
                  : isCopied
                  ? "bg-emerald-500 text-white shadow-md shadow-emerald-500/20"
                  : "bg-violet-50 hover:bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:hover:bg-violet-900/60 dark:text-violet-300 border border-violet-200 dark:border-violet-800/60 shadow-xs active:scale-95"
              }`}
            >
              {isCopied ? (
                <>
                  <Check size={14} className="shrink-0 text-white" />
                  <span className="whitespace-nowrap font-extrabold">Copied!</span>
                </>
              ) : (
                <>
                  <Copy size={14} className="shrink-0" />
                  <span className="whitespace-nowrap">Copy Roster</span>
                </>
              )}
            </button>

            {canAddRotation && (
              <div className="relative flex-1 sm:flex-initial flex justify-end">
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={triggerAddFromCurrentFilter}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 active:scale-95 text-white text-xs font-bold transition-all shadow-md shadow-violet-500/20 shrink-0"
                  >
                    <Plus size={15} className="shrink-0" />
                    <span className="whitespace-nowrap">Add Schedule</span>
                  </button>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    title="Import Church Board Schedule Photo"
                    className="p-2 rounded-xl bg-gray-100 dark:bg-white/10 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-white/20 transition-all shrink-0"
                  >
                    <Upload size={15} />
                  </button>
                </div>

                {/* Add Ministry Dropdown Menu */}
                {showAddMenu && selectedCategoryFilter === "all" && (
                  <div className="absolute right-0 mt-2 w-72 max-h-[70vh] overflow-y-auto bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-200 dark:border-white/10 py-2 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
                    <p className="px-4 py-1 text-[10px] font-black uppercase tracking-wider text-gray-400">
                      Sunday & Mid-week Ministries
                    </p>
                    <button
                      onClick={() => openManualAdd("preacher", "sunday")}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-amber-50 dark:hover:bg-white/5"
                    >
                      {renderRoleIcon("preacher", false)}
                      <span>Preacher (Sunday)</span>
                    </button>
                    <button
                      onClick={() => openManualAdd("preacher", "midweek")}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-blue-50 dark:hover:bg-white/5"
                    >
                      {renderRoleIcon("preacher", true)}
                      <span>Preacher (Mid-week)</span>
                    </button>
                    <button
                      onClick={() => openManualAdd("reminder", "sunday")}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-sky-50 dark:hover:bg-white/5"
                    >
                      {renderRoleIcon("reminder")}
                      <span>Reminder (Sunday / Mid-week)</span>
                    </button>
                    <button
                      onClick={() => openManualAdd("ushers", "sunday")}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-emerald-50 dark:hover:bg-white/5"
                    >
                      {renderRoleIcon("ushers")}
                      <span>Ushers (Sunday / Mid-week)</span>
                    </button>
                    <button
                      onClick={() => openManualAdd("childrens_teachers", "sunday")}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-orange-50 dark:hover:bg-white/5"
                    >
                      {renderRoleIcon("childrens_teachers")}
                      <span>Children's Ministry Teachers</span>
                    </button>
                    <button
                      onClick={() => openManualAdd("childrens_food_prep", "sunday")}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-lime-50 dark:hover:bg-white/5"
                    >
                      {renderRoleIcon("childrens_food_prep")}
                      <span>Children's Ministry Food Prep.</span>
                    </button>
                    <button
                      onClick={() => openManualAdd("youth_facilitator", "sunday")}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-pink-50 dark:hover:bg-white/5"
                    >
                      {renderRoleIcon("youth_facilitator")}
                      <span>Youth Fellowship Facilitator</span>
                    </button>
                    <button
                      onClick={() => openManualAdd("discipleship_teacher", "sunday")}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-indigo-50 dark:hover:bg-white/5"
                    >
                      {renderRoleIcon("discipleship_teacher")}
                      <span>Discipleship Teacher</span>
                    </button>
                    <button
                      onClick={() => openManualAdd("prayer_leader", "midweek")}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-purple-50 dark:hover:bg-white/5"
                    >
                      {renderRoleIcon("prayer_leader", true)}
                      <span>Prayer Leader (Mid-week)</span>
                    </button>
                    <button
                      onClick={() => openManualAdd("cleaners", "sunday")}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-teal-50 dark:hover:bg-white/5"
                    >
                      {renderRoleIcon("cleaners")}
                      <span>Cleaners</span>
                    </button>
                    <button
                      onClick={() => openManualAdd("dishwashers", "sunday")}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-cyan-50 dark:hover:bg-white/5"
                    >
                      {renderRoleIcon("dishwashers")}
                      <span>Dishwashers</span>
                    </button>
                    <button
                      onClick={() => openManualAdd("worship_leader", "sunday")}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-violet-50 dark:hover:bg-white/5"
                    >
                      {renderRoleIcon("worship_leader")}
                      <span>Worship Leader (Manual)</span>
                    </button>
                    <hr className="my-1.5 border-gray-100 dark:border-white/10" />
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-bold text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-white/5"
                    >
                      <Upload size={15} />
                      <span>Import Schedule Photo (OCR)</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              onClick={onClose}
              className="hidden sm:flex w-8 h-8 rounded-xl items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/10 transition-all"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Dual Filter Bar: Role Dropdown + Month Dropdown */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4 px-4 sm:px-6 py-2.5 border-b border-gray-100 dark:border-white/5 bg-gray-50/50 dark:bg-black/20 w-full">
          <div className="flex items-center gap-2 w-full min-w-0">
            <Filter size={13} className="text-gray-400 shrink-0" />
            <span className="text-xs font-bold text-gray-500 dark:text-gray-400 shrink-0">Role:</span>
            <div className="relative flex-1 w-full min-w-0">
              <select
                value={selectedCategoryFilter}
                onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                className="w-full appearance-none pl-3 pr-8 py-1.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs font-bold focus:ring-2 focus:ring-violet-500 shadow-xs cursor-pointer truncate"
              >
                <option value="all">All Roles</option>
                <option value="worship_leader">Worship Leaders (From Calendar)</option>
                <option value="preacher_sunday">Preachers (Sunday)</option>
                <option value="preacher_midweek">Preachers (Mid-week)</option>
                <option value="reminder_sunday">Reminders (Sunday)</option>
                <option value="reminder_midweek">Reminders (Mid-week)</option>
                <option value="ushers_sunday">Ushers (Sunday)</option>
                <option value="ushers_midweek">Ushers (Mid-week)</option>
                <option value="childrens_teachers_sunday">Children's Ministry Teachers (Sunday)</option>
                <option value="childrens_teachers_midweek">Children's Ministry Teachers (Mid-week)</option>
                <option value="childrens_food_prep">Children's Ministry Food Prep.</option>
                <option value="youth_facilitator">Youth Facilitators</option>
                <option value="discipleship_teacher">Discipleship Teachers</option>
                <option value="prayer_leader">Prayer Leaders (Mid-week)</option>
                <option value="cleaners">Cleaners</option>
                <option value="dishwashers">Dishwashers</option>
              </select>
              <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            </div>
          </div>

          <div className="flex items-center gap-2 w-full min-w-0">
            <Calendar size={13} className="text-gray-400 shrink-0" />
            <span className="text-xs font-bold text-gray-500 dark:text-gray-400 shrink-0">Month:</span>
            <div className="relative flex-1 w-full min-w-0">
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full appearance-none pl-3 pr-8 py-1.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs font-bold focus:ring-2 focus:ring-violet-500 shadow-xs cursor-pointer truncate"
              >
                <option value="all">All Months</option>
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            </div>
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {isOcrProcessing && (
            <div className="p-6 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/50 flex items-center gap-4 animate-pulse">
              <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white shrink-0">
                <Loader2 size={20} className="animate-spin" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                  <Sparkles size={16} className="text-indigo-600 dark:text-indigo-400" />
                  Scanning Ministry Schedule Image...
                </h4>
                <p className="text-xs text-indigo-700 dark:text-indigo-300 mt-0.5">
                  Extracting Sunday / Mid-week dates and all ministry assignments from your photo.
                </p>
              </div>
            </div>
          )}

          {!isLoading && filteredItems.length === 0 && !isOcrProcessing && (
            <div className="py-16 text-center">
              <div className="w-16 h-16 rounded-full bg-violet-50 dark:bg-white/5 text-violet-500 mx-auto flex items-center justify-center mb-4 border border-violet-100 dark:border-white/10">
                <Calendar size={28} />
              </div>
              <h4 className="text-base font-bold text-gray-900 dark:text-white">
                No Ministry Schedules Found
              </h4>
              <p className="text-xs text-gray-500 dark:text-gray-400 max-w-sm mx-auto mt-1 mb-5">
                Add ministry assignments manually, schedule Worship Leaders on the Calendar (auto-pulled here), or upload a photo of your church board schedule.
              </p>
              {canAddRotation && (
                <button
                  onClick={triggerAddFromCurrentFilter}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 active:scale-95 text-white text-xs font-bold transition-all shadow-md shadow-violet-500/20"
                >
                  <Plus size={15} />
                  <span>Add Schedule</span>
                </button>
              )}
            </div>
          )}

          {isLoading && (
            <div className="py-20 text-center">
              <Loader2 size={32} className="animate-spin text-violet-600 mx-auto mb-2" />
              <p className="text-xs font-medium text-gray-500">Loading ministry schedules...</p>
            </div>
          )}

          {/* Grouped Month Cards */}
          {Object.entries(groupedByMonth).map(([monthName, monthList]) => (
            <div
              key={monthName}
              className="bg-gray-50/50 dark:bg-white/5 rounded-2xl p-4 border border-gray-200 dark:border-white/10 space-y-3"
            >
              <div className="flex items-center justify-between border-b border-gray-200 dark:border-white/10 pb-2">
                <h4 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                  <Calendar size={15} className="text-violet-600 dark:text-violet-400" />
                  {monthName}
                  <span className="text-xs font-bold text-gray-400 normal-case">
                    ({monthList.length} {monthList.length === 1 ? "entry" : "entries"})
                  </span>
                </h4>
                <button
                  type="button"
                  onClick={() => handleCopyRoster(monthList, `📋 MINISTRY SCHEDULE — ${monthName.toUpperCase()}`)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-violet-700 dark:text-violet-300 bg-violet-50 hover:bg-violet-100 dark:bg-violet-950/50 dark:hover:bg-violet-900/60 border border-violet-200 dark:border-violet-800/40 transition-all active:scale-95"
                >
                  <Copy size={12} />
                  <span>Copy Month</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                {monthList.map((item) => {
                  const category = (item.category || "worship_leader") as MinistryScheduleCategory;
                  const meta = MINISTRY_ROLES[category] || MINISTRY_ROLES.worship_leader;
                  const isMidweek = item.preacherServiceType === "midweek" || category === "prayer_leader";
                  const dateObj = new Date(item.date + "T00:00:00");
                  const formattedDate = dateObj.toLocaleDateString("en-US", {
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  });
                  const dayNum = dateObj.getDate();
                  const serviceLabel = isMidweek
                    ? "Mid-week Service"
                    : category === "youth_facilitator"
                    ? "Youth Fellowship"
                    : "Sunday Service";
                  const catLabel = getRoleLabel(item);
                  const badgeBg =
                    category === "preacher" && isMidweek
                      ? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200"
                      : meta.badgeClass;

                  const teamList =
                    meta.isMultiPerson && item.assignedMembers && item.assignedMembers.length > 0
                      ? item.assignedMembers
                      : meta.isMultiPerson && item.worshipLeader
                      ? item.worshipLeader.split(",").map((s) => s.trim()).filter(Boolean)
                      : [];

                  return (
                    <div
                      key={item.id}
                      className="group flex flex-col sm:flex-row sm:items-center justify-between p-3.5 sm:p-4 rounded-2xl border gap-3 transition-all bg-white dark:bg-gray-800/90 border-gray-200 dark:border-white/10 shadow-sm hover:border-violet-300 dark:hover:border-violet-600/50"
                    >
                      {/* Date & Service */}
                      <div className="flex items-center justify-between gap-3 w-full sm:w-auto shrink-0">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs shrink-0 ${
                              isMidweek
                                ? "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300"
                                : "bg-violet-100 dark:bg-white/10 text-violet-700 dark:text-gray-200"
                            }`}
                          >
                            {dayNum}
                          </span>
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-gray-900 dark:text-white block whitespace-nowrap">
                              {formattedDate}
                            </span>
                            <span className="text-[10px] text-gray-400 font-medium block">
                              {serviceLabel}
                            </span>
                          </div>
                        </div>

                        {/* Mobile Actions */}
                        <div className="flex items-center gap-1 shrink-0 sm:hidden">
                          {canManageItem(item) && (
                            <>
                              <button
                                onClick={() => openManualEdit(item)}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-gray-100 dark:hover:bg-white/10"
                              >
                                <Pencil size={15} />
                              </button>
                              <button
                                onClick={() => handleDeleteItem(item)}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-gray-100 dark:hover:bg-white/10"
                              >
                                <Trash2 size={15} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Middle: Role & Assigned Person(s) */}
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3 flex-1 sm:mx-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-extrabold uppercase text-gray-400 dark:text-gray-500">
                            {catLabel}:
                          </span>

                          {teamList.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1">
                              {teamList.map((name, ti) => (
                                <span
                                  key={ti}
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl text-[11px] font-extrabold ${badgeBg}`}
                                >
                                  {ti === 0 && renderRoleIcon(category, isMidweek, 12)}
                                  {name}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <div
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-extrabold shadow-xs ${badgeBg}`}
                            >
                              {renderRoleIcon(category, isMidweek, 13)}
                              <span className="whitespace-nowrap">{item.worshipLeader}</span>
                              {item.isGuestSpeaker && (
                                <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[9px] font-black uppercase">
                                  Guest
                                </span>
                              )}
                            </div>
                          )}

                          {item.fromCalendar && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-[10px] font-bold">
                              <Calendar size={10} /> From Calendar
                            </span>
                          )}
                        </div>

                        {/* Worship Leader Backups */}
                        {category === "worship_leader" && (item.backupSingers || []).length > 0 && (
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className="text-[10px] font-extrabold uppercase text-gray-400">
                              Backups:
                            </span>
                            {item.backupSingers.map((bName, bi) => (
                              <span
                                key={bi}
                                className="px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold border border-indigo-100 dark:border-indigo-800/30"
                              >
                                {bName}
                              </span>
                            ))}
                          </div>
                        )}

                        {category === "preacher" && item.sermonTitle && (
                          <span className="px-2 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300 text-[11px] font-bold italic">
                            "{item.sermonTitle}"
                          </span>
                        )}

                        {category === "youth_facilitator" && item.topicSharing && (
                          <span className="px-2 py-0.5 rounded-lg bg-pink-50 dark:bg-pink-900/20 text-pink-800 dark:text-pink-300 text-[11px] font-bold italic">
                            "{item.topicSharing}"
                          </span>
                        )}
                      </div>

                      {/* Desktop Actions */}
                      <div className="hidden sm:flex items-center gap-1 shrink-0">
                        {canManageItem(item) && (
                          <>
                            <button
                              onClick={() => openManualEdit(item)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-gray-100 dark:hover:bg-white/10"
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              onClick={() => handleDeleteItem(item)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-gray-100 dark:hover:bg-white/10"
                            >
                              <Trash2 size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Manual Add / Edit Modal ──────────────────────────────────────────── */}
      {showEditModal && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-white/10 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 dark:border-white/10 bg-gray-50/50 dark:bg-white/5">
              <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
                {renderRoleIcon(formCategory, isFormMidweek, 16)}
                <span>
                  {editingItem ? "Edit" : "Add"} {activeFormMeta.label}
                </span>
              </h4>
              <button
                onClick={() => setShowEditModal(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveManualForm} className="p-4 sm:p-5 space-y-4">
              {/* Ministry Role Selector (when adding) */}
              {!editingItem && (
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                    Ministry Role
                  </label>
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
                      setFormLeader("");
                      setFormAssignedMembers([]);
                    }}
                    className="w-full px-3.5 py-2 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs font-bold"
                  >
                    {Object.values(MINISTRY_ROLES).map((r) => (
                      <option key={r.category} value={r.category}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Sunday vs Mid-week Toggle (for shared ministries) */}
              {activeFormMeta.supportsMidweek && !activeFormMeta.midweekOnly && (
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                    Service Type
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(["sunday", "midweek"] as PreacherServiceType[]).map((svc) => (
                      <button
                        key={svc}
                        type="button"
                        onClick={() => {
                          setFormServiceType(svc);
                          const d = computeNextServiceDate(svc);
                          setFormDate(d.toISOString().split("T")[0]);
                          setCalendarMonth(new Date(d.getFullYear(), d.getMonth(), 1, 12, 0, 0));
                        }}
                        className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all ${
                          formServiceType === svc
                            ? svc === "midweek"
                              ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                              : "bg-violet-600 text-white border-violet-600 shadow-sm"
                            : "bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-300 dark:border-gray-700"
                        }`}
                      >
                        {svc === "sunday" ? "🙌 Sunday Service" : "✝️ Mid-week (Wed)"}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Scheduled Date Field with Inline Calendar */}
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1 flex items-center justify-between">
                  <span>{isFormMidweek ? "Scheduled Date (Wednesdays)" : "Scheduled Date (Sundays)"}</span>
                  <span className="text-[10px] text-amber-600 dark:text-amber-400 font-extrabold">
                    {isFormMidweek ? "✝️ Mid-week" : "🙌 Sunday"}
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() => setShowCalendarPopover((prev) => !prev)}
                  className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs font-bold text-left"
                >
                  <div className="flex items-center gap-2">
                    <Calendar size={16} className="text-violet-600 dark:text-violet-400 shrink-0" />
                    <span>
                      {formDate
                        ? new Date(formDate + "T12:00:00").toLocaleDateString("en-US", {
                            weekday: "long",
                            month: "long",
                            day: "numeric",
                            year: "numeric",
                          })
                        : "Select Date..."}
                    </span>
                  </div>
                  <ChevronDown size={14} className={`text-gray-400 transition-transform ${showCalendarPopover ? "rotate-180" : ""}`} />
                </button>

                {showCalendarPopover && (
                  <div className="mt-2 w-full bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-white/10 p-3.5">
                    <div className="flex items-center justify-between mb-2 pb-2 border-b border-gray-100 dark:border-white/10">
                      <button
                        type="button"
                        onClick={() => {
                          const y = calendarMonth.getFullYear();
                          const m = calendarMonth.getMonth();
                          setCalendarMonth(new Date(m === 0 ? y - 1 : y, m === 0 ? 11 : m - 1, 1, 12, 0, 0));
                        }}
                        className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10"
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <span className="text-xs font-extrabold text-gray-900 dark:text-white uppercase">
                        {new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1, 12, 0, 0).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const y = calendarMonth.getFullYear();
                          const m = calendarMonth.getMonth();
                          setCalendarMonth(new Date(m === 11 ? y + 1 : y, m === 11 ? 0 : m + 1, 1, 12, 0, 0));
                        }}
                        className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10"
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>

                    <div className="grid grid-cols-7 text-center text-[10px] font-extrabold text-gray-400 mb-1.5">
                      <span className={!isFormMidweek ? "text-violet-600 dark:text-violet-400" : ""}>S</span>
                      <span>M</span>
                      <span>T</span>
                      <span className={isFormMidweek ? "text-blue-600 dark:text-blue-400" : ""}>W</span>
                      <span>T</span>
                      <span>F</span>
                      <span>S</span>
                    </div>

                    <div className="grid grid-cols-7 gap-1 place-items-center">
                      {(() => {
                        const year = calendarMonth.getFullYear();
                        const month = calendarMonth.getMonth();
                        const firstDow = new Date(year, month, 1, 12, 0, 0).getDay();
                        const daysCount = new Date(year, month + 1, 0, 12, 0, 0).getDate();
                        const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
                        const targetDay = isFormMidweek ? 3 : 0;
                        const cells: React.ReactNode[] = [];
                        for (let i = 0; i < firstDow; i++) cells.push(<div key={`pad-${i}`} className="w-8 h-8" />);
                        for (let d = 1; d <= daysCount; d++) {
                          const dow = new Date(year, month, d, 12, 0, 0).getDay();
                          const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
                          const isDisabled = dateStr < todayStr || dow !== targetDay;
                          const isSelected = formDate === dateStr;
                          cells.push(
                            <button
                              key={`day-${d}`}
                              type="button"
                              disabled={isDisabled}
                              onClick={() => {
                                setFormDate(dateStr);
                                setShowCalendarPopover(false);
                              }}
                              className={`w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-bold ${
                                isSelected
                                  ? "bg-violet-600 text-white ring-2 ring-violet-400"
                                  : isDisabled
                                  ? "text-gray-300 dark:text-gray-700 cursor-default"
                                  : "bg-violet-50 dark:bg-violet-900/20 text-violet-800 dark:text-violet-300 hover:bg-violet-600 hover:text-white cursor-pointer"
                              }`}
                            >
                              {d}
                            </button>
                          );
                        }
                        return cells;
                      })()}
                    </div>
                  </div>
                )}
              </div>

              {/* ── Role-Specific Assignment Field ── */}
              {activeFormMeta.isGroupRole ? (
                /* Fellowship Group Picker (Cleaners / Dishwashers) */
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                    Assigned Fellowship Group ({activeFormMeta.label})
                  </label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {FELLOWSHIP_GROUPS.map((grp) => (
                      <button
                        key={grp}
                        type="button"
                        onClick={() => setFormLeader(grp)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                          formLeader.toLowerCase() === grp.toLowerCase()
                            ? "bg-teal-600 text-white border-teal-600 shadow-sm"
                            : "bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-teal-400"
                        }`}
                      >
                        {grp}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    placeholder="Or type custom group / names..."
                    value={formLeader}
                    onChange={(e) => setFormLeader(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs font-medium"
                  />
                </div>
              ) : activeFormMeta.isMultiPerson ? (
                /* Multi-Person Team Picker (Ushers, Children's Teachers, Food Prep) */
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                    Assigned Team Members ({formAssignedMembers.length} selected)
                  </label>
                  {formAssignedMembers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2.5 p-2.5 rounded-xl bg-gray-50 dark:bg-white/5 border border-gray-200 dark:border-white/10">
                      {formAssignedMembers.map((name) => (
                        <span
                          key={name}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-100 dark:bg-violet-900/40 text-violet-800 dark:text-violet-200 text-xs font-bold"
                        >
                          {name}
                          <button
                            type="button"
                            onClick={() => handleRemoveTeamMember(name)}
                            className="hover:text-red-500 ml-0.5"
                          >
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) handleAddTeamMember(e.target.value);
                    }}
                    className="w-full px-3.5 py-2 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs font-medium mb-2"
                  >
                    <option value="">+ Pick a member to add...</option>
                    {selectableMembers
                      .filter((m) => !formAssignedMembers.some((a) => a.toLowerCase() === m.name.toLowerCase()))
                      .map((m) => (
                        <option key={m.id} value={m.name}>
                          {m.name}
                        </option>
                      ))}
                  </select>

                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      placeholder="Or type a custom name and click Add..."
                      value={formCustomMemberInput}
                      onChange={(e) => setFormCustomMemberInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddTeamMember(formCustomMemberInput);
                          setFormCustomMemberInput("");
                        }
                      }}
                      className="flex-1 px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        handleAddTeamMember(formCustomMemberInput);
                        setFormCustomMemberInput("");
                      }}
                      className="px-3 py-2 rounded-xl bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-200 text-xs font-bold"
                    >
                      Add
                    </button>
                  </div>
                </div>
              ) : (
                /* Single-Person Picker (Worship Leader, Preacher, Reminder, Youth Facilitator, Discipleship, Prayer Leader) */
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                    {activeFormMeta.label}
                  </label>
                  <select
                    required={!formIsGuestSpeaker}
                    value={formLeader}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "__guest__") {
                        setFormIsGuestSpeaker(true);
                        setFormLeader("__guest__");
                      } else {
                        setFormIsGuestSpeaker(false);
                        setFormGuestSpeakerName("");
                        setFormLeader(val);
                      }
                    }}
                    className="w-full px-3.5 py-2 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs font-medium"
                  >
                    <option value="">Select {activeFormMeta.label}...</option>
                    {formCategory !== "worship_leader" && (
                      <option value="__guest__">Guest / Custom Name</option>
                    )}
                    {formLeader &&
                      formLeader !== "__guest__" &&
                      !selectableMembers.some((m) => m.name.toLowerCase() === formLeader.toLowerCase()) && (
                        <option value={formLeader}>{formLeader}</option>
                      )}
                    {selectableMembers.map((m) => (
                      <option key={m.id} value={m.name}>
                        {m.name}
                      </option>
                    ))}
                  </select>

                  {formIsGuestSpeaker && (
                    <input
                      type="text"
                      required
                      placeholder="Enter person's name (e.g. Pastor, Mommy, Guest)"
                      value={formGuestSpeakerName}
                      onChange={(e) => setFormGuestSpeakerName(e.target.value)}
                      className="mt-2 w-full px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/30 text-gray-900 dark:text-white text-xs font-medium"
                    />
                  )}
                </div>
              )}

              {/* Worship Leader Backup Singers */}
              {formCategory === "worship_leader" && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                      Backup Singer 1
                    </label>
                    <select
                      value={formBackup1}
                      onChange={(e) => setFormBackup1(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs"
                    >
                      <option value="">Select Backup 1...</option>
                      {selectableMembers.map((m) => (
                        <option key={m.id} value={m.name}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                      Backup Singer 2
                    </label>
                    <select
                      value={formBackup2}
                      onChange={(e) => setFormBackup2(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs"
                    >
                      <option value="">Select Backup 2...</option>
                      {selectableMembers.map((m) => (
                        <option key={m.id} value={m.name}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Preacher Sermon Title */}
              {formCategory === "preacher" && (
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                    Sermon Title / Topic (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Living in Faith & Grace"
                    value={formSermonTitle}
                    onChange={(e) => setFormSermonTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs"
                  />
                </div>
              )}

              {/* Youth Facilitator Topic */}
              {formCategory === "youth_facilitator" && (
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                    Sharing Topic / Theme (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Identity in Christ"
                    value={formTopicSharing}
                    onChange={(e) => setFormTopicSharing(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Thanksgiving Sunday, special reminders"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingForm}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-bold hover:bg-violet-700 disabled:opacity-50"
                >
                  {isSavingForm && <Loader2 size={14} className="animate-spin" />}
                  <span>Save Schedule</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── AI OCR Preview & Confirmation Modal ─────────────────────────────── */}
      {ocrPreviewItems && (
        <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs">
          <div className="w-full sm:max-w-lg max-h-[90vh] sm:max-h-[85vh] bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-200 dark:border-white/10 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-gray-100 dark:border-white/10 bg-gradient-to-r from-indigo-50 to-violet-50 dark:from-indigo-950/40 dark:to-violet-950/30 shrink-0">
              <div className="flex items-center gap-2 text-indigo-900 dark:text-indigo-200">
                <Sparkles size={18} className="text-indigo-600 dark:text-indigo-400" />
                <div>
                  <h4 className="text-sm font-bold">Review Extracted Ministry Schedule</h4>
                  <p className="text-[10px] text-indigo-600/70 dark:text-indigo-400/60 font-medium">
                    {ocrPreviewItems.length} entr{ocrPreviewItems.length === 1 ? "y" : "ies"} detected
                  </p>
                </div>
              </div>
              <button
                onClick={() => setOcrPreviewItems(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
              {ocrPreviewItems.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 p-3 rounded-xl border border-gray-200 dark:border-white/10 bg-gray-50/50 dark:bg-white/[0.03]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs font-bold text-gray-900 dark:text-white">
                      <span>{item.date || "No date"}</span>
                      <span className="px-2 py-0.5 rounded-md bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 text-[10px]">
                        {getRoleLabel(item)}
                      </span>
                    </div>
                    <p className="text-xs text-gray-600 dark:text-gray-300 mt-1 truncate">
                      {item.worshipLeader || "(Empty)"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setOcrPreviewItems((prev) => (prev ? prev.filter((_, i) => i !== idx) : null))
                    }
                    className="p-1.5 rounded-lg text-gray-400 hover:text-red-500"
                    title="Remove entry"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-t border-gray-100 dark:border-white/10 bg-gray-50/50 dark:bg-white/5 shrink-0">
              <button
                onClick={() => setOcrPreviewItems(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 dark:text-gray-300"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveOcrPreview}
                disabled={isSavingOcr}
                className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white text-xs font-bold disabled:opacity-50"
              >
                {isSavingOcr ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                <span>Import & Save All</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
