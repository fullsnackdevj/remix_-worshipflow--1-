import React, { useMemo, useState, useEffect, useLayoutEffect, useCallback, useRef } from "react";
import { SHOW_MINISTRY_HUB } from "./features";
import { gsap } from "gsap";
import { db } from "./firebase";
import { collection, getDocs, onSnapshot, query, orderBy } from "firebase/firestore";
import { Member, ScheduleMember, Schedule, WorshipLeaderScheduleItem } from "./types";
import VerseOfTheDay from "./VerseOfTheDay";
import BirthdayCard from "./BirthdayCard";
import BirthdayBanner from "./BirthdayBanner";
import AssemblyBell from "./AssemblyBell";
import { broadcastStatus } from "./broadcastSchedule";
import { toSafeTitle } from "./utils/textFormatting";
import { Music, Users, Calendar, NotepadText, ChevronRight, Clock, Bug, Lightbulb, CheckCircle2, AlertCircle, Shield, Bell, UserCheck, AlertTriangle, CheckCheck, Megaphone, Plus, UserPlus, Zap, BarChart3, TrendingUp, ArrowUpRight, Star, Mic2, BookOpen, Radio, ListMusic, Headphones, ListTodo, Crown, ClipboardCheck, Music2, User, Flame, Copy, Check, Utensils, GraduationCap, HeartHandshake, HandHeart, Droplets, Sparkle, X } from "lucide-react";
import { formatMinistryScheduleForClipboard, copyTextToClipboard, getRoleLabel } from "./utils/rosterUtils";

// Member, ScheduleMember, Schedule are imported from ./types
interface Song { id: string; title: string; artist: string; created_at?: string; }
interface Note { id: string; type: "bug" | "feature" | "general"; content: string; resolved?: boolean; createdAt: string; authorName: string; reactions?: Record<string, string[]>; }

// Module-level cache: approved_users roles are fetched once per page load.
// This avoids re-querying Firestore every time AdminDashboard remounts.
let _approvedRolesCache: Record<string, string> | null = null;



interface Props {
    userName: string; userEmail: string; userId?: string; userPhoto?: string; userRole?: string;
    songs: Song[]; members: Member[]; schedules: Schedule[]; notes: Note[];
    onNavigate: (view: string, opts?: { boardId?: string; cardId?: string }) => void;
    broadcasts?: any[]; pendingUsers?: any[]; loadingExtra?: boolean;
    canAddSong?: boolean; canWriteSchedule?: boolean; canAddMember?: boolean;
    onOpenLineup?: () => void;
    lineupTrackCount?: number;
    isLineupOpen?: boolean;
    isLibraryOpen?: boolean;
    isAdmin?: boolean;
}



const ROLE_STYLE: Record<string, { label: string; bg: string; text: string; border: string; glow: string }> = {
    // text: light-mode value first (dark: pair for dark mode) — ensures WCAG AA 4.5:1 contrast in both modes
    admin: { label: "Admin", bg: "bg-amber-500/15", text: "text-amber-700 dark:text-amber-300", border: "border-amber-400/30", glow: "rgba(245,158,11,0.28)" },
    leader: { label: "Worship Leader", bg: "bg-indigo-500/15", text: "text-indigo-700 dark:text-indigo-300", border: "border-indigo-500/40", glow: "rgba(99,102,241,0.28)" },
    planning_lead: { label: "Planning Lead", bg: "bg-rose-500/15", text: "text-rose-700 dark:text-rose-300", border: "border-rose-500/40", glow: "rgba(244,63,94,0.25)" },
    musician: { label: "Musician", bg: "bg-purple-500/15", text: "text-purple-700 dark:text-purple-300", border: "border-purple-500/40", glow: "rgba(168,85,247,0.25)" },
    audio_tech: { label: "Audio / Tech", bg: "bg-teal-500/15", text: "text-teal-700 dark:text-teal-300", border: "border-teal-500/40", glow: "rgba(20,184,166,0.25)" },
    member: { label: "Member", bg: "bg-gray-500/10", text: "text-gray-600 dark:text-gray-400", border: "border-gray-500/20", glow: "none" },
    qa_specialist: { label: "QA Specialist", bg: "bg-fuchsia-500/15", text: "text-fuchsia-700 dark:text-fuchsia-300", border: "border-fuchsia-500/40", glow: "rgba(217,70,239,0.25)" },
};

// Role → icon badge config (icon-only, gradient stroke ring — no glow)
const ROLE_ICON: Record<string, { Icon: React.ElementType; iconColor: string; gradA: string; gradB: string }> = {
    admin:        { Icon: Crown,         iconColor: "text-amber-300",  gradA: "#f59e0b", gradB: "#fde68a" },
    leader:       { Icon: Mic2,          iconColor: "text-indigo-300", gradA: "#6366f1", gradB: "#a5b4fc" },
    planning_lead:{ Icon: ClipboardCheck,iconColor: "text-rose-300",   gradA: "#f43f5e", gradB: "#fda4af" },
    musician:     { Icon: Music2,        iconColor: "text-purple-300", gradA: "#a855f7", gradB: "#d8b4fe" },
    audio_tech:   { Icon: Headphones,    iconColor: "text-teal-300",   gradA: "#14b8a6", gradB: "#5eead4" },
    member:       { Icon: User,          iconColor: "text-slate-300",  gradA: "#64748b", gradB: "#cbd5e1" },
    qa_specialist:{ Icon: Shield,        iconColor: "text-fuchsia-300",gradA: "#d946ef", gradB: "#f0abfc" },
};

// ── Helpers ───────────────────────────────────────────────────────────────────
function daysUntil(dateStr: string) {
    try {
        const t = new Date(); t.setHours(0, 0, 0, 0);
        const d = new Date(dateStr + "T00:00:00"); d.setHours(0, 0, 0, 0);
        const diff = Math.round((d.getTime() - t.getTime()) / 86400000);
        if (diff === 0) return "Today"; if (diff === 1) return "Tomorrow";
        if (diff > 0) return `In ${diff} days`; return `${Math.abs(diff)}d ago`;
    } catch { return ""; }
}
function relDate(iso: string) {
    try {
        const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
        if (d === 0) return "Today"; if (d === 1) return "Yesterday";
        if (d < 7) return `${d}d ago`;
        return new Date(iso).toLocaleDateString("en", { month: "short", day: "numeric" });
    } catch { return ""; }
}
function svcLabel(t?: string) {
    return ({ sunday_service: "Sunday Service", sunday: "Sunday Service", midweek_service: "Midweek Service", midweek: "Midweek Service", practice: "Practice", special: "Special Event" })[t ?? ""] ?? (t ?? "Event");
}
function svcColor(t?: string) {
    return ({
        sunday_service: "bg-indigo-100 dark:bg-indigo-600/30 text-indigo-700 dark:text-indigo-200",
        sunday: "bg-indigo-100 dark:bg-indigo-600/30 text-indigo-700 dark:text-indigo-200",
        midweek_service: "bg-violet-100 dark:bg-violet-600/30 text-violet-700 dark:text-violet-200",
        midweek: "bg-violet-100 dark:bg-violet-600/30 text-violet-700 dark:text-violet-200",
        practice: "bg-green-100 dark:bg-green-600/30 text-green-700 dark:text-green-200",
        special: "bg-amber-100 dark:bg-amber-600/30 text-amber-700 dark:text-amber-200",
    })[t ?? ""] ?? "bg-violet-100 dark:bg-violet-600/30 text-violet-700 dark:text-violet-200";
}
function greeting() { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; }

// ── Design System v2.0: WorshipFlow standard tokens ──────────────────────────
// Card surface: rounded-2xl (16px) everywhere — standardized across all modules
// Padding: 24px internal (p-6) per Overpay Data Card spec
// Radius: 16px (rounded-2xl) for cards, 12px (rounded-xl) for inner elements
// Hover: translate-y-0.5 lift + border accent — no color shift
// Shadow: 2px 12px light / 4px 20px dark (refined from 4px 20px -2px)
const CARD = "bg-white dark:bg-gray-800/90 rounded-2xl border border-gray-200 dark:border-gray-700/60 shadow-[0_2px_12px_rgba(0,0,0,0.06)] dark:shadow-[0_4px_20px_-2px_rgba(0,0,0,0.35)]";

// ── Card shell ────────────────────────────────────────────────────────────────
function Tile({ children, className = "", onClick }: { children: React.ReactNode; className?: string; onClick?: () => void }) {
    return <div onClick={onClick} className={`${CARD} flex flex-col overflow-hidden ${onClick ? "cursor-pointer hover:border-indigo-300/60 dark:hover:border-indigo-600/50 transition-colors" : ""} ${className}`}>{children}</div>;
}

// Muted text that stays readable in both light and dark mode
const MUTED = "text-gray-500 dark:text-gray-400";
const LINK = "min-h-[44px] px-2 flex items-center gap-1 text-sm font-semibold text-indigo-600 dark:text-indigo-300";

// Every dashboard card uses this header, so titles and actions line up
function CardHeader({ title, action, onAction, rightContent }: {
    title: string; action?: string; onAction?: () => void; rightContent?: React.ReactNode;
}) {
    return (
        <div className="flex items-center justify-between gap-2 pl-5 pr-3 py-2 min-h-[61px] border-b border-gray-100 dark:border-gray-700/60">
            <h2 className="min-w-0 text-base font-bold leading-snug text-gray-900 dark:text-white">{title}</h2>
            <div className="flex items-center shrink-0">
                {rightContent}
                {action && onAction && (
                    <button type="button" onClick={e => { e.stopPropagation(); onAction(); }} className={LINK}>
                        {action}<ChevronRight size={14} />
                    </button>
                )}
            </div>
        </div>
    );
}

// ── Motion ────────────────────────────────────────────────────────────────────
// Runs a GSAP animation only for people who have not asked for reduced motion
function useMotion(run: () => void, deps: React.DependencyList) {
    useLayoutEffect(() => {
        const mm = gsap.matchMedia();
        mm.add("(prefers-reduced-motion: no-preference)", run);
        return () => mm.revert();
    }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

function CountUp({ value }: { value: number }) {
    const ref = useRef<HTMLSpanElement>(null);
    useMotion(() => {
        const n = { v: 0 };
        gsap.to(n, { v: value, duration: 0.8, ease: "power2.out", onUpdate: () => { if (ref.current) ref.current.textContent = String(Math.round(n.v)); } });
        return () => { if (ref.current) ref.current.textContent = String(value); };
    }, [value]);
    return <span ref={ref}>{value}</span>;
}

// ── Tabbed card ───────────────────────────────────────────────────────────────
// Holds one card per tab. All stay mounted; only the picked one is shown.
function TabbedCard({ labels, children }: { labels: string[]; children: React.ReactNode }) {
    const [active, setActive] = useState(0);
    const tabs = useRef<(HTMLButtonElement | null)[]>([]);
    const ink = useRef<HTMLSpanElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const first = useRef(true);

    useLayoutEffect(() => {
        const place = (animate: boolean) => {
            const t = tabs.current[active];
            if (!t || !ink.current) return;
            const still = !animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            gsap.to(ink.current, { x: t.offsetLeft, width: t.offsetWidth, duration: still ? 0 : 0.35, ease: "power3.out", overwrite: true });
        };
        place(!first.current);
        if (!first.current && panel.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            gsap.fromTo(panel.current, { opacity: 0 }, { opacity: 1, duration: 0.3, clearProps: "opacity" });
        }
        first.current = false;
        const onResize = () => place(false);
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, [active]);

    const onKey = (e: React.KeyboardEvent) => {
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        const next = (active + step + labels.length) % labels.length;
        setActive(next);
        tabs.current[next]?.focus();
    };

    return (
        <div className={`${CARD} overflow-hidden`}>
            <div role="tablist" onKeyDown={onKey} className="relative flex gap-1 p-1.5 border-b border-gray-100 dark:border-gray-700/60">
                <span ref={ink} aria-hidden="true" className="absolute top-1.5 bottom-1.5 left-0 rounded-xl bg-indigo-600 shadow-sm" />
                {labels.map((label, i) => (
                    <button key={label} ref={el => { tabs.current[i] = el; }} type="button" role="tab" id={`dash-tab-${i}`}
                        aria-selected={i === active} aria-controls="dash-panel" tabIndex={i === active ? 0 : -1} onClick={() => setActive(i)}
                        className={`relative flex-1 min-h-[44px] rounded-xl text-sm font-semibold ${i === active ? "text-white" : "text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700/50"}`}>
                        {label}
                    </button>
                ))}
            </div>
            <div ref={panel} id="dash-panel" role="tabpanel" aria-labelledby={`dash-tab-${active}`}>
                {React.Children.toArray(children).map((child, i) => (
                    <div key={i} hidden={i !== active} className="[&>div]:border-0 [&>div]:shadow-none [&>div]:rounded-none [&>div]:bg-transparent">
                        {child}
                    </div>
                ))}
            </div>
        </div>
    );
}

// ── Stat strip ────────────────────────────────────────────────────────────────
function StatStrip({ stats }: { stats: { label: string; value: number; sub: string; icon: React.ReactNode; tone: string; onClick?: () => void }[] }) {
    return (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-3">
            {stats.map(st => (
                <button key={st.label} type="button" onClick={st.onClick} disabled={!st.onClick}
                    className={`${CARD} min-w-0 p-3.5 flex flex-col gap-2.5 text-left enabled:hover:border-indigo-400 dark:enabled:hover:border-indigo-500 transition-colors`}>
                    <span className="flex items-center justify-between gap-2">
                        <span aria-hidden="true" className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${st.tone}`}>{st.icon}</span>
                        <span className="text-3xl font-bold leading-none tabular-nums text-gray-900 dark:text-white"><CountUp value={st.value} /></span>
                    </span>
                    <span>
                        <span className="block text-sm font-semibold text-gray-900 dark:text-white">{st.label}</span>
                        <span className="block text-xs text-gray-500 dark:text-gray-400">{st.sub}</span>
                    </span>
                </button>
            ))}
        </div>
    );
}

// ── Next service card ─────────────────────────────────────────────────────────
function NextServiceCard({ ev, songs, members, myMemberId, onDetails, onPlayLineup, lineupDisabled, lineupTitle }: {
    ev: Schedule | null; songs: Song[]; members: Member[]; myMemberId: string | null;
    onDetails: () => void; onPlayLineup?: () => void; lineupDisabled?: boolean; lineupTitle?: string;
}) {
    // Resolve the best available photo for a ScheduleMember.
    // Priority: directPhoto (stored on record) → by Firestore doc ID → by full name → by first name
    const resolvePhoto = useCallback((m: { memberId?: string; name?: string; photo?: string }): string => {
        const isValidPhoto = (p?: string) => !!p && (p.startsWith("http") || p.startsWith("data:image"));
        const direct = isValidPhoto(m.photo) ? m.photo! : "";
        if (direct) return direct;
        const byId   = m.memberId ? members.find(mem => mem.id === m.memberId) : undefined;
        if (isValidPhoto(byId?.photo)) return byId!.photo!;
        const lower  = (m.name ?? "").toLowerCase().trim();
        const byFull = members.find(mem => mem.name?.toLowerCase().trim() === lower);
        if (isValidPhoto(byFull?.photo)) return byFull!.photo!;
        // Partial: match by first word of name (less reliable but better than nothing)
        const first  = lower.split(" ")[0];
        const byFirst = first ? members.find(mem => mem.name?.toLowerCase().startsWith(first)) : undefined;
        if (isValidPhoto(byFirst?.photo)) return byFirst!.photo!;
        return "";
    }, [members]);

    if (!ev) return (
        <div className={`${CARD} p-5`}>
            <p className="text-base font-semibold text-gray-900 dark:text-white">No upcoming services</p>
            {onPlayLineup && (
                <button type="button" onClick={onPlayLineup} disabled={lineupDisabled} title={lineupTitle}
                    className="mt-3 mr-2 min-h-[44px] px-4 rounded-xl bg-indigo-600 text-white text-sm font-semibold disabled:opacity-50">
                    Play lineup
                </button>
            )}
            <button type="button" onClick={onDetails} className="mt-3 min-h-[44px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-semibold text-gray-700 dark:text-gray-200">
                Open schedule
            </button>
        </div>
    );

    const myRoles: string[] = [];
    if (myMemberId) {
        if (ev.worshipLeader?.memberId === myMemberId) myRoles.push("Worship Leader");
        if ((ev.backupSingers ?? []).some(m => m.memberId === myMemberId)) myRoles.push("Backup Singer");
        (ev.musicians ?? []).filter(m => m.memberId === myMemberId).forEach(m => myRoles.push(m.role || "Musician"));
        (ev.assignments ?? []).forEach(a => { if (a.members.some(m => m.memberId === myMemberId)) myRoles.push(a.role); });
    }

    // One entry per person, even when they hold several roles
    const team = Array.from(new Map(
        [ev.worshipLeader, ...(ev.musicians ?? []), ...(ev.backupSingers ?? []), ...(ev.assignments ?? []).flatMap(a => a.members)]
            .filter(Boolean)
            .map(m => [m!.memberId || m!.name, m!] as const)
    ).values());

    const lineup = [
        { label: "Solemn", song: songs.find(s => s.id === ev.songLineup?.solemn) },
        { label: "Joyful", song: songs.find(s => s.id === ev.songLineup?.joyful) },
    ].filter(l => l.song);

    const dateText = new Date(ev.date + "T00:00:00").toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" });

    return (
        <div onClick={onDetails} className={`${CARD} p-5 flex flex-col gap-4 cursor-pointer hover:border-indigo-300/60 dark:hover:border-indigo-600/50 transition-colors`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-indigo-600 dark:text-indigo-300">Next service · {daysUntil(ev.date)}</span>
                {myRoles.length > 0 && (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300">
                        You: {myRoles.join(", ")}
                    </span>
                )}
            </div>
            <div>
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{ev.eventName ?? "Event"}</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{dateText}</p>
            </div>
            {team.length > 0 && (
                <div className="flex items-center gap-3">
                    <div className="flex -space-x-2">
                        {team.slice(0, 3).map((m, i) => {
                            const photo = resolvePhoto(m);
                            return photo
                                ? <img key={i} src={photo} alt={m.name} className="w-8 h-8 rounded-full object-cover border-2 border-white dark:border-gray-800" />
                                : <span key={i} className="w-8 h-8 rounded-full bg-indigo-500 border-2 border-white dark:border-gray-800 flex items-center justify-center text-xs font-bold text-white">{(m.name || "?")[0].toUpperCase()}</span>;
                        })}
                        {team.length > 3 && <span className="w-8 h-8 rounded-full bg-gray-500 border-2 border-white dark:border-gray-800 flex items-center justify-center text-xs font-bold text-white">+{team.length - 3}</span>}
                    </div>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                        {ev.worshipLeader && `${ev.worshipLeader.name.split(" ")[0]} leads worship · `}{team.length} serving
                    </p>
                </div>
            )}
            {lineup.length > 0 && (
                <ul className="divide-y divide-gray-100 dark:divide-gray-700/60">
                    {lineup.map(l => (
                        <li key={l.label} className="flex justify-between gap-3 py-2 text-sm">
                            <span className="text-gray-500 dark:text-gray-400">{l.label}</span>
                            <span className="font-semibold text-right text-gray-900 dark:text-white">{toSafeTitle(l.song!.title)}</span>
                        </li>
                    ))}
                </ul>
            )}
            <div className="flex gap-2">
                {onPlayLineup && (
                    <button type="button" onClick={e => { e.stopPropagation(); onPlayLineup(); }} disabled={lineupDisabled} title={lineupTitle}
                        className="flex-1 min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed">
                        <ListMusic size={16} /> Play lineup
                    </button>
                )}
                <button type="button" onClick={e => { e.stopPropagation(); onDetails(); }}
                    className="flex-1 min-h-[46px] flex items-center justify-center gap-1 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/40">
                    Details <ChevronRight size={15} />
                </button>
            </div>
        </div>
    );
}

// ── My Tasks card ─────────────────────────────────────────────────────────────
interface TaskItem {
    boardId: string; boardTitle: string;
    cardId: string; cardTitle: string;
    listName: string; completed: boolean;
    assignedBy?: string;
}

function MyTasksCard({
    userName, userEmail, members, onNavigate,
}: {
    userName: string; userEmail: string; members: Member[];
    onNavigate: (view: string, opts?: { boardId?: string; cardId?: string }) => void;
}) {
    const [tasks, setTasks] = useState<TaskItem[]>([]);
    const [loading, setLoading] = useState(true);

    // Resolve the member's exact stored name (used in card.members[]) from email
    const resolvedName = useMemo(() => {
        const email = (userEmail || "").toLowerCase().trim();
        const byEmail = members.find(m => m.email?.toLowerCase().trim() === email);
        if (byEmail?.name) return byEmail.name.trim();
        // fallback: use the Firebase display name
        return (userName || "").trim();
    }, [userEmail, members, userName]);

    useEffect(() => {
        if (!resolvedName) { setLoading(false); return; }
        const nameLower = resolvedName.toLowerCase();
        const firstName = nameLower.split(" ")[0];

        // Checks whether a name string in card.members[] belongs to this user
        const isMe = (m: string) => {
            const ml = m.trim().toLowerCase();
            return ml === nameLower || ml.startsWith(firstName + " ") || ml === firstName;
        };

        (async () => {
            try {
                const boardsRes = await fetch("/api/planner/boards").then(r => r.json()).catch(() => []);
                const boards: any[] = Array.isArray(boardsRes) ? boardsRes : [];
                const items: TaskItem[] = [];

                await Promise.all(boards.map(async (b: any) => {
                    try {
                        const [listsRes, cardsRes] = await Promise.all([
                            fetch(`/api/planner/boards/${b.id}/lists`).then(r => r.json()).catch(() => []),
                            fetch(`/api/planner/boards/${b.id}/cards`).then(r => r.json()).catch(() => []),
                        ]);
                        const lists: any[] = Array.isArray(listsRes) ? listsRes : [];
                        const cards: any[] = Array.isArray(cardsRes) ? cardsRes : [];
                        cards.forEach((c: any) => {
                            if ((c.members ?? []).some((m: string) => isMe(m))) {
                                const list = lists.find((l: any) => l.id === c.listId);
                                // Format: "FirstName L." for others, "Self-assigned" for yourself
                                const formatName = (fullName: string) => {
                                    const parts = fullName.trim().split(" ");
                                    if (parts.length === 1) return parts[0];
                                    return `${parts[0]} ${parts[parts.length - 1][0]}.`;
                                };
                                const assignedBy = c.createdBy?.name
                                    ? (isMe(c.createdBy.name) ? "Self-assigned" : formatName(c.createdBy.name))
                                    : "Self-assigned"; // old cards have no createdBy — default to self-assigned
                                items.push({
                                    boardId: b.id, boardTitle: b.title,
                                    cardId: c.id, cardTitle: c.title,
                                    listName: list?.title ?? "",
                                    completed: !!c.completed,
                                    assignedBy,
                                });
                            }
                        });
                    } catch {}
                }));
                setTasks(items);
            } catch {}
            setLoading(false);
        })();
    }, [resolvedName]);

    const todo       = tasks.filter(t => /to.?do|todo/i.test(t.listName));
    const inProgress = tasks.filter(t => /in.?progress/i.test(t.listName));
    const done       = tasks.filter(t => /done|complete/i.test(t.listName));
    const other      = tasks.filter(t => !todo.includes(t) && !inProgress.includes(t) && !done.includes(t));
    const pending    = [...inProgress, ...todo, ...other];
    const ordered    = [...pending, ...done];

    // "All done" state: tasks exist but none are pending
    const allDone = tasks.length > 0 && pending.length === 0;

    // Hide the card entirely when still loading, no tasks, or all done
    if (loading || ordered.length === 0 || allDone) {
        return null;
    }

    return (
        <Tile>
            <CardHeader
                title="My Tasks"
                action="Ministry Hub"
                onAction={() => onNavigate("planner")}
            />
            <div className="divide-y divide-gray-100 dark:divide-gray-700/60 overflow-y-auto max-h-[240px]">
                {ordered.map(t => {
                    const isIP   = /in.?progress/i.test(t.listName);
                    const isDone = /done|complete/i.test(t.listName);
                    return (
                        <button
                            key={t.cardId}
                            onClick={() => onNavigate("planner", { boardId: t.boardId, cardId: t.cardId })}
                            className="w-full flex items-start gap-3 px-5 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors text-left group"
                        >
                            {/* Status dot */}
                            <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                                isDone ? 'bg-emerald-500' : isIP ? 'bg-blue-500 animate-pulse' : 'bg-gray-300 dark:bg-gray-600'
                            }`} />
                            <div className="flex-1 min-w-0">
                                <p className={`text-sm font-semibold break-words ${
                                    isDone ? 'line-through text-gray-500 dark:text-gray-400' : 'text-gray-900 dark:text-white group-hover:text-indigo-500 dark:group-hover:text-indigo-400'
                                }`}>{t.cardTitle}</p>
                                <p className={`text-sm mt-0.5 ${MUTED}`}>
                                    <span className="font-medium">{t.boardTitle}</span>
                                    {t.assignedBy && (
                                        <span className="ml-1.5">
                                            {" | "}
                                            {t.assignedBy === "Self-assigned"
                                                ? <span className="text-violet-600 dark:text-violet-400">Self-assigned</span>
                                                : <span>Assigned by: <span className="text-gray-600 dark:text-gray-300 font-medium">{t.assignedBy}</span></span>
                                            }
                                        </span>
                                    )}
                                </p>
                            </div>
                            <span className={`shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full ${
                                isDone ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400'
                                : isIP  ? 'bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-400'
                                : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'
                            }`}>{isDone ? 'Done' : isIP ? 'In Progress' : 'To Do'}</span>
                        </button>
                    );
                })}
            </div>
            <div className="px-5 py-3 border-t border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 shrink-0">
                {allDone ? (
                    <p className="text-sm text-emerald-500 font-medium">
                        ✓ {done.length}/{tasks.length} done · all clear
                    </p>
                ) : (
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                        {tasks.length} task{tasks.length !== 1 ? 's' : ''} assigned · {inProgress.length} in progress
                    </p>
                )}
            </div>
        </Tile>
    );
}

// ── Top Listeners card ───────────────────────────────────────────────────────
interface ListenerEntry { userId: string; name: string; photo: string; count: number; }

function TopListenersCard({ currentUserId }: { currentUserId: string }) {
    const [entries, setEntries] = useState<ListenerEntry[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        fetch("/api/lineup-listens/leaderboard")
            .then(r => r.json())
            .then(data => Array.isArray(data) ? setEntries(data.slice(0, 5)) : [])
            .catch(() => {})
            .finally(() => setLoading(false));
    }, []);

    const RANK_STYLES = [
        "bg-amber-400/20 text-amber-600 dark:text-amber-400 border-amber-400/40",   // 🥇 #1 — amber-600 in light for contrast
        "bg-gray-200 dark:bg-gray-300/20 text-gray-600 dark:text-gray-400 border-gray-400/40",      // 🥈 #2
        "bg-orange-400/20 text-orange-600 dark:text-orange-400 border-orange-400/40",// 🥉 #3 — orange-600 in light
        "bg-gray-100 dark:bg-gray-700/20 text-gray-600 dark:text-gray-400 border-gray-300 dark:border-gray-500/20", // #4
        "bg-gray-100 dark:bg-gray-700/20 text-gray-600 dark:text-gray-400 border-gray-300 dark:border-gray-500/20", // #5
    ];
    const RANK_LABELS = ["🥇", "🥈", "🥉", "4", "5"];

    if (loading) return (
        <Tile>
            <CardHeader title="Top lineup listeners" />
            <div className="p-5 space-y-3 animate-pulse">
                {[1,2,3].map(i => (
                    <div key={i} className="flex items-center gap-3">
                        <div className="w-7 h-7 rounded-full bg-gray-200 dark:bg-gray-700" />
                        <div className="w-7 h-7 rounded-full bg-gray-200 dark:bg-gray-700" />
                        <div className="flex-1 h-3 bg-gray-200 dark:bg-gray-700 rounded" />
                        <div className="w-10 h-3 bg-gray-200 dark:bg-gray-700 rounded" />
                    </div>
                ))}
            </div>
        </Tile>
    );

    if (entries.length === 0) return (
        <Tile>
            <CardHeader title="Top lineup listeners" />
            <div className="flex flex-col items-center justify-center py-8 gap-2 text-gray-500 dark:text-gray-400 px-5 text-center">
                <Headphones size={22} className="opacity-30" />
                <p className="text-sm font-medium">No listens recorded yet</p>
                <p className="text-xs text-gray-400/70">Finish a song in the Lineup Player to appear here</p>
            </div>
        </Tile>
    );

    return (
        <Tile>
            <CardHeader title="Top lineup listeners" />
            <div className="divide-y divide-gray-100 dark:divide-gray-700 flex-1 overflow-y-auto scrollbar-hide">
                {entries.map((e, i) => {
                    const isMe = e.userId === currentUserId;
                    const init = (e.name || "?").split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase();
                    return (
                        <div key={e.userId}
                            className={`flex items-center gap-3 px-5 py-3 transition-colors ${
                                isMe ? "bg-indigo-50 dark:bg-indigo-900/15 border-l-2 border-indigo-400 dark:border-indigo-600" : "hover:bg-gray-50 dark:hover:bg-gray-700/30"
                            }`}>
                            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-sm font-black border shrink-0 ${RANK_STYLES[i]}`}>
                                {RANK_LABELS[i]}
                            </div>
                            {e.photo?.startsWith("http") ? (
                                <img src={e.photo} alt={e.name}
                                    className="w-7 h-7 rounded-full object-cover border-2 border-gray-100 dark:border-gray-800 shrink-0" />
                            ) : (
                                <div className="w-7 h-7 rounded-full bg-indigo-500 border-2 border-gray-100 dark:border-gray-800 flex items-center justify-center text-sm font-bold text-white shrink-0">
                                    {init}
                                </div>
                            )}
                            <div className="flex-1 min-w-0">
                                <p className={`text-sm font-semibold break-words ${
                                    isMe ? "text-indigo-600 dark:text-indigo-400" : "text-gray-900 dark:text-white"
                                }`}>
                                    {isMe ? `${e.name.split(" ")[0]} (You)` : e.name}
                                </p>
                            </div>
                            <span className="shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-300">
                                {e.count} {e.count === 1 ? "play" : "plays"}
                            </span>
                        </div>
                    );
                })}
            </div>
            <div className="px-5 py-3 border-t border-gray-100 dark:border-gray-700 shrink-0">
                <p className={`text-xs ${MUTED}`}>Counted when a song finishes playing</p>
            </div>
        </Tile>
    );
}

// ── Ministry Schedule Dashboard Card ──────────────────────────────────────────
function MinistryScheduleCard({ onNavigate, schedules }: { onNavigate: (view: string) => void; schedules: Schedule[] }) {
    const [items, setItems] = useState<WorshipLeaderScheduleItem[]>([]);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        try {
            const cached = localStorage.getItem("wf_worship_leader_schedules_cache");
            if (cached) setItems(JSON.parse(cached));
        } catch {}

        const q = query(collection(db, "worship_leader_schedules"), orderBy("date", "asc"));
        const unsub = onSnapshot(q, (snap) => {
            const fetched = snap.docs.map(d => ({ id: d.id, ...d.data() })) as WorshipLeaderScheduleItem[];
            const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
            const current = fetched.filter(it => it.date >= todayStr);
            setItems(current);
            try {
                localStorage.setItem("wf_worship_leader_schedules_cache", JSON.stringify(current));
            } catch {}
        }, (err) => {
            console.warn("Failed to listen to ministry schedule card data:", err);
        });
        return () => unsub();
    }, []);

    const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

    // Merge live Worship Leaders from the main Service Calendar (`schedules`) with Firestore ministry items
    const mergedUpcoming = useMemo(() => {
        const calWLItems: WorshipLeaderScheduleItem[] = [];
        const calDates = new Set<string>();

        (schedules || []).forEach((ev) => {
            if (!ev.date || ev.date < todayStr || !ev.worshipLeader?.name?.trim()) return;
            const dObj = new Date(ev.date + "T00:00:00");
            if (isNaN(dObj.getTime())) return;
            const isMidweek = ev.serviceType === "midweek" || dObj.getDay() === 3;
            calDates.add(ev.date);
            calWLItems.push({
                id: `cal_wl_${ev.id}`,
                date: ev.date,
                month: dObj.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
                category: "worship_leader",
                preacherServiceType: isMidweek ? "midweek" : "sunday",
                worshipLeader: ev.worshipLeader.name.trim(),
                backupSingers: (ev.backupSingers || []).map(b => b.name).filter(Boolean),
                fromCalendar: true,
            });
        });

        const manualFiltered = items.filter((it) => {
            if (it.date < todayStr) return false;
            if ((it.category || "worship_leader") === "worship_leader" && calDates.has(it.date)) return false;
            return true;
        });

        const roleOrder = [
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

        return [...calWLItems, ...manualFiltered].sort((a, b) => {
            const dateCmp = a.date.localeCompare(b.date);
            if (dateCmp !== 0) return dateCmp;
            const idxA = roleOrder.indexOf(a.category || "worship_leader");
            const idxB = roleOrder.indexOf(b.category || "worship_leader");
            return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB);
        });
    }, [items, schedules, todayStr]);

    const formatDateBadge = (dateStr?: string) => {
        if (!dateStr) return "";
        try {
            const d = new Date(dateStr + "T00:00:00");
            return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
        } catch {
            return dateStr;
        }
    };

    const getBadgeStyle = (it: WorshipLeaderScheduleItem) => {
        const cat = it.category || "worship_leader";
        const isMidweek = it.preacherServiceType === "midweek" || cat === "prayer_leader";
        switch (cat) {
            case "worship_leader":
                return { icon: <Users size={12} className="text-violet-600 dark:text-violet-400 shrink-0" />, badgeBg: "bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300" };
            case "preacher":
                return {
                    icon: <BookOpen size={12} className={isMidweek ? "text-blue-600 dark:text-blue-400 shrink-0" : "text-amber-600 dark:text-amber-400 shrink-0"} />,
                    badgeBg: isMidweek ? "bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300" : "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300",
                };
            case "reminder":
                return { icon: <Bell size={12} className="text-sky-600 dark:text-sky-400 shrink-0" />, badgeBg: "bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300" };
            case "ushers":
                return { icon: <UserCheck size={12} className="text-emerald-600 dark:text-emerald-400 shrink-0" />, badgeBg: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300" };
            case "childrens_teachers":
                return { icon: <GraduationCap size={12} className="text-orange-600 dark:text-orange-400 shrink-0" />, badgeBg: "bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300" };
            case "childrens_food_prep":
                return { icon: <Utensils size={12} className="text-lime-600 dark:text-lime-400 shrink-0" />, badgeBg: "bg-lime-100 dark:bg-lime-900/40 text-lime-700 dark:text-lime-300" };
            case "youth_facilitator":
                return { icon: <Flame size={12} className="text-pink-600 dark:text-pink-400 shrink-0" />, badgeBg: "bg-pink-100 dark:bg-pink-900/40 text-pink-700 dark:text-pink-300" };
            case "discipleship_teacher":
                return { icon: <HeartHandshake size={12} className="text-indigo-600 dark:text-indigo-400 shrink-0" />, badgeBg: "bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300" };
            case "prayer_leader":
                return { icon: <HandHeart size={12} className="text-purple-600 dark:text-purple-400 shrink-0" />, badgeBg: "bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300" };
            case "cleaners":
                return { icon: <Sparkle size={12} className="text-teal-600 dark:text-teal-400 shrink-0" />, badgeBg: "bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300" };
            case "dishwashers":
                return { icon: <Droplets size={12} className="text-cyan-600 dark:text-cyan-400 shrink-0" />, badgeBg: "bg-cyan-100 dark:bg-cyan-900/40 text-cyan-700 dark:text-cyan-300" };
            default:
                return { icon: <Users size={12} className="text-violet-500 shrink-0" />, badgeBg: "bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300" };
        }
    };

    // Pick next upcoming entry per unique role slot (so all active ministries appear, ordered by nearest date)
    const nextBySlot: WorshipLeaderScheduleItem[] = [];
    const seenSlots = new Set<string>();
    for (const it of mergedUpcoming) {
        const cat = it.category || "worship_leader";
        const svc = it.preacherServiceType || "sunday";
        const slotKey = ["preacher", "reminder", "ushers", "childrens_teachers"].includes(cat) ? `${cat}_${svc}` : cat;
        if (!seenSlots.has(slotKey)) {
            seenSlots.add(slotKey);
            nextBySlot.push(it);
        }
    }

    const handleCopyRoster = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (mergedUpcoming.length === 0) return;

        // Scope strictly to this week's upcoming Mid-week & Sunday ministries (within 7 days)
        const todayDate = new Date(todayStr + "T00:00:00");
        const weekEnd = new Date(todayDate);
        weekEnd.setDate(todayDate.getDate() + 7);
        const weekEndStr = `${weekEnd.getFullYear()}-${String(weekEnd.getMonth() + 1).padStart(2, "0")}-${String(weekEnd.getDate()).padStart(2, "0")}`;

        const thisWeekItems = mergedUpcoming.filter(it => it.date >= todayStr && it.date <= weekEndStr);
        const itemsToCopy = thisWeekItems.length > 0 ? thisWeekItems : nextBySlot;

        const text = formatMinistryScheduleForClipboard(itemsToCopy, {
            title: "📋 THIS WEEK'S MINISTRY SCHEDULE (MID-WEEK & SUNDAY)",
            shortDate: false,
        });
        const button = e.currentTarget;
        const success = await copyTextToClipboard(text);
        if (success) {
            if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) gsap.fromTo(button, { scale: 0.8 }, { scale: 1, duration: 0.35, ease: "back.out(3)", clearProps: "transform" });
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    };

    const openMinistryRoster = () => {
        try { sessionStorage.setItem("wf_open_ministry_roster", "1"); } catch {}
        onNavigate("schedule");
    };

    return (
        <Tile onClick={openMinistryRoster}>
            <CardHeader title="Who's serving" action="Roster" onAction={openMinistryRoster}
                rightContent={nextBySlot.length > 0 ? (
                    <button type="button" onClick={handleCopyRoster} aria-label="Copy this week's ministry schedule"
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700/50">
                        {copied ? <Check size={18} className="text-emerald-500" /> : <Copy size={18} />}
                    </button>
                ) : null}
            />
            <div className="px-5 py-1">
                {nextBySlot.length === 0 ? (
                    <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">No upcoming ministry schedules</p>
                ) : (
                    <ul className="divide-y divide-gray-100 dark:divide-gray-700/60">
                        {nextBySlot.map(it => {
                            const style = getBadgeStyle(it);
                            return (
                                <li key={it.id} className="py-3">
                                    <div className="flex items-center justify-between gap-3">
                                        <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-semibold ${style.badgeBg}`}>
                                            {style.icon}{getRoleLabel(it)}
                                        </span>
                                        <span className="text-xs shrink-0 text-gray-500 dark:text-gray-400">{formatDateBadge(it.date)}</span>
                                    </div>
                                    <p className="mt-1.5 text-sm font-semibold text-gray-900 dark:text-white">
                                        {it.assignedMembers?.length ? it.assignedMembers.join(", ") : it.worshipLeader}
                                        {it.fromCalendar && <span className="ml-2 text-xs text-emerald-700 dark:text-emerald-300">Calendar</span>}
                                        {it.isGuestSpeaker && <span className="ml-2 text-xs text-amber-700 dark:text-amber-300">Guest</span>}
                                    </p>
                                    {(it.category || "worship_leader") === "worship_leader" && !!it.backupSingers?.length && (
                                        <p className="text-xs text-gray-500 dark:text-gray-400">Backups: {it.backupSingers.join(", ")}</p>
                                    )}
                                    {(it.sermonTitle || it.topicSharing) && (
                                        <p className="text-xs italic text-gray-500 dark:text-gray-400">"{it.sermonTitle || it.topicSharing}"</p>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </Tile>
    );
}

// ── Main AdminDashboard ───────────────────────────────────────────────────────
export default function AdminDashboard({
    userName, userEmail, userId = "", userPhoto, songs, members, schedules, notes, onNavigate,
    broadcasts: broadcastsProp, pendingUsers: pendingUsersProp, loadingExtra = false,
    canAddSong, canWriteSchedule, canAddMember, userRole = "admin",
    onOpenLineup, lineupTrackCount = 0, isLineupOpen = false, isLibraryOpen = false,
    isAdmin = false,
}: Props) {
    const broadcasts = broadcastsProp ?? [];
    const pendingUsers = pendingUsersProp ?? [];
    const canAdd = canAddSong ?? false, canSched = canWriteSchedule ?? false, canMember = canAddMember ?? false;
    const today = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }, []);

    const upcomingEvents = useMemo(() =>
        schedules.filter(s => { try { return new Date(s.date + "T00:00:00") >= today; } catch { return false; } })
            .sort((a, b) => a.date.localeCompare(b.date))
        , [schedules, today]);

    const totalEvents = schedules.length;
    const songsUsed = useMemo(() => {
        const ids = new Set<string>();
        schedules.forEach(s => { if (s.songLineup?.solemn) ids.add(s.songLineup.solemn); if (s.songLineup?.joyful) ids.add(s.songLineup.joyful); });
        return ids.size;
    }, [schedules]);
    const isDismissed = (n: Note) => (n.reactions?.nevermind?.length ?? 0) > 0;
    const openBugs = notes.filter(n => n.type === "bug" && !n.resolved && !isDismissed(n)).length;
    const openFeqs = notes.filter(n => n.type === "feature" && !n.resolved && !isDismissed(n)).length;

    const [roleBadgeExpanded, setRoleBadgeExpanded] = useState(false);
    const roleBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const toggleRoleBadge = () => {
        if (roleBadgeTimerRef.current) clearTimeout(roleBadgeTimerRef.current);
        if (!roleBadgeExpanded) roleBadgeTimerRef.current = setTimeout(() => setRoleBadgeExpanded(false), 4000);
        setRoleBadgeExpanded(!roleBadgeExpanded);
    };

    const resolvedNotes = notes.filter(n => n.resolved).length;
    const totalNotes = notes.length;
    // Only events literally named "Sunday Service" or "Midweek Service" require a worship leader.
    // serviceType is always "sunday"/"midweek" even for custom events (form default), so we can't use it.
    const isServiceEvent = (e: Schedule) => ["sunday service", "midweek service"].includes((e.eventName ?? "").toLowerCase());
    const coverageIssues = upcomingEvents.filter(e => isServiceEvent(e) && !e.worshipLeader).length;
    const recentSongs = [...songs].filter(s => s.created_at)
        .sort((a, b) => { try { return new Date(b.created_at!).getTime() - new Date(a.created_at!).getTime(); } catch { return 0; } })
        .slice(0, 5);

    const roleGroups = useMemo(() => {
        const g: Record<string, number> = {};
        members.forEach(m => { const r = m.roles?.[0] || "Member"; g[r] = (g[r] ?? 0) + 1; });
        return Object.entries(g).sort((a, b) => b[1] - a[1]);
    }, [members]);

    const rootRef = useRef<HTMLDivElement>(null);
    useMotion(() => { gsap.from(rootRef.current, { opacity: 0, duration: 0.35, clearProps: "opacity" }); }, []);

    const myMember = useMemo(() => members.find(m => m.email?.toLowerCase().trim() === userEmail?.toLowerCase().trim()), [members, userEmail]);
    const myMemberId = myMember?.id ?? null;
    const first = userName.split(" ")[0] || "Admin";
    const nextEvent = upcomingEvents[0] ?? null;

    // ── What's New tile: always pick the latest active whats_new broadcast ─────
    // This replaces the old static /release-notes.json fetch so the tile updates
    // immediately every time a new broadcast is posted from Admin Panel.
    const latestBroadcast = useMemo(() => {
        const active = (broadcasts ?? [])
            // Only what this person should see now: not scheduled for later, ended, or meant for others
            .filter((b: any) => b.type === "whats_new" && broadcastStatus(b) === "live"
                && (!b.targetEmails || b.targetEmails.includes("__all__") || b.targetEmails.includes(userEmail)))
            .sort((a: any, b: any) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime());
        return active[0] ?? null;
    }, [broadcasts, userEmail]);

    const formatBroadcastDate = (iso: string) => {
        try {
            const d = new Date(iso);
            if (!iso || isNaN(d.getTime())) return "Recently";
            const mm = String(d.getMonth() + 1).padStart(2, "0");
            const dd = String(d.getDate()).padStart(2, "0");
            const yy = String(d.getFullYear()).slice(2);
            let h = d.getHours(); const ampm = h >= 12 ? "PM" : "AM";
            h = h % 12 || 12;
            const min = String(d.getMinutes()).padStart(2, "0");
            return `${mm}-${dd}-${yy} | ${h}:${min} ${ampm}`;
        } catch { return "Recently"; }
    };

    // ── Birthday detection ─────────────────────────────────────────────────────
    // Memoized so it only recomputes when the date actually changes (not on every render)
    const todayMMDD = useMemo(() =>
        `${String(new Date().getMonth() + 1).padStart(2, "0")}-${String(new Date().getDate()).padStart(2, "0")}`,
        [] // stable for the lifetime of this component mount (one session = one day)
    );
    const celebrants: Member[] = useMemo(
        () => members.filter(m => m.birthdate?.slice(5) === todayMMDD),
        [members, todayMMDD]
    );

    // Stable string key for dep array — avoids creating new array/string on every render
    const celebrantKey = useMemo(() => celebrants.map(c => c.id).join(","), [celebrants]);

    // Module-level cache so getDocs is only called ONCE per app session, not on every remount.
    // Cleared automatically when the page reloads.
    const [celebrantRoles, setCelebrantRoles] = useState<Record<string, string>>({});
    useEffect(() => {
        if (celebrants.length === 0) return;
        // Use module-level cache to avoid re-fetching approved_users on every remount
        if (_approvedRolesCache) {
            const resolved: Record<string, string> = {};
            celebrants.forEach(m => {
                const role = _approvedRolesCache![m.email?.toLowerCase() ?? ""];
                if (role) resolved[m.id] = role;
            });
            setCelebrantRoles(resolved);
            return;
        }
        getDocs(collection(db, "approved_users"))
            .then(snap => {
                const roleMap: Record<string, string> = {};
                snap.forEach(d => {
                    const data = d.data();
                    if (data.email && data.role) roleMap[String(data.email).toLowerCase()] = data.role;
                });
                _approvedRolesCache = roleMap; // cache for this session
                const resolved: Record<string, string> = {};
                celebrants.forEach(m => {
                    const role = roleMap[m.email?.toLowerCase() ?? ""];
                    if (role) resolved[m.id] = role;
                });
                setCelebrantRoles(resolved);
            })
            .catch(() => {});
    }, [celebrantKey]); // stable dep — only re-runs when celebrant IDs actually change

    // Ref for scrolling to birthday cards section
    const birthdayRef = useRef<HTMLDivElement>(null);

    // Modal: auto-open ONCE per birthday day, but ONLY if the user hasn't already
    // sent a greeting to every celebrant. Both keys live in localStorage so they
    // survive app restarts AND mobile tab-discard events (sessionStorage is wiped
    // by iOS/Android whenever the OS kills the browser tab to free memory).
    const [birthdayModalOpen, setBirthdayModalOpen] = useState(() => false);
    useEffect(() => {
        if (celebrants.length === 0 || !userId) return;
        const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

        // Check if the user has greeted ALL celebrants today
        const allGreeted = celebrants.every(c =>
            localStorage.getItem(`wf_bday_sent_${userId}_${c.id}_${today}`) === "1"
        );
        if (allGreeted) return; // already greeted everyone — never open

        // Only pop once per calendar day (prevent re-open when switching views).
        // Using localStorage (not sessionStorage) so it survives mobile tab-discard.
        const shownKey = `wf_bday_modal_shown_${userId}_${today}`;
        if (!localStorage.getItem(shownKey)) {
            setBirthdayModalOpen(true);
            try { localStorage.setItem(shownKey, "1"); } catch { /* quota — ignore */ }
        }
    }, [celebrants.length, userId]);


    return (
        <div ref={rootRef} className="space-y-5 p-0">
            {/* ── Greeting ────────────────────────────────────────────────── */}
            <div className="flex items-end justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                        {new Date().toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}
                    </p>
                    <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white">{greeting()}, {first}</h1>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    {(() => {
                        const ri = ROLE_ICON[userRole] ?? ROLE_ICON.admin;
                        const rs = ROLE_STYLE[userRole] ?? ROLE_STYLE.admin;
                        return (
                            <button type="button" onClick={toggleRoleBadge} aria-label={`Your role: ${rs.label}`}
                                className={`sm:hidden min-w-[44px] min-h-[44px] px-3 flex items-center justify-center gap-1.5 rounded-xl border border-gray-200 dark:border-gray-700 ${rs.text}`}>
                                <ri.Icon size={16} />
                                {roleBadgeExpanded && <span className="text-xs font-semibold">{rs.label}</span>}
                            </button>
                        );
                    })()}
                    <button type="button" onClick={() => onNavigate(isAdmin ? "admin" : "schedule")}
                        className="min-h-[44px] px-3 flex items-center gap-1.5 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/40">
                        {isAdmin ? <><Shield size={15} /> Admin</> : <><Calendar size={15} /> Calendar</>}
                    </button>
                </div>
            </div>

            {isAdmin && !loadingExtra && pendingUsers.length > 0 && (
                <button type="button" onClick={() => onNavigate("admin")}
                    className="w-full min-h-[56px] px-4 flex items-center gap-3 rounded-2xl text-left text-sm font-semibold bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300">
                    <UserPlus size={18} />
                    <span className="flex-1">{pendingUsers.length} new {pendingUsers.length === 1 ? "member" : "members"} waiting for approval</span>
                    <ChevronRight size={16} />
                </button>
            )}

            {/* ── Birthday Banner — static, informational only ─────────── */}
            {celebrants.length > 0 && (
                <BirthdayBanner
                    celebrants={celebrants}
                />
            )}

            {/* ── Birthday Modal ──────────────────────────────────────────── */}
            <style>{`
              .scrollbar-hide::-webkit-scrollbar { display: none; }
              .scrollbar-hide { -ms-overflow-style: none; scrollbar-width: none; }
              @keyframes bdBackdropIn {
                from { opacity: 0; }
                to   { opacity: 1; }
              }
              @keyframes bdModalIn {
                from { opacity: 0; transform: scale(0.93) translateY(10px); }
                to   { opacity: 1; transform: scale(1) translateY(0); }
              }
              .bd-backdrop { animation: bdBackdropIn 0.2s ease both; }
              .bd-modal-in { animation: bdModalIn 0.25s cubic-bezier(0.175,0.885,0.32,1.275) both; }
            `}</style>
            {birthdayModalOpen && celebrants.length > 0 && (
                <div
                    className="bd-backdrop fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
                    style={{ background: "rgba(0,0,0,0.72)", backdropFilter: "blur(8px)" }}
                >
                    {/* Outer wrapper: relative so close btn can be absolute */}
                    <div
                        className="bd-modal-in relative w-full max-w-[370px]"
                        onClick={e => e.stopPropagation()}
                    >
                        {/* Close button — sits on the picture, stays put while the cards scroll */}
                        <button
                            onClick={() => setBirthdayModalOpen(false)}
                            className="absolute top-2.5 right-2.5 z-30 w-10 h-10 flex items-center justify-center rounded-full bg-black/40 hover:bg-black/60 text-white transition-colors"
                            aria-label="Close birthday card"
                        >
                            <X size={18} />
                        </button>

                        {/* Scrollable card area — no negative margin */}
                        <div
                            className="max-h-[88dvh] overflow-y-auto no-scrollbar rounded-[26px] flex flex-col gap-3"
                        >
                            {celebrants.map(m => {
                                const myMember = members.find(mb =>
                                    mb.email?.trim().toLowerCase() === userEmail?.trim().toLowerCase()
                                );
                                return (
                                    <BirthdayCard
                                        key={m.id}
                                        member={m}
                                        currentUserId={userId ?? ""}
                                        currentUserName={userName}
                                        currentUserEmail={userEmail}
                                        currentUserPhoto={myMember?.photo || userPhoto}
                                        celebrantRole={celebrantRoles[m.id]}
                                        onGreetingSent={(memberId) => {
                                            if (!userId) return;
                                            const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
                                            try { localStorage.setItem(`wf_bday_sent_${userId}_${memberId}_${today}`, "1"); } catch { /* noop */ }
                                            const allDone = celebrants.every(c =>
                                                localStorage.getItem(`wf_bday_sent_${userId}_${c.id}_${today}`) === "1"
                                            );
                                            if (allDone) setBirthdayModalOpen(false);
                                        }}
                                    />
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* ── Main section: service first, then numbers and extras ── */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                <div className="min-w-0 flex flex-col gap-5">
                    <NextServiceCard ev={nextEvent} songs={songs} members={members} myMemberId={myMemberId}
                        onDetails={() => onNavigate("schedule")}
                        onPlayLineup={onOpenLineup && lineupTrackCount > 0 ? onOpenLineup : undefined}
                        lineupDisabled={isLineupOpen || isLibraryOpen}
                        lineupTitle={isLineupOpen ? "Now Playing" : isLibraryOpen ? "Close Library Player first" : "Lineup Available"} />
                    <StatStrip stats={[
                        { label: "Songs", icon: <Music size={18} />, tone: "bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-300", value: songs.length, sub: `${songsUsed} in services`, onClick: () => onNavigate("songs") },
                        { label: "Members", icon: <Users size={18} />, tone: "bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300", value: members.length, sub: `${members.length} registered`, onClick: () => onNavigate("members") },
                        { label: "Events", icon: <Calendar size={18} />, tone: "bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300", value: totalEvents, sub: `${upcomingEvents.length} upcoming`, onClick: () => onNavigate("schedule") },
                        { label: "Issues", icon: <AlertCircle size={18} />, tone: "bg-pink-100 dark:bg-pink-900/40 text-pink-700 dark:text-pink-300", value: openBugs + openFeqs, sub: `${openBugs} bugs · ${openFeqs} req` },
                    ]} />
                    {SHOW_MINISTRY_HUB && <MyTasksCard userName={userName} userEmail={userEmail} members={members} onNavigate={onNavigate} />}
                    <TabbedCard labels={["Events", "Songs", "Team", "News"]}>
                {/* Upcoming Events — current + next month, including birthdays */}
                {(() => {
                    const now = new Date(); now.setHours(0,0,0,0);
                    const endOfNextMonth = new Date(now.getFullYear(), now.getMonth() + 2, 0); // last day of next month

                    // Schedule events in window
                    const windowEvents = schedules
                        .filter(s => { try { const d = new Date(s.date + "T00:00:00"); return d >= now && d <= endOfNextMonth; } catch { return false; } })
                        .sort((a, b) => a.date.localeCompare(b.date))
                        .map(s => ({ id: s.id, date: s.date, label: s.eventName ?? "Event", sub: isServiceEvent(s) ? (s.worshipLeader?.name ? `Leader: ${s.worshipLeader.name}` : "No leader") : ((s as any).created_by_name ? `By: ${(s as any).created_by_name.split(" ")[0]}` : "Custom event"), kind: "event" as const }));

                    // Birthdays in current + next month window
                    const bdayItems = members
                        .filter(m => m.birthdate && m.birthdate.length >= 5)
                        .flatMap(m => {
                            const mmdd = m.birthdate!.slice(5); // "MM-DD"
                            const years = now.getMonth() === 11 ? [now.getFullYear(), now.getFullYear() + 1] : [now.getFullYear()];
                            return years.map(yr => {
                                const iso = `${yr}-${mmdd}`;
                                try {
                                    const d = new Date(iso + "T00:00:00");
                                    if (d >= now && d <= endOfNextMonth) return { id: `bday-${m.id}-${yr}`, date: iso, label: `🎂 ${m.name?.split(" ")[0]}'s Birthday`, sub: m.name ?? "", kind: "birthday" as const };
                                } catch {}
                                return null;
                            }).filter(Boolean);
                        });

                    const merged = [...windowEvents, ...(bdayItems as any[])]
                        .sort((a, b) => a.date.localeCompare(b.date));

                    const first5 = merged.slice(0, 5);
                    const overflow = merged.slice(5);

                    return (
                        <Tile>
                            <CardHeader title="Upcoming Events" action="Full calendar" onAction={() => onNavigate("schedule")} />
                            <div className="divide-y divide-gray-100 dark:divide-gray-700/60 flex-1">
                                {first5.length === 0 ? (
                                    <div className="flex items-center gap-3 px-5 py-4"><Calendar size={16} className="text-gray-300" /><p className="text-sm text-gray-500 dark:text-gray-400">Nothing this month or next</p></div>
                                ) : first5.map((ev, i) => {
                                    const d = new Date(ev.date + "T00:00:00");
                                    const isBday = ev.kind === "birthday";
                                    return (
                                        <div key={ev.id} className={`flex items-center gap-3 px-5 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors ${i === 0 ? "bg-indigo-50/50 dark:bg-indigo-900/10" : ""}`}>
                                            <div className={`flex flex-col items-center justify-center w-11 h-11 rounded-xl shrink-0 ${isBday ? "bg-pink-500 text-white" : i === 0 ? "bg-indigo-600 text-white" : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300"}`}>
                                                <p className="text-xs font-semibold leading-none mb-0.5">{d.toLocaleDateString("en", { month: "short" })}</p>
                                                <p className="text-sm font-black leading-none">{d.getDate()}</p>
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-semibold text-gray-900 dark:text-white break-words">{ev.label}</p>
                                                <p className="text-sm text-gray-500 dark:text-gray-400 break-words">{ev.sub}</p>
                                            </div>
                                            <span className={`text-sm font-semibold shrink-0 ${i === 0 ? "text-indigo-600 dark:text-indigo-400" : "text-gray-500 dark:text-gray-400"}`}>{daysUntil(ev.date)}</span>
                                        </div>
                                    );
                                })}
                            </div>
                            {overflow.length > 0 && (
                                <div className="px-5 py-3 border-t border-gray-100 dark:border-gray-700/60">
                                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">+{overflow.length} more</p>
                                    <div className="flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" }}>
                                        {overflow.map(ev => {
                                            const d = new Date(ev.date + "T00:00:00");
                                            const isBday = ev.kind === "birthday";
                                            return (
                                                <div key={ev.id} className={`shrink-0 flex flex-col items-center px-3 py-2 rounded-xl border text-center min-w-[68px] ${isBday ? "bg-pink-500/10 border-pink-400/30" : "bg-indigo-50 dark:bg-indigo-900/20 border-indigo-100 dark:border-indigo-800/30"}`}>
                                                    <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">{d.toLocaleDateString("en", { month: "short" })}</p>
                                                    <p className={`text-base font-black leading-tight ${isBday ? "text-pink-500" : "text-indigo-600 dark:text-indigo-400"}`}>{d.getDate()}</p>
                                                    <p className="text-xs text-gray-500 dark:text-gray-400 truncate max-w-[60px]">{ev.label.replace("🎂 ", "").split("'")[0]}</p>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </Tile>
                    );
                })()}


                {/* Recently Added Songs */}
                <Tile onClick={() => onNavigate("songs")}>
                    <CardHeader title="Recently Added Songs" action="Library" onAction={() => onNavigate("songs")} />
                    {recentSongs.length === 0 ? (
                        <div className="flex flex-col items-center py-10 gap-3">
                            <BookOpen size={24} className="text-indigo-300 opacity-50" />
                            <p className="text-sm text-gray-500 dark:text-gray-400">No songs yet</p>
                        </div>
                    ) : (
                        <div className="flex-1 divide-y divide-gray-100 dark:divide-gray-700/60">
                            {recentSongs.map(s => (
                                <div key={s.id} className="flex items-center gap-3 px-5 py-3.5 hover:bg-gray-50 dark:hover:bg-gray-700/20 transition-colors">
                                    <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-900/40 flex items-center justify-center shrink-0">
                                        <Music size={14} className="text-indigo-600 dark:text-indigo-400" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-semibold text-gray-900 dark:text-white break-words">{s.title}</p>
                                        <p className="text-sm text-gray-500 dark:text-gray-400 truncate mt-0.5">{s.artist}</p>
                                    </div>
                                    {s.created_at && <p className="text-sm text-gray-500 dark:text-gray-400 shrink-0 font-medium">{relDate(s.created_at)}</p>}
                                </div>
                            ))}
                        </div>
                    )}
                    <div className="px-5 py-3 border-t border-gray-100 dark:border-gray-700/60">
                        <p className={`text-xs ${MUTED}`}>{songs.length} songs · {songsUsed} used in services</p>
                    </div>
                </Tile>

                {/* Team by Role */}
                <Tile onClick={() => onNavigate("members")}>
                    <CardHeader title="Team by Role" action="All members" onAction={() => onNavigate("members")} />
                    <div className="flex-1 overflow-y-auto scrollbar-hide px-5 py-5 space-y-4">
                        {roleGroups.length === 0 ? (
                            <p className="text-sm text-gray-500 dark:text-gray-400">No members yet</p>
                        ) : roleGroups.slice(0, 5).map(([role, count]) => (
                            <div key={role}>
                                <div className="flex justify-between items-center mb-2">
                                    <span className="text-sm font-medium text-gray-700 dark:text-gray-300 truncate tracking-tight">{role}</span>
                                    <span className="text-sm font-black text-gray-900 dark:text-white shrink-0 ml-2 tabular-nums">{count}</span>
                                </div>
                                <div className="h-1.5 bg-gray-100 dark:bg-gray-700/80 rounded-full overflow-hidden">
                                    <div className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 rounded-full transition-all duration-500"
                                        style={{ width: members.length > 0 ? `${Math.round(count / members.length * 100)}%` : "0%" }} />
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="px-5 py-3 border-t border-gray-100 dark:border-gray-700/60">
                        <p className={`text-xs ${MUTED}`}>{members.length} total team members</p>
                    </div>
                </Tile>

                {/* What's New */}
                <Tile>
                    <CardHeader title={latestBroadcast?.title ?? "What's New in WorshipFlow"} action="Manage" onAction={() => onNavigate("admin")} />
                    <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5">
                        {loadingExtra ? (
                            <div className="animate-pulse space-y-3 pt-1">
                                <div className="h-3 w-24 bg-gray-200 dark:bg-gray-700 rounded" />
                                <div className="h-3 w-full bg-gray-200 dark:bg-gray-700 rounded" />
                                <div className="h-3 w-5/6 bg-gray-200 dark:bg-gray-700 rounded" />
                                <div className="space-y-2 pt-2">
                                    {[1,2,3].map(i => (
                                        <div key={i} className="flex items-start gap-2">
                                            <div className="w-2 h-2 rounded-full bg-gray-200 dark:bg-gray-700 mt-1.5 shrink-0" />
                                            <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded flex-1" />
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : latestBroadcast ? (
                            <>
                                {latestBroadcast.createdAt && (
                                    <span className="text-sm text-gray-500 dark:text-gray-400 font-medium block mb-2">Updated {formatBroadcastDate(latestBroadcast.createdAt)}</span>
                                )}
                                <p className={`text-sm mb-3 ${MUTED}`}>{latestBroadcast.message}</p>
                                <ul className="space-y-2.5">
                                    {(latestBroadcast.bulletPoints ?? []).filter(Boolean).map((h: string, i: number) => (
                                        <li key={i} className="flex items-start gap-2.5 text-sm text-gray-700 dark:text-gray-200">
                                            <span className="w-2 h-2 rounded-full bg-amber-400 mt-1.5 shrink-0" />
                                            {h}
                                        </li>
                                    ))}
                                </ul>
                            </>
                        ) : (
                            <div className="flex items-center gap-2 text-gray-500 dark:text-gray-400 text-sm py-2">
                                <Megaphone size={16} className="opacity-40" /> No announcements yet
                            </div>
                        )}
                    </div>
                </Tile>
                    </TabbedCard>
                </div>
                <div className="min-w-0 flex flex-col gap-5">
                    <MinistryScheduleCard onNavigate={onNavigate} schedules={schedules} />
                    <VerseOfTheDay userId={userId} userName={userName.split(" ")[0] || userName} userPhoto="" compact />
                    <TopListenersCard currentUserId={userId} />
                </div>
            </div>

        </div>
    );
}

