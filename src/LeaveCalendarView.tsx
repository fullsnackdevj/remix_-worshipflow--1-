import React, { useState, useEffect, useMemo } from "react";
import { ChevronLeft, ChevronRight, ChevronDown, Plus, Trash2, X, Loader2, List, Calendar as CalendarIcon, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Member } from "./types";

export interface LeaveRequest {
  id: string;
  memberId: string;
  memberName: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  reason: string;
  status: "pending" | "approved" | "rejected";
  createdAt: number;
}

export interface LeaveCalendarViewProps {
  allMembers: Member[];
  isAdmin: boolean;
  isLeader: boolean;
  user: any; // Firebase user
  myMemberProfile: Member | null;
  showToast: (type: string, msg: string) => void;
  showConfirm: (config: any) => void;
  closeConfirm: () => void;
}

// One solid colour per person, strong enough to stand out on the dark background
const PEOPLE = [
  { bg: "bg-violet-600", edge: "border-l-violet-500!" },
  { bg: "bg-orange-700", edge: "border-l-orange-500!" },
  { bg: "bg-emerald-700", edge: "border-l-emerald-500!" },
  { bg: "bg-pink-600", edge: "border-l-pink-500!" },
  { bg: "bg-sky-700", edge: "border-l-sky-500!" },
  { bg: "bg-yellow-700", edge: "border-l-yellow-500!" },
  { bg: "bg-red-700", edge: "border-l-red-500!" },
  { bg: "bg-slate-600", edge: "border-l-slate-500!" },
];

const TOOL = "min-h-[40px] flex items-center justify-center rounded-xl text-sm font-bold bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700";

export default function LeaveCalendarView({
  allMembers,
  isAdmin,
  isLeader,
  user,
  myMemberProfile,
  showToast,
  showConfirm,
  closeConfirm,
}: LeaveCalendarViewProps) {
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  // Filter & View state
  const [selectedMemberFilter, setSelectedMemberFilter] = useState<string>("all");
  const [isFilterDropdownOpen, setIsFilterDropdownOpen] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [viewMode, setViewMode] = useState<"calendar" | "list">(() => {
    // Opens on the calendar. An admin coming from a leave notification gets the list, to approve.
    try { return isAdmin && sessionStorage.getItem("wf_open_leave_list") ? "list" : "calendar"; } catch { return "calendar"; }
  });
  useEffect(() => { try { sessionStorage.removeItem("wf_open_leave_list"); } catch {} }, []);
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "rejected">(isAdmin ? "pending" : "all");

  // Form state
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formStartDate, setFormStartDate] = useState("");
  const [formEndDate, setFormEndDate] = useState("");
  const [formReason, setFormReason] = useState("");
  const [formMemberId, setFormMemberId] = useState(""); // For admins to submit on behalf of others

  // Month shown in the form's calendar, and whether the next tap picks the last day
  const [formMonth, setFormMonth] = useState(() => new Date());
  const [pickingEnd, setPickingEnd] = useState(false);

  const [selectedLeave, setSelectedLeave] = useState<LeaveRequest | null>(null);
  // Side list tab; until tapped it follows what the month has
  const [awayTab, setAwayTab] = useState<"active" | "past" | null>(null);

  // Only admin can approve/reject/delete
  const canApprove = isAdmin;

  // ── Fetch Leaves ─────────────────────────────────────────────────────────────
  const fetchLeaves = async () => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/leaves");
      if (!res.ok) throw new Error("Network response was not ok");
      const data = await res.json();
      setLeaves(data);
    } catch (err) {
      console.error("Failed to fetch leaves:", err);
      showToast("error", "Failed to load leave requests");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchLeaves();
  }, []);

  // Colours follow who took leave first, so a person usually keeps theirs, and nobody
  // shares one with someone else in the month shown (up to the palette size)
  const colorByPerson = (() => {
    const key = `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, "0")}`;
    const approved = leaves.filter(l => l.status === "approved").sort((a, b) => a.startDate.localeCompare(b.startDate) || a.memberId.localeCompare(b.memberId));
    const order = [...new Set<string>(approved.map(l => l.memberId))];
    const shown = new Set<string>(approved.filter(l => l.startDate <= `${key}-31` && l.endDate >= `${key}-01`).map(l => l.memberId));
    const used = new Set<number>(), map: Record<string, number> = {};
    order.forEach((id, n) => {
      if (!shown.has(id)) return;
      let i = n % PEOPLE.length;
      for (let tries = 0; used.has(i) && tries < PEOPLE.length; tries++) i = (i + 1) % PEOPLE.length;
      used.add(i);
      map[id] = i;
    });
    order.forEach((id, n) => { map[id] ??= n % PEOPLE.length; });
    return map;
  })();
  const colorOf = (memberId: string) => PEOPLE[colorByPerson[memberId] ?? 0];

  // Profile photo, or the first letter when there is none
  const face = (l: LeaveRequest, size = "w-10 h-10") => {
    const photo = allMembers.find(m => m.id === l.memberId)?.photo;
    return photo
      ? <img src={photo} alt="" className={`${size} shrink-0 rounded-full object-cover`} />
      : <span className={`${size} shrink-0 rounded-full text-white font-extrabold flex items-center justify-center ${colorOf(l.memberId).bg}`}>{(l.memberName || "?")[0].toUpperCase()}</span>;
  };

  // ── Handlers ────────────────────────────────────────────────────────────────
  const handleOpenForm = (date?: string) => {
    setFormStartDate(date || "");
    setFormEndDate(date || "");
    setFormReason("");
    setFormMemberId(myMemberProfile?.id || "");
    const shown = date ? new Date(date + "T00:00:00") : new Date();
    setFormMonth(new Date(shown.getFullYear(), shown.getMonth(), 1));
    setPickingEnd(!!date);
    setShowRequestForm(true);
  };

  const handleSubmitLeave = async () => {
    if (!formStartDate || !formEndDate) {
      showToast("error", "Start and End dates are required.");
      return;
    }
    if (formEndDate < formStartDate) {
      showToast("error", "End date cannot be before start date.");
      return;
    }
    
    const memberIdToUse = formMemberId || myMemberProfile?.id;
    if (!memberIdToUse) {
      showToast("error", "No member selected.");
      return;
    }

    const memberName = allMembers.find(m => m.id === memberIdToUse)?.name || "Unknown Member";

    // Re-fetch fresh leaves from server before overlap check to avoid stale data
    let freshLeaves = leaves;
    try {
      const freshRes = await fetch("/api/leaves");
      if (freshRes.ok) {
        freshLeaves = await freshRes.json();
        setLeaves(freshLeaves);
      }
    } catch { /* use local state if fetch fails */ }

    // Prevent overlapping leave requests (ignore rejected leaves)
    const hasOverlap = freshLeaves.some((l: LeaveRequest) => {
      if (l.memberId !== memberIdToUse) return false;
      if (l.status === "rejected") return false;
      return l.startDate <= formEndDate && l.endDate >= formStartDate;
    });

    if (hasOverlap) {
      showToast("error", "These dates overlap with an existing leave request.");
      return;
    }

    setIsSubmitting(true);
    try {
      const newLeave = {
        memberId: memberIdToUse,
        memberName,
        startDate: formStartDate,
        endDate: formEndDate,
        reason: formReason.trim(),
        status: canApprove ? "approved" : "pending",
        createdAt: Date.now(),
      };

      const res = await fetch("/api/leaves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...newLeave,
          _notifyAdmin: true,
          _actorName: user?.displayName || "System",
          _actorPhoto: user?.photoURL || "",
          _actorUserId: user?.uid || ""
        }),
      });
      if (!res.ok) throw new Error("Failed to create leave");
      const addedDoc = await res.json();

      showToast("success", "Leave request submitted successfully.");
      setShowRequestForm(false);
      setLeaves(prev => [{ id: addedDoc.id, ...newLeave } as LeaveRequest, ...prev]);
    } catch (err) {
      console.error(err);
      showToast("error", "Failed to submit leave request.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateStatus = async (id: string, newStatus: "approved" | "rejected") => {
    try {
      const res = await fetch(`/api/leaves/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          status: newStatus,
          _notifyUser: true,
          _actorName: user?.displayName || "Admin",
          _actorPhoto: user?.photoURL || "",
          _actorUserId: user?.uid || ""
        }),
      });
      if (!res.ok) throw new Error("Failed to update status");

      setLeaves(prev => prev.map(l => l.id === id ? { ...l, status: newStatus } : l));
      showToast("success", `Leave ${newStatus}.`);
    } catch (err) {
      showToast("error", "Failed to update status.");
    }
  };

  const handleDeleteLeave = (id: string) => {
    showConfirm({
      title: "Delete Leave Request",
      message: "Are you sure you want to delete this leave request?",
      confirmText: "Delete",
      confirmClass: "bg-red-600 hover:bg-red-700",
      onConfirm: async () => {
        closeConfirm();
        try {
          const res = await fetch(`/api/leaves/${id}`, { method: "DELETE" });
          if (!res.ok) throw new Error("Failed to delete leave");
          setLeaves(prev => prev.filter(l => l.id !== id));
          showToast("success", "Leave deleted successfully.");
          setSelectedLeave(null);
        } catch (err) {
          showToast("error", "Failed to delete request.");
        }
      }
    });
  };

  // ── Calendar Rendering ──────────────────────────────────────────────────────
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStr = new Date().toLocaleDateString('en-CA');

  // Group leaves by date for rendering in cells
  const leavesByDate = useMemo(() => {
    const map: Record<string, LeaveRequest[]> = {};
    const filteredLeaves = (selectedMemberFilter === "all" 
      ? leaves 
      : leaves.filter(l => l.memberId === selectedMemberFilter))
      .filter(l => l.status === "approved");

    filteredLeaves.forEach(leave => {
      // Create a date range to span across multiple days
      const start = new Date(leave.startDate + "T00:00:00");
      const end = new Date(leave.endDate + "T00:00:00");
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const dateStr = d.toLocaleDateString('en-CA');
        if (!map[dateStr]) map[dateStr] = [];
        map[dateStr].push(leave);
      }
    });
    return map;
  }, [leaves, selectedMemberFilter]);

  const listViewLeaves = useMemo(() => {
    let list = leaves;
    if (selectedMemberFilter !== "all") {
      list = list.filter(l => l.memberId === selectedMemberFilter);
    }
    if (statusFilter !== "all") {
      list = list.filter(l => l.status === statusFilter);
    }
    return list;
  }, [leaves, selectedMemberFilter, statusFilter]);

  // Approved leaves that touch the month on screen
  const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;
  const awayThisMonth = leaves
    .filter(l => l.status === "approved"
      && (selectedMemberFilter === "all" || l.memberId === selectedMemberFilter)
      && l.startDate <= `${monthKey}-31` && l.endDate >= `${monthKey}-01`)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  const formatRange = (start: string, end: string) => {
    const fmt = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en", { month: "short", day: "numeric" });
    if (start === end) return fmt(start);
    return `${fmt(start)} to ${start.slice(0, 7) === end.slice(0, 7) ? Number(end.slice(8)) : fmt(end)}`;
  };

  const getDurationDays = (start: string, end: string) => {
    const s = new Date(start + "T00:00:00");
    const e = new Date(end + "T00:00:00");
    return Math.max(1, Math.ceil((e.getTime() - s.getTime()) / (1000 * 3600 * 24)) + 1);
  };

  return (
    <div className="max-w-7xl mx-auto h-full flex flex-col pb-24">
      {/* ── Toolbar ─────────────────────────────────────────────────────────── */}
      {(() => {
        const activeFilters = (selectedMemberFilter !== "all" ? 1 : 0) + (viewMode === "list" && statusFilter !== "all" ? 1 : 0);
        return (
          <div className="w-full mb-3">
            <div className="flex items-stretch gap-2">
              <div className="flex-1 sm:max-w-xs grid grid-cols-2 gap-1 p-1 rounded-2xl bg-gray-100 dark:bg-gray-700/60">
                {([["calendar", "Calendar", CalendarIcon], ["list", "List", List]] as const).map(([mode, label, Icon]) => (
                  <button key={mode} onClick={() => setViewMode(mode)} aria-pressed={viewMode === mode}
                    className={`min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl text-sm font-bold transition-colors ${viewMode === mode ? "bg-indigo-600 text-white" : "text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"}`}>
                    <Icon size={14} /> {label}
                  </button>
                ))}
              </div>
              <button onClick={() => { setShowFilters(v => !v); setIsFilterDropdownOpen(false); }} aria-expanded={showFilters}
                className={`${TOOL} shrink-0 gap-1.5 px-4 rounded-2xl sm:ml-auto`}>
                <SlidersHorizontal size={15} /> Filter
                {activeFilters > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-indigo-600 text-white text-[11px] flex items-center justify-center">{activeFilters}</span>}
              </button>
            </div>

            {showFilters && (
              <div className="mt-2 p-3 rounded-2xl bg-white dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700">
                <p className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-1.5">Member</p>
                {/* Custom Dropdown to force opening downwards */}
                <div className="relative sm:max-w-xs">
                  <button onClick={() => setIsFilterDropdownOpen(!isFilterDropdownOpen)} className={`${TOOL} w-full px-3.5 justify-between gap-2`}>
                    <span className="block truncate flex-1 text-left">
                      {selectedMemberFilter === "all"
                        ? "All Members"
                        : allMembers.find(m => m.id === selectedMemberFilter)?.name || "Unknown"}
                    </span>
                    <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
                  </button>

                  {isFilterDropdownOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setIsFilterDropdownOpen(false)} />
                      <div className="absolute top-full mt-2 left-0 right-0 z-50 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-xl max-h-60 overflow-y-auto p-1 custom-scrollbar">
                        {[{ id: "all", name: "All Members" }, ...allMembers].map(m => (
                          <button
                            key={m.id}
                            onClick={() => { setSelectedMemberFilter(m.id); setIsFilterDropdownOpen(false); }}
                            className={`w-full text-left px-3 py-2 rounded-xl text-sm ${selectedMemberFilter === m.id ? "bg-indigo-600 text-white font-bold" : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700"}`}
                          >
                            {m.name}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {viewMode === "list" && (
                  <>
                    <p className="text-xs font-bold text-gray-500 dark:text-gray-400 mt-3 mb-1.5">Status</p>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
                      {([["all", "All"], ["pending", "Pending"], ["approved", "Approved"], ["rejected", "Rejected"]] as const).map(([value, label]) => (
                        <button key={value} onClick={() => setStatusFilter(value)} aria-pressed={statusFilter === value}
                          className={`min-h-[36px] px-3.5 rounded-full text-[13px] font-bold ${statusFilter === value ? "bg-indigo-600 text-white" : "bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200"}`}>
                          {label}
                        </button>
                      ))}
                    </div>
                    <button onClick={() => fetchLeaves()} className={`${TOOL} gap-1.5 px-3.5 mt-3`}>
                      <RefreshCw size={15} className={isLoading ? "animate-spin" : ""} /> Refresh
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Month arrows only matter on the calendar */}
            {viewMode === "calendar" && (
              <div className="mt-3 flex items-center justify-between sm:max-w-xs p-0.5 rounded-2xl bg-white dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700">
                <button onClick={() => setCalendarMonth(new Date(year, month - 1, 1))} aria-label="Previous month" className="w-10 h-10 flex items-center justify-center rounded-xl text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"><ChevronLeft size={18} /></button>
                <button onClick={() => setCalendarMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))} title="Back to this month" className="min-h-[40px] px-3 rounded-xl text-[15px] font-extrabold text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-gray-700">
                  {calendarMonth.toLocaleDateString("en", { month: "long", year: "numeric" })}
                </button>
                <button onClick={() => setCalendarMonth(new Date(year, month + 1, 1))} aria-label="Next month" className="w-10 h-10 flex items-center justify-center rounded-xl text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"><ChevronRight size={18} /></button>
              </div>
            )}
          </div>
        );
      })()}

      {/* Request Leave floats within thumb reach */}
      <button
        onClick={() => handleOpenForm()}
        className="fixed right-4 sm:right-6 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-30 flex items-center gap-1.5 min-h-[50px] px-5 rounded-full text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg shadow-black/30"
      >
        <Plus size={16} /> Request Leave
      </button>

      {/* ── Calendar Grid ───────────────────────────────────────────────────── */}
      {viewMode === "calendar" && (
      // The list sits beside the calendar when there is room, otherwise below it
      <div className="grid gap-4 items-start grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          {/* Day-of-week header */}
          <div className="grid grid-cols-7">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(d => (
              <div key={d} className="py-2 text-center text-xs font-bold text-gray-500 dark:text-gray-400">
                <span className="sm:hidden">{d[0]}</span><span className="hidden sm:inline">{d}</span>
              </div>
            ))}
          </div>

          {/* A row per week, with one bar across each leave */}
          <div className="rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-700 [--lane:20px] sm:[--lane:27px]">
            {Array.from({ length: Math.ceil((firstDow + daysInMonth) / 7) }).map((_, w) => {
              const dayAt = (col: number) => w * 7 + col - firstDow + 1;
              const isoOf = (day: number) => `${monthKey}-${String(day).padStart(2, "0")}`;
              const first = isoOf(Math.max(1, dayAt(0)));
              const last = isoOf(Math.min(daysInMonth, dayAt(6)));
              const inWeek = [...new Map<string, LeaveRequest>(
                Object.keys(leavesByDate).filter(d => d >= first && d <= last).flatMap(d => leavesByDate[d].map(l => [l.id, l] as [string, LeaveRequest]))
              ).values()].sort((a, b) => a.startDate.localeCompare(b.startDate) || b.endDate.localeCompare(a.endDate));
              // Each bar takes the first line that is free on its days
              const laneEnds: string[] = [];
              const bars = inWeek.map(leave => {
                const from = leave.startDate > first ? leave.startDate : first;
                const to = leave.endDate < last ? leave.endDate : last;
                let lane = laneEnds.findIndex(end => end < from);
                if (lane < 0) lane = laneEnds.length;
                laneEnds[lane] = to;
                const col = (iso: string) => firstDow + Number(iso.slice(8)) - 1 - w * 7;
                return { leave, lane, a: col(from), b: col(to), starts: from === leave.startDate, ends: to === leave.endDate };
              });
              const lanes = Math.max(1, laneEnds.length);

              return (
                <div key={w} className="grid grid-cols-7 min-h-[76px] sm:min-h-[108px]" style={{ gridTemplateRows: `38px repeat(${lanes}, var(--lane)) minmax(6px, 1fr)` }}>
                  {Array.from({ length: 7 }).map((_, col) => {
                    const day = dayAt(col);
                    const place = { gridColumn: col + 1, gridRow: `1 / span ${lanes + 2}` };
                    const lines = "border-b border-r border-gray-200 dark:border-gray-700";
                    if (day < 1 || day > daysInMonth) return <div key={col} style={place} className={`${lines} bg-gray-50 dark:bg-gray-950`} />;
                    const dateStr = isoOf(day);
                    const isToday = dateStr === todayStr;
                    const isCellPast = dateStr < todayStr;
                    const dayLeaves = leavesByDate[dateStr] || [];
                    const openDay = () => {
                      if (isCellPast) return;
                      if (dayLeaves.length > 0) setSelectedLeave(dayLeaves[0]);
                      else handleOpenForm(dateStr);
                    };
                    return (
                      <div
                        key={col}
                        data-day={dateStr}
                        role="button"
                        tabIndex={isCellPast ? -1 : 0}
                        aria-label={dayLeaves.length ? `${day}: ${dayLeaves.map(l => l.memberName).join(", ")} on leave` : String(day)}
                        onClick={openDay}
                        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDay(); } }}
                        style={place}
                        className={`min-w-0 p-1 sm:p-1.5 flex justify-center sm:justify-start items-start transition-colors ${lines} ${
                          col === 0 || col === 3 ? "bg-indigo-50/60 dark:bg-gray-800/70" : "bg-white dark:bg-gray-900"
                        } ${isCellPast ? "cursor-default" : "cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800"}`}
                      >
                        <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-[13px] font-bold ${
                          isToday ? "bg-indigo-600 text-white" : isCellPast ? "text-gray-400 dark:text-gray-500" : "text-gray-800 dark:text-gray-200"
                        }`}>{day}</span>
                      </div>
                    );
                  })}
                  {bars.map(({ leave, lane, a, b, starts, ends }) => (
                    <button
                      key={leave.id}
                      data-bar
                      onClick={() => setSelectedLeave(leave)}
                      aria-label={`${leave.memberName} on leave`}
                      title={`${leave.memberName} - ${leave.reason || "No reason"}`}
                      style={{ gridColumn: `${a + 1} / ${b + 2}`, gridRow: lane + 2 }}
                      className={`z-10 self-center min-w-0 flex items-center justify-center sm:justify-start gap-1.5 h-[18px] sm:h-6 overflow-hidden text-xs font-extrabold text-white ${colorOf(leave.memberId).bg} ${starts ? "rounded-l-full ml-0.5 sm:ml-1" : ""} ${ends ? "rounded-r-full mr-0.5 sm:mr-1" : ""}`}
                    >
                      {face(leave, "w-4 h-4 sm:w-[22px] sm:h-[22px] sm:ml-px border border-white text-[9px]")}
                      <span className="hidden sm:block truncate">{(leave.memberName || "?").split(" ")[0]}</span>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>

        {/* Who is away */}
        <div className="min-w-0" data-away>
          {(() => {
            const active = awayThisMonth.filter(l => l.endDate >= todayStr);
            const past = awayThisMonth.filter(l => l.endDate < todayStr);
            const tab = awayTab ?? (active.length === 0 && past.length > 0 ? "past" : "active");
            const shown = tab === "active" ? active : past;
            return (
              <>
                <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-2">Leaves this month</h3>
                <div className="grid grid-cols-2 gap-1 p-1 mb-2.5 rounded-xl bg-gray-100 dark:bg-gray-800">
                  {([["active", "Active", active.length], ["past", "Past", past.length]] as const).map(([key, label, count]) => (
                    <button key={key} onClick={() => setAwayTab(key)} aria-pressed={tab === key}
                      className={`min-h-[36px] rounded-lg text-[13px] font-bold ${tab === key ? "bg-indigo-600 text-white" : "text-gray-500 dark:text-gray-400"}`}>
                      {label} ({count})
                    </button>
                  ))}
                </div>
                {shown.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-gray-300 dark:border-gray-700 px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                    {isLoading ? "Loading…" : tab === "active" ? "No current or upcoming leaves this month." : "No past leaves this month."}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {shown.map(leave => {
                      const days = getDurationDays(leave.startDate, leave.endDate);
                      return (
                        <button key={leave.id} onClick={() => setSelectedLeave(leave)}
                          className={`w-full flex items-center gap-3 p-3 text-left rounded-2xl bg-white dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/60 border-l-4 hover:bg-gray-50 dark:hover:bg-gray-700/60 transition-colors ${colorOf(leave.memberId).edge}`}>
                          {face(leave)}
                          <span className="flex-1 min-w-0">
                            <span className="block truncate text-sm font-bold text-gray-900 dark:text-white">{leave.memberName}</span>
                            <span className="block text-xs text-gray-500 dark:text-gray-400">{formatRange(leave.startDate, leave.endDate)}, {days} {days === 1 ? "day" : "days"}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      </div>
      )}

      {/* ── List View ──────────────────────────────────────────────────────── */}
      {viewMode === "list" && (() => {
        const waiting = listViewLeaves.filter(l => l.status === "pending");
        const decided = listViewLeaves.filter(l => l.status !== "pending");
        const when = (l: LeaveRequest) => {
          const days = getDurationDays(l.startDate, l.endDate);
          const thisYear = String(new Date().getFullYear());
          const year = l.startDate.startsWith(thisYear) && l.endDate.startsWith(thisYear) ? "" : ` ${l.endDate.slice(0, 4)}`;
          return `${formatRange(l.startDate, l.endDate)}${year}, ${days} ${days === 1 ? "day" : "days"}`;
        };
        const pill = (l: LeaveRequest) => (
          <span className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-bold ${
            l.status === "approved" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"
            : l.status === "rejected" ? "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200"
            : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
          }`}>{l.status[0].toUpperCase() + l.status.slice(1)}</span>
        );
        const openOnKey = (l: LeaveRequest) => (e: React.KeyboardEvent) => {
          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setSelectedLeave(l); }
        };

        return (
          <div className="w-full max-w-3xl">
            {listViewLeaves.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-gray-300 dark:border-gray-700 px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                {isLoading ? "Loading…" : "No leave requests found."}
              </p>
            ) : (
              <>
                {waiting.length > 0 && (
                  <section className="mb-5" data-waiting>
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-2">Waiting for approval ({waiting.length})</h3>
                    <div className="space-y-2.5">
                      {waiting.map(leave => (
                        <div key={leave.id} role="button" tabIndex={0} onClick={() => setSelectedLeave(leave)} onKeyDown={openOnKey(leave)}
                          className="p-3.5 rounded-2xl cursor-pointer bg-white dark:bg-gray-800/90 border border-amber-400 dark:border-amber-500/80 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                          <div className="flex items-center gap-3">
                            {face(leave)}
                            <span className="flex-1 min-w-0">
                              <span className="block break-words text-[15px] font-bold text-gray-900 dark:text-white">{leave.memberName}</span>
                              <span className="block text-[13px] text-gray-500 dark:text-gray-400">{when(leave)}</span>
                            </span>
                            {pill(leave)}
                          </div>
                          {leave.reason && (
                            <p className="mt-2.5 px-3 py-2 rounded-xl text-[13px] break-words line-clamp-3 bg-gray-100 dark:bg-gray-700/50 text-gray-700 dark:text-gray-200">{leave.reason}</p>
                          )}
                          {canApprove && (
                            <div className="flex gap-2 mt-2.5">
                              <button onClick={e => { e.stopPropagation(); handleUpdateStatus(leave.id, "rejected"); }}
                                className="flex-1 min-h-[42px] rounded-xl text-sm font-bold bg-gray-100 dark:bg-gray-700/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30">Reject</button>
                              <button onClick={e => { e.stopPropagation(); handleUpdateStatus(leave.id, "approved"); }}
                                className="flex-1 min-h-[42px] rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white">Approve</button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {decided.length > 0 && (
                  <section data-decided>
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-2">Already decided</h3>
                    <div className="rounded-2xl overflow-hidden bg-white dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/60 divide-y divide-gray-200 dark:divide-gray-700/60">
                      {decided.map(leave => (
                        <button key={leave.id} onClick={() => setSelectedLeave(leave)}
                          className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                          {face(leave)}
                          <span className="flex-1 min-w-0">
                            <span className="block truncate text-sm font-bold text-gray-900 dark:text-white">{leave.memberName}</span>
                            <span className="block text-xs text-gray-500 dark:text-gray-400">{when(leave)}</span>
                            {leave.reason && <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{leave.reason}</span>}
                          </span>
                          {pill(leave)}
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        );
      })()}

      {/* ── Request Form ────────────────────────────────────────────────────── */}
      {showRequestForm && (() => {
        const year = formMonth.getFullYear();
        const month = formMonth.getMonth();
        const pad = (n: number) => String(n).padStart(2, "0");
        const isoOf = (day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;
        const short = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
        const dayCount = formStartDate && formEndDate
          ? Math.round((Date.parse(formEndDate) - Date.parse(formStartDate)) / 86400000) + 1 : 0;
        const pickDay = (iso: string) => {
          if (pickingEnd && iso >= formStartDate) { setFormEndDate(iso); setPickingEnd(false); }
          else { setFormStartDate(iso); setFormEndDate(iso); setPickingEnd(true); }
        };
        const step = (by: number) => setFormMonth(new Date(year, month + by, 1));
        const label = "block text-[13px] font-bold text-gray-900 dark:text-white";
        const field = "mt-1.5 w-full min-h-[44px] rounded-xl px-3 text-sm font-normal bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white placeholder-gray-400 outline-none focus:ring-2 focus:ring-indigo-500";
        const navBtn = "w-9 h-9 flex items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200 disabled:opacity-30";
        return (
          <div className="fixed inset-0 z-[700] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4" onClick={() => !isSubmitting && setShowRequestForm(false)}>
            <div role="dialog" aria-label="Request leave" onClick={e => e.stopPropagation()}
              className="w-full sm:max-w-md max-h-[94dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl">
              <h3 className="shrink-0 px-5 pt-5 pb-3 text-xl font-extrabold text-gray-900 dark:text-white">Request leave</h3>

              <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-3 space-y-3">
                {isAdmin && (
                  <label className={label}>Member
                    <select value={formMemberId} onChange={(e) => setFormMemberId(e.target.value)} className={field}>
                      <option value="" disabled>Select member...</option>
                      {allMembers.map(m => (
                        <option key={m.id} value={m.id}>{m.name}</option>
                      ))}
                    </select>
                  </label>
                )}

                <div className="rounded-2xl p-2.5 border border-gray-200 dark:border-gray-700">
                  <div className="flex items-center justify-between mb-1.5">
                    <button type="button" onClick={() => step(-1)} disabled={isoOf(1).slice(0, 7) <= todayStr.slice(0, 7)} aria-label="Previous month" className={navBtn}><ChevronLeft size={16} /></button>
                    <span className="text-sm font-bold text-gray-900 dark:text-white">{formMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>
                    <button type="button" onClick={() => step(1)} aria-label="Next month" className={navBtn}><ChevronRight size={16} /></button>
                  </div>
                  <div className="grid grid-cols-7 gap-y-0.5 text-center">
                    {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                      <span key={i} className="text-[11px] font-bold text-gray-400">{d}</span>
                    ))}
                    {Array.from({ length: new Date(year, month, 1).getDay() }, (_, i) => <span key={`blank${i}`} />)}
                    {Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => {
                      const iso = isoOf(i + 1);
                      const isEdge = iso === formStartDate || iso === formEndDate;
                      const isBetween = iso > formStartDate && iso < formEndDate && !!formStartDate;
                      return (
                        <button key={iso} type="button" onClick={() => pickDay(iso)} disabled={iso < todayStr}
                          aria-label={short(iso)} aria-pressed={isEdge || isBetween}
                          className={`min-h-[40px] text-[13px] font-bold disabled:opacity-30 ${
                            isEdge ? "rounded-xl bg-indigo-600 text-white"
                              : isBetween ? "bg-indigo-100 dark:bg-indigo-900/50 text-indigo-900 dark:text-indigo-100"
                              : "rounded-xl text-gray-900 dark:text-white enabled:hover:bg-gray-100 dark:enabled:hover:bg-gray-700"
                          }`}>
                          {i + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <p className="text-sm font-bold text-gray-900 dark:text-white" aria-live="polite">
                  {!dayCount ? "Tap the first day"
                    : `${dayCount === 1 ? short(formStartDate) : `${short(formStartDate)} to ${short(formEndDate)}`} · ${dayCount} day${dayCount > 1 ? "s" : ""}`}
                  {pickingEnd && dayCount > 0 && <span className="block text-xs font-normal text-gray-500 dark:text-gray-400">Tap a later day if you need more than one.</span>}
                </p>

                <label className={label}>Reason
                  <textarea
                    value={formReason}
                    onChange={(e) => setFormReason(e.target.value)}
                    placeholder="Vacation, sick, personal…"
                    className={`${field} min-h-[72px] py-2.5 resize-y`}
                  />
                </label>

                <p className="rounded-xl px-3 py-2.5 text-xs bg-indigo-50 dark:bg-indigo-900/30 text-indigo-900 dark:text-indigo-100">
                  An admin approves each request. Once approved, you won't be added to the lineup for Midweek or Sunday services on those dates.
                </p>
              </div>

              <div className="shrink-0 flex gap-2 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                <button onClick={() => setShowRequestForm(false)} disabled={isSubmitting}
                  className="min-h-[46px] px-5 rounded-2xl text-sm font-bold bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200">
                  Cancel
                </button>
                <button
                  onClick={handleSubmitLeave}
                  disabled={isSubmitting || !formStartDate || !formEndDate || !formMemberId || !formReason.trim()}
                  className="flex-1 min-h-[46px] flex items-center justify-center gap-2 rounded-2xl text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSubmitting && <Loader2 size={16} className="animate-spin" />}
                  Send request
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Leave Details ──────────────────────────────────────────────────── */}
      {selectedLeave && (() => {
        const leave = selectedLeave;
        const at = (iso: string) => new Date(iso + "T00:00:00");
        const start = at(leave.startDate);
        const end = at(leave.endDate < leave.startDate ? leave.startDate : leave.endDate);
        // Whole weeks (Sunday to Saturday) covering the leave
        const weeks: Date[][] = [];
        const cursor = new Date(start);
        cursor.setDate(cursor.getDate() - cursor.getDay());
        while (cursor <= end && weeks.length < 60) {
          weeks.push(Array.from({ length: 7 }, (_, i) => new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + i)));
          cursor.setDate(cursor.getDate() + 7);
        }
        const shownWeeks = weeks.slice(0, 5);
        const dayCount = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
        const sundays = weeks.flat().filter(d => d.getDay() === 0 && d >= start && d <= end);
        const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: d.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined });
        const range = dayCount === 1 ? fmt(start) : `${fmt(start)} to ${fmt(end)}`;
        const close = () => setSelectedLeave(null);
        return (
          <div className="fixed inset-0 z-[700] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4" onClick={close}>
            <div role="dialog" aria-label="Leave details" onClick={e => e.stopPropagation()}
              className="w-full sm:max-w-md max-h-[94dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl">
              <div className="flex items-center gap-3">
                {face(leave, "w-11 h-11")}
                <div className="flex-1 min-w-0">
                  <h3 className="text-lg font-bold break-words text-gray-900 dark:text-white">{leave.memberName}</h3>
                  <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    leave.status === "approved" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"
                    : leave.status === "rejected" ? "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200"
                    : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
                  }`}>{leave.status === "pending" ? "Waiting for approval" : leave.status === "approved" ? "Approved" : "Rejected"}</span>
                </div>
                <button onClick={close} aria-label="Close" className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300">
                  <X size={16} />
                </button>
              </div>

              <div className="space-y-1">
                {shownWeeks.map(week => (
                  <div key={week[0].getTime()} className="grid grid-cols-7 gap-1 text-center">
                    {week.map(d => {
                      const off = d >= start && d <= end;
                      return (
                        <span key={d.getTime()} data-off={off || undefined}
                          className={`rounded-xl py-1.5 border ${off ? "bg-indigo-600 border-indigo-600 text-white" : "border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white"}`}>
                          <span className={`block text-[11px] font-bold ${off ? "text-white" : "text-gray-400"}`}>{d.toLocaleDateString("en-US", { weekday: "short" })}</span>
                          <span className="block text-[15px] font-extrabold">{d.getDate()}</span>
                        </span>
                      );
                    })}
                  </div>
                ))}
                {weeks.length > shownWeeks.length && (
                  <p className="text-xs text-gray-500 dark:text-gray-400">And {weeks.length - shownWeeks.length} more week{weeks.length - shownWeeks.length > 1 ? "s" : ""}.</p>
                )}
              </div>

              <p className="text-[13px] font-bold text-gray-900 dark:text-white">
                {range} · {dayCount} day{dayCount > 1 ? "s" : ""}
                {sundays.length === 1 ? ` · includes Sunday, ${fmt(sundays[0])}` : sundays.length > 1 ? ` · includes ${sundays.length} Sundays` : ""}
              </p>

              {leave.reason && (
                <div className="rounded-xl px-3 py-2.5 bg-gray-100 dark:bg-gray-700/40">
                  <p className="text-xs font-bold text-gray-500 dark:text-gray-400">Reason</p>
                  <p className="text-sm whitespace-pre-wrap break-words text-gray-800 dark:text-gray-200">{leave.reason}</p>
                </div>
              )}

              {canApprove && leave.status === "pending" && (
                <div className="flex gap-2">
                  <button onClick={() => { handleUpdateStatus(leave.id, "rejected"); close(); }}
                    className="flex-1 min-h-[48px] rounded-2xl text-sm font-bold text-white bg-red-600 hover:bg-red-700">Reject</button>
                  <button onClick={() => { handleUpdateStatus(leave.id, "approved"); close(); }}
                    className="flex-1 min-h-[48px] rounded-2xl text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700">Approve</button>
                </div>
              )}
              {isAdmin && (
                <button onClick={() => { handleDeleteLeave(leave.id); close(); }}
                  className="w-full min-h-[40px] text-[13px] font-bold text-red-600 dark:text-red-400">Delete request</button>
              )}
            </div>
          </div>
        );
      })()}

    </div>
  );
}
