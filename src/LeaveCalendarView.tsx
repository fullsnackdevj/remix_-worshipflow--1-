import React, { useState, useEffect, useMemo } from "react";
import { ChevronLeft, ChevronRight, ChevronDown, Plus, CalendarOff, Trash2, X, Loader2, CheckCircle2, AlertCircle, List, Calendar as CalendarIcon, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Member } from "./types";
import DatePicker from "./DatePicker";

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
  const [viewMode, setViewMode] = useState<"calendar" | "list">(isAdmin ? "list" : "calendar");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "rejected">(isAdmin ? "pending" : "all");

  // Form state
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formStartDate, setFormStartDate] = useState("");
  const [formEndDate, setFormEndDate] = useState("");
  const [formReason, setFormReason] = useState("");
  const [formMemberId, setFormMemberId] = useState(""); // For admins to submit on behalf of others

  const [selectedLeave, setSelectedLeave] = useState<LeaveRequest | null>(null);

  // Only admin can approve/reject/delete
  const canApprove = isAdmin;

  // ── Fetch Leaves ─────────────────────────────────────────────────────────────
  const getLeaveColor = (leaveId: string) => {
    const colors = ["bg-teal-600", "bg-purple-600", "bg-blue-600", "bg-pink-600", "bg-indigo-600", "bg-emerald-600", "bg-orange-600"];
    let hash = 0;
    for (let i = 0; i < leaveId.length; i++) hash = leaveId.charCodeAt(i) + ((hash << 5) - hash);
    return colors[Math.abs(hash) % colors.length];
  };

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

  // ── Handlers ────────────────────────────────────────────────────────────────
  const handleOpenForm = (date?: string) => {
    setFormStartDate(date || "");
    setFormEndDate(date || "");
    setFormReason("");
    setFormMemberId(myMemberProfile?.id || "");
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
          <div className={`w-full mb-3 ${viewMode === "list" ? "max-w-3xl mx-auto" : ""}`}>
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

          {/* Grid Cells */}
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: firstDow }).map((_, i) => <div key={`empty-${i}`} />)}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const dateStr = `${monthKey}-${String(day).padStart(2, "0")}`;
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
                  key={dateStr}
                  data-day={dateStr}
                  role="button"
                  tabIndex={isCellPast ? -1 : 0}
                  aria-label={dayLeaves.length ? `${day}: ${dayLeaves.map(l => l.memberName).join(", ")} on leave` : String(day)}
                  onClick={openDay}
                  onKeyDown={e => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openDay(); } }}
                  className={`min-h-[58px] sm:min-h-[78px] pt-1.5 pb-1 flex flex-col items-center gap-1 rounded-xl transition-colors ${
                    isCellPast ? "cursor-default" : "cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800"
                  }`}
                >
                  <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-[13px] font-bold ${
                    isToday ? "bg-indigo-600 text-white" : isCellPast ? "text-gray-400 dark:text-gray-600" : "text-gray-800 dark:text-gray-200"
                  }`}>{day}</span>
                  <span className="flex flex-wrap items-center justify-center gap-0.5">
                    {dayLeaves.map(leave => (
                      <button
                        key={leave.id}
                        onClick={e => { e.stopPropagation(); setSelectedLeave(leave); }}
                        aria-label={`${leave.memberName} on leave`}
                        title={`${leave.memberName} - ${leave.reason || "No reason"}`}
                        className={`w-[22px] h-[22px] rounded-full text-[11px] font-extrabold text-white flex items-center justify-center ${getLeaveColor(leave.id)} ${isCellPast ? "opacity-50" : ""}`}
                      >
                        {(leave.memberName || "?")[0].toUpperCase()}
                      </button>
                    ))}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Who is away */}
        <div className="min-w-0" data-away>
          <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-2">Away this month</h3>
          {awayThisMonth.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-gray-300 dark:border-gray-700 px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
              {isLoading ? "Loading…" : "No one is on leave this month."}
            </p>
          ) : (
            <div className="space-y-2">
              {awayThisMonth.map(leave => {
                const days = getDurationDays(leave.startDate, leave.endDate);
                return (
                  <button key={leave.id} onClick={() => setSelectedLeave(leave)}
                    className="w-full flex items-center gap-3 p-3 text-left rounded-2xl bg-white dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/60 hover:bg-gray-50 dark:hover:bg-gray-700/60 transition-colors">
                    <span className={`w-10 h-10 shrink-0 rounded-full text-white font-extrabold flex items-center justify-center ${getLeaveColor(leave.id)}`}>
                      {(leave.memberName || "?")[0].toUpperCase()}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-sm font-bold text-gray-900 dark:text-white">{leave.memberName}</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400">{formatRange(leave.startDate, leave.endDate)}, {days} {days === 1 ? "day" : "days"}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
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
        const avatar = (l: LeaveRequest) => (
          <span className={`w-10 h-10 shrink-0 rounded-full text-white font-extrabold flex items-center justify-center ${getLeaveColor(l.id)}`}>
            {(l.memberName || "?")[0].toUpperCase()}
          </span>
        );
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
          <div className="w-full max-w-3xl mx-auto">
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
                            {avatar(leave)}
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
                          {avatar(leave)}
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

      {/* ── Request Form Modal ──────────────────────────────────────────────── */}
      {showRequestForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl shadow-2xl overflow-hidden flex flex-col border border-gray-200 dark:border-gray-800">
            {/* Header */}
            <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between bg-gray-50 dark:bg-gray-900/50">
              <div className="flex items-center gap-2 text-teal-600 dark:text-teal-400">
                <CalendarOff size={18} />
                <h3 className="font-bold">Request Leave</h3>
              </div>
              <button 
                onClick={() => setShowRequestForm(false)}
                className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-400 transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              
              {isAdmin && (
                <div>
                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
                    Member (Admin override)
                  </label>
                  <select
                    value={formMemberId}
                    onChange={(e) => setFormMemberId(e.target.value)}
                    className="w-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-teal-500 outline-none"
                  >
                    <option value="" disabled>Select member...</option>
                    {allMembers.map(m => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
                    Start Date
                  </label>
                  <DatePicker 
                    value={formStartDate} 
                    onChange={setFormStartDate}
                    className="w-full"
                    min={todayStr}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
                    End Date
                  </label>
                  <DatePicker 
                    value={formEndDate} 
                    onChange={setFormEndDate}
                    className="w-full"
                    min={formStartDate || todayStr}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">
                  Reason (Required)
                </label>
                <textarea
                  value={formReason}
                  onChange={(e) => setFormReason(e.target.value)}
                  placeholder="e.g. Vacation, Sick, Personal..."
                  className="w-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-teal-500 outline-none min-h-[80px] resize-y"
                />
              </div>

              {/* Notice */}
              <div className="flex gap-3 items-start bg-teal-50 dark:bg-teal-900/20 text-teal-800 dark:text-teal-300 p-3 rounded-xl text-xs">
                <AlertCircle size={16} className="shrink-0 mt-0.5" />
                <p>
                  All leave requests must be approved by an admin or leader. If your approved leave falls on a Mid-Week or Sunday service date, you won't be added to the schedule lineup.
                </p>
              </div>

            </div>

            {/* Footer */}
            <div className="p-4 border-t border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-900/50 flex justify-end gap-2">
              <button
                onClick={() => setShowRequestForm(false)}
                className="px-4 py-2 text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-800 rounded-xl transition-colors"
                disabled={isSubmitting}
              >
                Cancel
              </button>
              <button
                onClick={handleSubmitLeave}
                disabled={isSubmitting || !formStartDate || !formEndDate || !formMemberId || !formReason.trim()}
                className="flex items-center gap-2 px-5 py-2 text-sm font-bold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl transition-all shadow-md shadow-teal-500/20"
              >
                {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                Submit Request
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Leave Details Modal */}
      {selectedLeave && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-0">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setSelectedLeave(null)} />
          <div className="relative w-full max-w-sm bg-white dark:bg-gray-900 rounded-2xl shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between p-4 border-b border-gray-100 dark:border-gray-800">
              <h3 className="font-bold text-gray-900 dark:text-white">Leave Details</h3>
              <button 
                onClick={() => setSelectedLeave(null)}
                className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-400 transition-colors"
              >
                <X size={16} />
              </button>
            </div>
            
            <div className="p-5 space-y-4">
              <div>
                <p className="text-xs text-gray-500 uppercase tracking-wider font-bold mb-1">Member</p>
                <p className="text-sm font-semibold text-gray-900 dark:text-white">{selectedLeave.memberName}</p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wider font-bold mb-1">From</p>
                  <p className="text-sm text-gray-900 dark:text-white">{selectedLeave.startDate}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wider font-bold mb-1">To</p>
                  <p className="text-sm text-gray-900 dark:text-white">{selectedLeave.endDate}</p>
                </div>
              </div>
              <div>
                <p className="text-xs text-gray-500 uppercase tracking-wider font-bold mb-1">Status</p>
                <span className={`inline-block px-2 py-0.5 text-xs font-bold rounded ${
                  selectedLeave.status === "approved" ? "bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200"
                  : selectedLeave.status === "rejected" ? "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200"
                  : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
                }`}>
                  {selectedLeave.status.toUpperCase()}
                </span>
              </div>
              {selectedLeave.reason && (
                <div>
                  <p className="text-xs text-gray-500 uppercase tracking-wider font-bold mb-1">Reason</p>
                  <p className="text-sm text-gray-700 dark:text-gray-300 bg-gray-50 dark:bg-gray-800 p-3 rounded-xl">{selectedLeave.reason}</p>
                </div>
              )}
            </div>

            {/* Actions for Admin / Owner */}
            <div className="p-4 border-t border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-900/50 flex flex-col gap-2">
              {canApprove && selectedLeave.status === "pending" && (
                <div className="flex gap-2 w-full">
                  <button 
                    onClick={() => { handleUpdateStatus(selectedLeave.id, "approved"); setSelectedLeave(null); }}
                    className="flex-1 bg-teal-600 hover:bg-teal-700 text-white font-bold py-2.5 rounded-xl transition-colors"
                  >Approve</button>
                  <button 
                    onClick={() => { handleUpdateStatus(selectedLeave.id, "rejected"); setSelectedLeave(null); }}
                    className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-2.5 rounded-xl transition-colors"
                  >Reject</button>
                </div>
              )}
              {isAdmin && (
                <button 
                  onClick={() => { handleDeleteLeave(selectedLeave.id); setSelectedLeave(null); }}
                  className="w-full bg-gray-200 dark:bg-gray-800 hover:bg-gray-300 dark:hover:bg-gray-700 text-gray-800 dark:text-gray-200 font-bold py-2.5 rounded-xl transition-colors"
                >Delete Request</button>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
