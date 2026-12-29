import { authFetch } from "./authFetch";
import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "./AuthContext";
import { useTheme } from "./ThemeContext";
import { UserPlus, Trash2, Shield, Users, Loader2, Check, X, Clock, UserCheck, Pencil, ShieldCheck, ShieldAlert, Megaphone, Plus, ToggleLeft, ToggleRight, ChevronDown, ChevronUp, Eye, Sparkles, User, Guitar, Mic2, ClipboardList, Sliders, Wrench, ThumbsUp, FlaskConical, Mail, Activity, Wifi, WifiOff, Timer, RefreshCw, SquareKanban, Palette, CheckCircle2, Ticket } from "lucide-react";
import AutoTextarea from "./AutoTextarea";
import DateTimePicker from "./DateTimePicker";

interface ApprovedUser {
    email: string;
    role: string;
    approvedAt: string;
}

interface PendingUser {
    email: string;
    name: string;
    photo: string;
    requestedAt: string;
}

const ROLE_OPTIONS = [
    { value: "member", label: "Member", color: "text-gray-500 dark:text-gray-400", bg: "bg-gray-100 dark:bg-gray-700", icon: <User size={12} /> },
    { value: "musician", label: "Musician", color: "text-purple-600 dark:text-purple-400", bg: "bg-purple-50 dark:bg-purple-900/20", icon: <Guitar size={12} /> },
    { value: "leader", label: "Worship Leader", color: "text-indigo-500 dark:text-indigo-400", bg: "bg-indigo-50 dark:bg-indigo-900/30", icon: <Mic2 size={12} /> },
    { value: "planning_lead", label: "Planning Lead", color: "text-rose-600 dark:text-rose-400", bg: "bg-rose-50 dark:bg-rose-900/20", icon: <ClipboardList size={12} /> },
    { value: "audio_tech", label: "Audio / Tech", color: "text-teal-600 dark:text-teal-400", bg: "bg-teal-50 dark:bg-teal-900/20", icon: <Sliders size={12} /> },
    { value: "admin", label: "Admin", color: "text-amber-600 dark:text-amber-400", bg: "bg-amber-50 dark:bg-amber-900/20", icon: <Shield size={12} /> },
    { value: "qa_specialist", label: "QA Specialist", color: "text-fuchsia-600 dark:text-fuchsia-400", bg: "bg-fuchsia-50 dark:bg-fuchsia-900/20", icon: <FlaskConical size={12} /> },
    { value: "guest", label: "Guest", color: "text-emerald-600 dark:text-emerald-400", bg: "bg-emerald-50 dark:bg-emerald-900/20", icon: <User size={12} /> },
];

function RoleBadge({ role }: { role: string }) {
    const opt = ROLE_OPTIONS.find(r => r.value === role) ?? ROLE_OPTIONS[0];
    return (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${opt.bg} ${opt.color}`}>
            {opt.icon} {opt.label}
        </span>
    );
}

// ── Clickable Last Login row — tap to reveal last active section ──────────────
function LastLoginRow({ u, loginDate, opt, viewInfo }: {
    key?: any;
    u: any;
    loginDate: Date | null;
    opt: (typeof ROLE_OPTIONS)[number];
    viewInfo: { label: string | any; icon: string };
}) {
    const [expanded, setExpanded] = useState(false);
    return (
        <li
            className="divide-y divide-gray-50 dark:divide-gray-700/50 cursor-pointer"
            onClick={() => setExpanded(e => !e)}
        >
            {/* Main row */}
            <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
                <div className="relative shrink-0">
                    {u.photo
                        ? <img src={u.photo} alt={u.name} className="w-8 h-8 rounded-full object-cover" />
                        : <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/40 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-bold text-xs">{(u.name || u.email || "?")[0].toUpperCase()}</div>
                    }
                    {/* Grey dot — always offline in this list */}
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-gray-800 bg-gray-300 dark:bg-gray-600" />
                </div>
                <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{u.name || u.email}</p>
                    <span className={`inline-flex items-center gap-0.5 text-[10px] font-semibold ${opt.color}`}>{opt.icon} {opt.label}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                        <p className="text-xs font-medium text-gray-700 dark:text-gray-300">
                            {loginDate ? loginDate.toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit" }) : "—"}
                        </p>
                        {loginDate && (
                            <p className="text-[10px] text-gray-400">{loginDate.toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })}</p>
                        )}
                    </div>
                    {/* Expand chevron */}
                    <span className="text-gray-300 dark:text-gray-600 transition-transform" style={{ transform: expanded ? "rotate(180deg)" : "rotate(0deg)" }}>
                        <ChevronDown size={14} />
                    </span>
                </div>
            </div>

            {/* Expanded: last action */}
            {expanded && (
                <div className="px-4 py-2.5 bg-gray-50 dark:bg-gray-700/30 flex items-center gap-3">
                    <span className="text-lg">{viewInfo.icon}</span>
                    <div>
                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Last active section</p>
                        <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">{viewInfo.label}</p>
                    </div>
                </div>
            )}
        </li>
    );
}

function fmtBirthdate(ymd: string): string {
    if (!ymd) return "";
    const MONTHS = ["January","February","March","April","May","June",
                    "July","August","September","October","November","December"];
    const [y, m, d] = ymd.split("-").map(Number);
    return `${MONTHS[m-1]} ${d}, ${y}`;
}

function BirthdayTab({ members }: { members: any[] }) {
    const withBday    = members.filter(m => m.birthdate);
    const withoutBday = members.filter(m => !m.birthdate);
    return (
        <div className="space-y-5">
            {/* Stats */}
            <div className="grid grid-cols-2 gap-3">
                <div className="bg-pink-50 dark:bg-pink-900/20 border border-pink-200 dark:border-pink-800/40 rounded-2xl px-4 py-3 text-center">
                    <p className="text-2xl font-bold text-pink-600 dark:text-pink-400">{withBday.length}</p>
                    <p className="text-xs text-pink-500 dark:text-pink-400 mt-0.5">Submitted birthdays</p>
                </div>
                <div className="bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl px-4 py-3 text-center">
                    <p className="text-2xl font-bold text-gray-500 dark:text-gray-400">{withoutBday.length}</p>
                    <p className="text-xs text-gray-400 mt-0.5">Pending submission</p>
                </div>
            </div>

            {/* Submitted */}
            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">🎂 Birthday Submissions</h3>
                    <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-700 px-2 py-0.5 rounded-full">{withBday.length}</span>
                </div>
                {withBday.length === 0 ? (
                    <p className="text-center py-8 text-sm text-gray-400">No birthdays submitted yet.</p>
                ) : (
                    <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                        {withBday.map(m => (
                            <li key={m.id} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
                                {m.photo
                                    ? <img src={m.photo} alt={m.name} className="w-9 h-9 rounded-full object-cover shrink-0 ring-2 ring-pink-300 dark:ring-pink-700" />
                                    : <div className="w-9 h-9 rounded-full bg-pink-100 dark:bg-pink-900/40 flex items-center justify-center text-pink-600 dark:text-pink-400 font-bold text-sm shrink-0">{(m.name||"?")[0].toUpperCase()}</div>
                                }
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{m.name}</p>
                                    <p className="text-xs text-gray-400 truncate">{m.email}</p>
                                </div>
                                <div className="text-right shrink-0">
                                    <p className="text-sm font-semibold text-pink-600 dark:text-pink-400">{fmtBirthdate(m.birthdate)}</p>
                                    {m.updated_at && <p className="text-[10px] text-gray-400">Saved {new Date(m.updated_at).toLocaleDateString("en", { month:"short", day:"numeric", year:"numeric" })}</p>}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {/* Pending */}
            {withoutBday.length > 0 && (
                <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                    <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700">
                        <h3 className="text-sm font-semibold text-gray-500 dark:text-gray-400">⏳ Awaiting Birthday</h3>
                    </div>
                    <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                        {withoutBday.map(m => (
                            <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                                {m.photo
                                    ? <img src={m.photo} alt={m.name} className="w-7 h-7 rounded-full object-cover shrink-0 opacity-60" />
                                    : <div className="w-7 h-7 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-gray-400 font-bold text-xs shrink-0">{(m.name||"?")[0].toUpperCase()}</div>
                                }
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm text-gray-600 dark:text-gray-400 truncate">{m.name}</p>
                                    <p className="text-xs text-gray-400 truncate">{m.email}</p>
                                </div>
                                <span className="text-[10px] text-amber-500 bg-amber-50 dark:bg-amber-900/20 px-2 py-0.5 rounded-full font-semibold">Pending</span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}

// ── PokeButton — admin-only fun button to poke an online user ─────────────────
function PokeButton({ targetUserId, targetName, senderId, senderName, senderPhoto }: {
    targetUserId: string;
    targetName: string;
    senderId: string;
    senderName: string;
    senderPhoto: string;
}) {
    const [state, setState] = useState<"idle" | "composing" | "sending" | "sent" | "error">("idle");
    const [message, setMessage] = useState("");
    const popoverRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const QUICK_MSGS = [
        "👉 Poke! Are you there?",
        "🙃 Wake up!",
        "⚡ Please check the app!",
        "🎵 We're about to start!",
        "🙏 We need you now!",
    ];

    // Modal only closes via ✕ or Cancel — no Escape, no click-outside

    // Focus input when popover opens
    useEffect(() => {
        if (state === "composing") setTimeout(() => inputRef.current?.focus(), 50);
    }, [state]);

    const openCompose = () => {
        if (state === "sent") return;
        setMessage("👉 Hey, are you there?");
        setState("composing");
    };

    const sendPoke = async () => {
        if (state === "sending") return;
        setState("sending");
        try {
            const res = await fetch("/api/poke", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    fromId: senderId,
                    fromName: senderName,
                    fromPhoto: senderPhoto,
                    toUserId: targetUserId,
                    toName: targetName,
                    message: message.trim() || "👉 Hey, are you there?",
                }),
            });
            setState(res.ok ? "sent" : "error");
            setTimeout(() => setState("idle"), res.ok ? 3000 : 2000);
        } catch {
            setState("error");
            setTimeout(() => setState("idle"), 2000);
        }
    };

    if (state === "sent") return (
        <span className="text-[11px] font-bold text-emerald-500 animate-pulse px-1 shrink-0">✓ Poked!</span>
    );
    if (state === "error") return (
        <span className="text-[11px] font-bold text-rose-500 px-1 shrink-0">Failed</span>
    );

    return (
        <div className="relative shrink-0">
            {/* Poke trigger button */}
            <button
                onClick={openCompose}
                className="flex items-center gap-1 px-2.5 py-1 rounded-full border border-amber-300 dark:border-amber-600 bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 text-[11px] font-bold hover:bg-amber-100 dark:hover:bg-amber-900/40 active:scale-95 transition-all"
                title={`Poke ${targetName}`}
            >
                👉 Poke
            </button>

            {/* Compose modal — fixed so it's never clipped by parent overflow */}
            {state === "composing" && (
                <div className="fixed inset-0 z-[700] flex items-center justify-center bg-black/40 backdrop-blur-sm px-4" ref={popoverRef}>
                    <div
                        className="w-full max-w-sm bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-2xl shadow-2xl p-4 space-y-3"
                        onClick={e => e.stopPropagation()}
                    >
                        {/* Header */}
                        <div className="flex items-center justify-between">
                            <p className="text-sm font-bold text-gray-800 dark:text-white">
                                👉 Poke <span className="text-amber-500">{targetName}</span>
                            </p>
                            <button
                                onClick={() => setState("idle")}
                                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors p-1"
                            >
                                <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>
                            </button>
                        </div>

                        {/* Quick-pick messages */}
                        <div className="flex flex-wrap gap-1.5">
                            {QUICK_MSGS.map(q => (
                                <button
                                    key={q}
                                    onClick={() => setMessage(q)}
                                    className={`text-[11px] px-2.5 py-1 rounded-full border transition-all ${message === q
                                        ? "bg-amber-500 text-white border-amber-500"
                                        : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:border-amber-400"
                                    }`}
                                >
                                    {q}
                                </button>
                            ))}
                        </div>

                        {/* Custom message input */}
                        <input
                            ref={inputRef}
                            value={message}
                            onChange={e => setMessage(e.target.value)}
                            onKeyDown={e => { if (e.key === "Enter") sendPoke(); }}
                            placeholder="Or type your own message..."
                            maxLength={120}
                            className="w-full text-sm px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-gray-200 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />

                        {/* Actions */}
                        <div className="flex gap-2">
                            <button
                                onClick={() => setState("idle")}
                                className="flex-1 py-2 text-sm text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors rounded-xl border border-gray-200 dark:border-gray-600"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={sendPoke}
                                disabled={!message.trim() || state === "sending"}
                                className="flex-[2] py-2 text-sm font-bold rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-white hover:from-amber-500 hover:to-orange-600 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
                            >
                                {state === "sending" ? <Loader2 size={14} className="animate-spin" /> : "Send 👉"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

// ── PokeAll — blast a poke to every online user at once ─────────────────────
function PokeAll({ onlineUsers, senderId, senderName, senderPhoto }: {
    onlineUsers: any[];
    senderId: string;
    senderName: string;
    senderPhoto: string;
}) {
    const [state, setState] = useState<"idle" | "composing" | "sending" | "sent">("idle");
    const [message, setMessage] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);

    const targets = onlineUsers.filter(u => u.userId !== senderId);

    const QUICK_MSGS = [
        "👉 Poke! Are you there?",
        "🙃 Wake up everyone!",
        "⚡ Please check the app!",
        "🎵 We're about to start!",
        "🙏 We need you all now!",
    ];

    useEffect(() => {
        if (state === "composing") setTimeout(() => inputRef.current?.focus(), 50);
    }, [state]);

    // Modal only closes via ✕ or Cancel — no Escape, no click-outside

    const sendAll = async () => {
        if (state === "sending" || targets.length === 0) return;
        setState("sending");
        const msg = message.trim() || "👉 Hey everyone, are you there?";
        await Promise.allSettled(
            targets.map(u =>
                fetch("/api/poke", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ fromId: senderId, fromName: senderName, fromPhoto: senderPhoto, toUserId: u.userId, toName: u.name || u.email, message: msg }),
                })
            )
        );
        setState("sent");
        setTimeout(() => setState("idle"), 3000);
    };

    if (targets.length === 0) return null;

    if (state === "sent") return (
        <span className="text-[11px] font-bold text-emerald-500 animate-pulse">✓ Poked everyone!</span>
    );

    return (
        <>
            <button
                onClick={() => { setMessage("👉 Hey everyone, are you there?"); setState("composing"); }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 text-white text-[11px] font-bold shadow hover:from-amber-500 hover:to-orange-600 active:scale-95 transition-all"
            >
                👉 Poke All ({targets.length})
            </button>

            {state === "composing" && (
                <div className="fixed inset-0 z-[700] flex items-center justify-center bg-black/40 backdrop-blur-sm px-4">
                    <div className="w-full max-w-sm bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-2xl shadow-2xl p-4 space-y-3" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-between">
                            <p className="text-sm font-bold text-gray-800 dark:text-white">
                                👉 Poke <span className="text-amber-500">everyone online</span>
                                <span className="ml-1 text-xs font-normal text-gray-400">({targets.length} users)</span>
                            </p>
                            <button onClick={() => setState("idle")} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 p-1">
                                <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>
                            </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {QUICK_MSGS.map(q => (
                                <button key={q} onClick={() => setMessage(q)}
                                    className={`text-[11px] px-2.5 py-1 rounded-full border transition-all ${
                                        message === q ? "bg-amber-500 text-white border-amber-500" : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:border-amber-400"
                                    }`}>{q}</button>
                            ))}
                        </div>
                        <input ref={inputRef} value={message} onChange={e => setMessage(e.target.value)}
                            onKeyDown={e => { if (e.key === "Enter") sendAll(); }}
                            placeholder="Or type your own message..."
                            maxLength={120}
                            className="w-full text-sm px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-gray-200 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />
                        <div className="flex gap-2">
                            <button onClick={() => setState("idle")} className="flex-1 py-2 text-sm text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 rounded-xl border border-gray-200 dark:border-gray-600">Cancel</button>
                            <button onClick={sendAll} disabled={!message.trim() || state === "sending"}
                                className="flex-[2] py-2 text-sm font-bold rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-white hover:from-amber-500 hover:to-orange-600 active:scale-95 transition-all disabled:opacity-40 flex items-center justify-center gap-1.5">
                                {state === "sending" ? <Loader2 size={14} className="animate-spin" /> : `Send to all ${targets.length} 👉`}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}

export default function AdminPanel({
    onToast,
    onConfirm,
}: {
    onToast?: (type: "success" | "error" | "info" | "warning", msg: string) => void;
    onConfirm?: (msg: string, onOk: () => void) => void;
}) {
    const { isAdmin, user } = useAuth();
    const { theme, setTheme } = useTheme();
    const [activeTab, setActiveTab] = useState<"team" | "planner" | "events" | "live-stage" | "broadcasts" | "birthdays" | "activity" | "appearance">("team");
    const [members, setMembers] = useState<any[]>([]);
    const [users, setUsers] = useState<ApprovedUser[]>([]);
    const [pending, setPending] = useState<PendingUser[]>([]);
    const [pendingError, setPendingError] = useState(false);
    const [loading, setLoading] = useState(true);
    const [newEmail, setNewEmail] = useState("");
    const [newRole, setNewRole] = useState("member");
    const [adding, setAdding] = useState(false);
    const [approvingEmail, setApprovingEmail] = useState<string | null>(null);
    const [isSendingBlast, setIsSendingBlast] = useState(false);

    // ── Role-edit state ──────────────────────────────────────────────────────
    const [editingRoleFor, setEditingRoleFor] = useState<string | null>(null);
    const [pendingRole, setPendingRole] = useState<string>("");
    const [savingRole, setSavingRole] = useState(false);

    // ── Broadcasts state ─────────────────────────────────────────────────────
    const [broadcasts, setBroadcasts] = useState<any[]>([]);
    const [bLoading, setBLoading] = useState(false);
    const [bType, setBType] = useState<"maintenance" | "whats_new">("whats_new");
    const [bTitle, setBTitle] = useState("");
    const [bMessage, setBMessage] = useState("");
    const [bBullets, setBBullets] = useState(["", "", ""]);
    const [bTargetAll, setBTargetAll] = useState(true);
    const [bSelected, setBSelected] = useState<string[]>([]);
    const [bCreating, setBCreating] = useState(false);
    const [showForm, setShowForm] = useState(false);
    const [bAutoGenerating, setBAutoGenerating] = useState(false);
    const [previewBroadcast, setPreviewBroadcast] = useState<any | null>(null);
    const [editingBroadcastId, setEditingBroadcastId] = useState<string | null>(null);
    const [bScheduleStart, setBScheduleStart] = useState(""); // ISO datetime-local string
    const [bScheduleEnd, setBScheduleEnd]     = useState(""); // ISO datetime-local string

    // ── Planner Access state ──────────────────────────────────────────────────
    const [plannerMembers, setPlannerMembers] = useState<any[]>([]);
    const [plannerLoading, setPlannerLoading] = useState(false);
    const [grantingId, setGrantingId] = useState<string | null>(null);

    // ── Events Access state ───────────────────────────────────────────────────
    const [eventsMembers, setEventsMembers] = useState<any[]>([]);
    const [eventsLoading, setEventsLoading] = useState(false);
    const [grantingEventsId, setGrantingEventsId] = useState<string | null>(null);

    // ── Live Stage Access state ───────────────────────────────────────────────
    const [liveStageMembers, setLiveStageMembers] = useState<any[]>([]);
    const [liveStageLoading, setLiveStageLoading] = useState(false);
    const [grantingLiveStageId, setGrantingLiveStageId] = useState<string | null>(null);

    const autoGenerate = async () => {
        if (bAutoGenerating) return; // prevent double-fire
        setBAutoGenerating(true);
        try {
            if (bType === "maintenance") {
                // Maintenance — fill with a friendly pre-written template instantly
                const templates = [
                    {
                        title: "Scheduled Maintenance In Progress",
                        message: "We're currently making improvements to WorshipFlow. The app will be back shortly — thank you for your patience!",
                    },
                    {
                        title: "Brief Maintenance Underway",
                        message: "WorshipFlow is undergoing a quick update to bring you a better experience. We'll be back online very soon!",
                    },
                    {
                        title: "App Update In Progress",
                        message: "We're upgrading WorshipFlow right now. Hang tight — exciting improvements are coming your way!",
                    },
                ];
                const pick = templates[Math.floor(Date.now() / 1000) % templates.length];
                setBTitle(pick.title);
                setBMessage(pick.message);
                setBBullets([]);
                onToast?.("success", "✨ Maintenance template generated!");
            } else {
                // What's New — always generate from recent app updates (commits).
                const res = await authFetch("/api/release-notes");
                const data: { title?: string; message?: string; bulletPoints?: string[]; error?: string } = await res.json();

                // Surface the real server error message (e.g. GitHub rate-limit) to the user
                if (!res.ok || data.error) throw new Error(data.error ?? `Server returned ${res.status}`);

                const newTitle   = data.title?.trim()   || "What's New in WorshipFlow";
                const newMsg     = data.message?.trim() || "Here's what's been updated for your team:";
                const newBullets = Array.isArray(data.bulletPoints) && data.bulletPoints.length > 0
                    ? data.bulletPoints
                    : [];

                setBTitle(newTitle);
                setBMessage(newMsg);
                if (newBullets.length > 0) setBBullets(newBullets);
                onToast?.("success", `✨ Generated ${newBullets.length} highlights from recent updates!`);
            }
        } catch (err: any) {
            console.error("[autoGenerate] Failed:", err);
            onToast?.("error", `Auto-generate failed: ${err?.message ?? "Unknown error"}`);
        } finally {
            setBAutoGenerating(false);
        }
    };

    const fetchBroadcasts = async () => {
        setBLoading(true);
        try {
            const res = await authFetch("/api/broadcasts/all");
            if (!res.ok) throw new Error();
            setBroadcasts(await res.json());
        } catch { setBroadcasts([]); }
        finally { setBLoading(false); }
    };

    const toggleBroadcast = async (id: string, active: boolean) => {
        try {
            const res = await authFetch(`/api/broadcasts/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active }) });
            if (!res.ok) throw new Error();
            onToast?.("success", active ? "Broadcast activated." : "Broadcast deactivated.");
            fetchBroadcasts();
        } catch { onToast?.("error", "Failed to update broadcast."); }
    };

    const deleteBroadcast = async (id: string) => {
        const doDelete = async () => {
            try {
                const res = await authFetch(`/api/broadcasts/${id}`, { method: "DELETE" });
                if (!res.ok) throw new Error();
                onToast?.("success", "Broadcast deleted.");
                fetchBroadcasts();

            } catch { onToast?.("error", "Failed to delete broadcast."); }
        };
        if (onConfirm) onConfirm("Delete this broadcast?", doDelete);
        else doDelete();
    };

    const createBroadcast = async () => {
        if (!bTitle.trim()) return;
        setBCreating(true);
        const targetEmails = bTargetAll ? ["__all__"] : bSelected;
        if (!bTargetAll && targetEmails.length === 0) { setBCreating(false); return; }
        const bulletPoints = bBullets.filter(b => b.trim());
        const schedulePayload: Record<string, string> = {};
        if (bScheduleStart) schedulePayload.scheduledStart = new Date(bScheduleStart).toISOString();
        if (bScheduleEnd)   schedulePayload.scheduledEnd   = new Date(bScheduleEnd).toISOString();
        try {
            if (editingBroadcastId) {
                const res = await authFetch(`/api/broadcasts/${editingBroadcastId}`, {
                    method: "PUT", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ type: bType, title: bTitle, message: bMessage, bulletPoints, targetEmails, ...schedulePayload }),
                });
                if (!res.ok) throw new Error();
                onToast?.("success", "Broadcast updated!");
            } else {
                const res = await authFetch("/api/broadcasts", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ type: bType, title: bTitle, message: bMessage, bulletPoints, targetEmails, ...schedulePayload }),
                });
                if (!res.ok) throw new Error();
                onToast?.("success", "Broadcast created!");
            }
        } catch { onToast?.("error", "Failed to save broadcast."); }
        setBTitle(""); setBMessage(""); setBBullets(["", "", ""]); setBTargetAll(true); setBSelected([]);
        setBScheduleStart(""); setBScheduleEnd("");
        setShowForm(false); setBCreating(false); setEditingBroadcastId(null);
        fetchBroadcasts();
    };


    const openEditBroadcast = (b: any) => {
        setEditingBroadcastId(b.id);
        setBType(b.type ?? "whats_new");
        setBTitle(b.title ?? "");
        setBMessage(b.message ?? "");
        setBBullets(b.bulletPoints?.length ? b.bulletPoints : [""]);
        setBTargetAll(b.targetEmails?.includes("__all__") ?? true);
        setBSelected(b.targetEmails?.includes("__all__") ? [] : (b.targetEmails ?? []));
        // Pre-fill schedule fields — convert stored UTC ISO → YYYY-MM-DDTHH:mm in local time
        const toLocal = (iso?: string): string => {
            if (!iso) return "";
            const d = new Date(iso);
            if (isNaN(d.getTime())) return "";
            const pad = (n: number) => String(n).padStart(2, "0");
            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
        };
        setBScheduleStart(toLocal(b.scheduledStart));
        setBScheduleEnd(toLocal(b.scheduledEnd));
        setShowForm(true);
    };

    const toggleUserSelect = (email: string) =>
        setBSelected(prev => prev.includes(email) ? prev.filter(e => e !== email) : [...prev, email]);

    const fetchAll = async () => {
        setLoading(true);
        try {
            const [usersRes] = await Promise.all([
                authFetch("/api/auth/users"),
                refreshPending(),
            ]);
            if (!usersRes.ok) throw new Error();
            setUsers(await usersRes.json());
        } catch { setUsers([]); }
        finally { setLoading(false); }
    };

    // New sign-ups arrive while the panel is open, so keep the pending list fresh
    const refreshPending = async () => {
        try {
            const res = await authFetch("/api/auth/pending");
            const data = await res.json();
            if (!res.ok || !Array.isArray(data)) throw new Error(`HTTP ${res.status}`);
            setPending(data);
            setPendingError(false);
        } catch { setPendingError(true); }
    };

    useEffect(() => {
        if (activeTab !== "team") return;
        const id = setInterval(refreshPending, 30_000);
        return () => clearInterval(id);
    }, [activeTab]);

    const fetchPlannerMembers = async () => {
        setPlannerLoading(true);
        try {
            const res = await fetch("/api/members");
            const data = await res.json();
            if (Array.isArray(data)) setPlannerMembers(data);
        } catch { setPlannerMembers([]); }
        finally { setPlannerLoading(false); }
    };

    const togglePlannerAccess = async (memberId: string, current: boolean) => {
        setGrantingId(memberId);
        try {
            const res = await fetch(`/api/members/${memberId}/planner-access`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ plannerAccess: !current }),
            });
            if (!res.ok) throw new Error();
            setPlannerMembers(prev => prev.map(m => m.id === memberId ? { ...m, plannerAccess: !current } : m));
            onToast?.("success", !current ? "Planner access granted!" : "Planner access revoked.");
        } catch { onToast?.("error", "Failed to update. Try again."); }
        finally { setGrantingId(null); }
    };

    const fetchEventsMembers = async () => {
        setEventsLoading(true);
        try {
            const res = await fetch("/api/members");
            const data = await res.json();
            if (Array.isArray(data)) setEventsMembers(data);
        } catch { setEventsMembers([]); }
        finally { setEventsLoading(false); }
    };

    const toggleEventsAccess = async (memberId: string, current: boolean) => {
        setGrantingEventsId(memberId);
        try {
            const res = await fetch(`/api/members/${memberId}/events-access`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ eventsAccess: !current }),
            });
            if (!res.ok) throw new Error();
            setEventsMembers(prev => prev.map(m => m.id === memberId ? { ...m, eventsAccess: !current } : m));
            onToast?.("success", !current ? "Events access granted!" : "Events access revoked.");
        } catch { onToast?.("error", "Failed to update. Try again."); }
        finally { setGrantingEventsId(null); }
    };

    const fetchLiveStageMembers = async () => {
        setLiveStageLoading(true);
        try {
            const res = await fetch("/api/members");
            const data = await res.json();
            if (Array.isArray(data)) setLiveStageMembers(data);
        } catch { setLiveStageMembers([]); }
        finally { setLiveStageLoading(false); }
    };

    const toggleLiveStageAccess = async (memberId: string, current: boolean) => {
        setGrantingLiveStageId(memberId);
        try {
            const res = await fetch(`/api/members/${memberId}/live-stage-access`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ liveStageAccess: !current }),
            });
            if (!res.ok) throw new Error();
            setLiveStageMembers(prev => prev.map(m => m.id === memberId ? { ...m, liveStageAccess: !current } : m));
            onToast?.("success", !current ? "Live Stage access granted!" : "Live Stage access revoked.");
        } catch { onToast?.("error", "Failed to update. Try again."); }
        finally { setGrantingLiveStageId(null); }
    };

    useEffect(() => { fetchAll(); fetchBroadcasts(); }, []);
    useEffect(() => {
        if (activeTab === "birthdays" && members.length === 0) {
            fetch("/api/members").then(r => r.json()).then(setMembers).catch(() => {});
        }
        if (activeTab === "planner" && plannerMembers.length === 0) {
            fetchPlannerMembers();
        }
        if (activeTab === "events" && eventsMembers.length === 0) {
            fetchEventsMembers();
        }
        if (activeTab === "live-stage" && liveStageMembers.length === 0) {
            fetchLiveStageMembers();
        }
    }, [activeTab]);

    // ── Activity Monitor state ────────────────────────────────────────────────
    const [activityData, setActivityData] = useState<{ online: any[]; lastLogins: any[] }>({ online: [], lastLogins: [] });
    const [activityLoading, setActivityLoading] = useState(false);
    const activityIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const fetchActivity = useCallback(async () => {
        try {
            const res = await fetch("/api/activity/sessions");
            const data = await res.json();
            setActivityData(data);
        } catch { /* silent */ }
    }, []);

    // ── Push Coverage state ───────────────────────────────────────────────────
    const [pushStatus, setPushStatus] = useState<any[]>([]);
    const [pushLoading, setPushLoading] = useState(false);

    const fetchPushStatus = useCallback(async () => {
        setPushLoading(true);
        try {
            const res = await fetch("/api/push-status");
            const data = await res.json();
            if (Array.isArray(data)) setPushStatus(data);
        } catch { /* silent */ }
        finally { setPushLoading(false); }
    }, []);

    useEffect(() => {
        if (activeTab !== "activity") {
            if (activityIntervalRef.current) clearInterval(activityIntervalRef.current);
            return;
        }
        setActivityLoading(true);
        // Load both in parallel on tab open
        Promise.all([
            fetchActivity().finally(() => setActivityLoading(false)),
            fetchPushStatus(),
        ]);
        // Auto-refresh both every 30 seconds
        activityIntervalRef.current = setInterval(() => {
            fetchActivity();
            fetchPushStatus();
        }, 30_000);
        return () => { if (activityIntervalRef.current) clearInterval(activityIntervalRef.current); };
    }, [activeTab, fetchActivity, fetchPushStatus]);



    const approve = async (email: string, role = "member", fromPending = false) => {
        if (fromPending) setApprovingEmail(email);
        else setAdding(true);
        try {
            const res = await authFetch("/api/auth/approve", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, role }),
            });
            if (!res.ok) throw new Error();
            if (!fromPending) { setNewEmail(""); setNewRole("member"); }
            onToast?.("success", `${email} approved as ${role}.`);
            fetchAll();
        } catch { onToast?.("error", "Failed to approve. Try again."); }
        finally { setApprovingEmail(null); setAdding(false); }
    };

    const revokeUser = async (email: string) => {
        const doRevoke = async () => {
            try {
                const res = await authFetch("/api/auth/revoke", {
                    method: "DELETE",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ email }),
                });
                if (!res.ok) throw new Error();
                onToast?.("success", `${email} access removed.`);
                fetchAll();
            } catch { onToast?.("error", "Failed to revoke. Try again."); }
        };
        if (onConfirm) onConfirm(`Remove access for ${email}?`, doRevoke);
        else doRevoke();
    };

    const dismissPending = async (email: string) => {
        try {
            const res = await authFetch("/api/auth/revoke-pending", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email }),
            });
            if (!res.ok) throw new Error();
            setPending(p => p.filter(u => u.email !== email));
        } catch { onToast?.("error", "Failed to dismiss request."); }
    };

    const startEditRole = (u: ApprovedUser) => {
        setEditingRoleFor(u.email);
        setPendingRole(u.role);
    };

    const cancelEditRole = () => {
        setEditingRoleFor(null);
        setPendingRole("");
    };

    const saveRole = async (email: string) => {
        setSavingRole(true);
        try {
            const res = await authFetch("/api/auth/update-role", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, role: pendingRole }),
            });
            if (!res.ok) throw new Error("Failed");
            // optimistic update
            setUsers(prev => prev.map(u => u.email === email ? { ...u, role: pendingRole } : u));
            onToast?.("success", `Role updated to "${ROLE_OPTIONS.find(r => r.value === pendingRole)?.label}" for ${email}.`);
            setEditingRoleFor(null);
        } catch {
            onToast?.("error", "Failed to update role. Try again.");
        } finally {
            setSavingRole(false);
        }
    };

    const handleWelcomeBlast = async () => {
        if (isSendingBlast) return;
        setIsSendingBlast(true);
        try {
            const res = await authFetch("/api/welcome-blast", { method: "POST" });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed");
            onToast?.("success", `🎉 Welcome email sent to ${data.sent} members!`);
        } catch (err: any) {
            onToast?.("error", err.message || "Failed to send welcome blast.");
        } finally {
            setIsSendingBlast(false);
        }
    };

    if (!isAdmin) {
        return (
            <div className="flex flex-col items-center justify-center h-64 text-gray-400 gap-3">
                <Shield size={40} className="opacity-40" />
                <p className="text-sm">Admin access required.</p>
            </div>
        );
    }

    return (
        <div className="p-4 sm:p-6 max-w-2xl mx-auto space-y-6">
            {/* Header + Tab switcher */}
            <div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                    <Shield size={20} className="text-indigo-500" /> Admin Panel
                </h2>
                <p className="text-sm text-gray-400 mt-1">Manage team access and app announcements.</p>
                <div className="flex gap-1 mt-4 p-1 bg-gray-100 dark:bg-gray-800 rounded-xl w-fit flex-wrap">
                    <button onClick={() => setActiveTab("team")} className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${activeTab === "team" ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"}`}>
                        <span className="flex items-center gap-1.5"><Users size={14} /> Team Access</span>
                    </button>
                    <button onClick={() => setActiveTab("planner")} className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${activeTab === "planner" ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"}`}>
                        <span className="flex items-center gap-1.5">
                            <SquareKanban size={14} /> Planner
                            {plannerMembers.filter(m => m.plannerAccess).length > 0 && (
                                <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-violet-500 text-white text-[9px] font-bold leading-none">
                                    {plannerMembers.filter(m => m.plannerAccess).length}
                                </span>
                            )}
                        </span>
                    </button>
                    <button onClick={() => setActiveTab("events")} className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${activeTab === "events" ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"}`}>
                        <span className="flex items-center gap-1.5">
                            <Ticket size={14} /> Events
                            {eventsMembers.filter(m => m.eventsAccess).length > 0 && (
                                <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[9px] font-bold leading-none">
                                    {eventsMembers.filter(m => m.eventsAccess).length}
                                </span>
                            )}
                        </span>
                    </button>
                    <button onClick={() => setActiveTab("live-stage")} className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${activeTab === "live-stage" ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"}`}>
                        <span className="flex items-center gap-1.5">
                            <Wifi size={14} /> Live Stage
                            {liveStageMembers.filter(m => m.liveStageAccess).length > 0 && (
                                <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[9px] font-bold leading-none">
                                    {liveStageMembers.filter(m => m.liveStageAccess).length}
                                </span>
                            )}
                        </span>
                    </button>
                    <button onClick={() => setActiveTab("broadcasts")} className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${activeTab === "broadcasts" ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"}`}>
                        <span className="flex items-center gap-1.5"><Megaphone size={14} /> Broadcasts {broadcasts.filter(b => b.active).length > 0 && <span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block" />}</span>
                    </button>
                    <button onClick={() => setActiveTab("birthdays")} className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${activeTab === "birthdays" ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"}`}>
                        <span className="flex items-center gap-1.5">🎂 Birthdays</span>
                    </button>
                    <button onClick={() => setActiveTab("activity")} className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${activeTab === "activity" ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"}`}>
                        <span className="flex items-center gap-1.5">
                            <Activity size={14} /> Activity
                            {activityData.online.length > 0 && (
                                <span className="flex items-center justify-center w-4 h-4 rounded-full bg-emerald-500 text-white text-[9px] font-bold">{activityData.online.length}</span>
                            )}
                        </span>
                    </button>
                    <button onClick={() => setActiveTab("appearance")} className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${activeTab === "appearance" ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"}`}>
                        <span className="flex items-center gap-1.5"><Palette size={14} /> Appearance</span>
                    </button>
                </div>
            </div>

            {/* ── BROADCASTS TAB ─────────────────────────────────────────── */}
            {activeTab === "broadcasts" && (
                <div className="space-y-4">
                    {/* Create button */}
                    <div className="flex items-center justify-between">
                        <p className="text-sm text-gray-500 dark:text-gray-400">{broadcasts.length === 0 ? "No broadcasts yet." : `${broadcasts.length} broadcast${broadcasts.length !== 1 ? "s" : ""}`}</p>
                        <button
                            onClick={() => setShowForm(f => !f)}
                            disabled={showForm}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-xl transition-all"
                        >
                            <Plus size={14} /> Create Broadcast
                        </button>
                    </div>

                    {/* Create Form */}
                    {showForm && (
                        <div className="bg-gray-50 dark:bg-gray-800/60 border border-gray-200 dark:border-gray-700 rounded-2xl p-5 space-y-4">
                            <div className="flex items-center justify-between">
                                <h3 className="text-sm font-bold text-gray-900 dark:text-white">Create Broadcast</h3>
                                <div className="flex items-center gap-2">
                                    {/* 👁️ Preview — enabled only when there's content */}
                                    <button
                                        onClick={() => bTitle.trim() && setPreviewBroadcast({ type: bType, title: bTitle, message: bMessage, bulletPoints: bBullets })}
                                        disabled={!bTitle.trim()}
                                        title="Preview"
                                        className="p-1.5 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-400 hover:text-indigo-500 hover:border-indigo-400 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                                    >
                                        <Eye size={14} />
                                    </button>
                                    {/* ✨ Auto-generate — works for both types */}
                                    <button
                                        onClick={autoGenerate}
                                        disabled={bAutoGenerating}
                                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 disabled:opacity-60 text-white transition-all active:scale-95"
                                    >
                                        {bAutoGenerating
                                            ? <><Loader2 size={12} className="animate-spin" /> Generating...</>
                                            : <>Auto-generate</>}
                                    </button>
                                </div>
                            </div>

                            {/* Type toggle */}
                            <div className="flex gap-2">
                                {[{ v: "whats_new", label: "What's New", desc: "Users can dismiss", Icon: Sparkles }, { v: "maintenance", label: "Maintenance", desc: "Blocks app access", Icon: Wrench }].map(t => (
                                    <button key={t.v} onClick={() => { setBType(t.v as any); setBTitle(""); setBMessage(""); setBBullets(["", "", ""]); }}
                                        className={`flex-1 px-3 py-2 rounded-xl border text-left transition-all ${bType === t.v ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-900/20" : "border-gray-200 dark:border-gray-700 hover:border-gray-300"}`}>
                                        <p className="text-xs font-semibold text-gray-900 dark:text-white flex items-center gap-1.5"><t.Icon size={11} /> {t.label}</p>
                                        <p className="text-[10px] text-gray-400 mt-0.5">{t.desc}</p>
                                    </button>
                                ))}
                            </div>

                            {/* Title */}
                            <input value={bTitle} onChange={e => setBTitle(e.target.value)} onKeyDown={e => e.stopPropagation()} placeholder={bType === "maintenance" ? "e.g. App Under Maintenance" : "e.g. Future Line-Up, Song Library Player…"} className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500" />

                            {/* Message */}
                            <AutoTextarea value={bMessage} onChange={e => setBMessage(e.target.value)} placeholder={bType === "whats_new" ? "Optional: add context or extra notes. Auto-generate uses the title above as the topic." : "Optional context message..."} minRows={2} className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500" />


                            {/* Bullet points (What's New only) */}
                            {bType === "whats_new" && (
                                <div className="space-y-2">
                                    <p className="text-xs font-semibold text-gray-600 dark:text-gray-400">Feature bullet points</p>
                                    {bBullets.map((b, i) => (
                                        <div key={i} className="flex items-center gap-2">
                                            <input
                                                value={b}
                                                onChange={e => { const arr = [...bBullets]; arr[i] = e.target.value; setBBullets(arr); }}
                                                placeholder={`• Feature ${i + 1}`}
                                                className="flex-1 px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                            />
                                            <button
                                                onClick={() => setBBullets(prev => prev.filter((_, idx) => idx !== i))}
                                                className="shrink-0 p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                                                title="Remove this bullet"
                                            >
                                                <X size={14} />
                                            </button>
                                        </div>
                                    ))}
                                    <button onClick={() => setBBullets(b => [...b, ""])} className="text-xs text-indigo-500 hover:text-indigo-700">+ Add bullet</button>
                                </div>
                            )}

                            {/* Target audience */}
                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <p className="text-xs font-semibold text-gray-600 dark:text-gray-400">Who sees this?</p>
                                    <button onClick={() => { setBTargetAll(t => !t); setBSelected([]); }} className={`flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-lg transition-all ${bTargetAll ? "bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600" : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300"}`}>
                                        {bTargetAll ? <ToggleRight size={14} /> : <ToggleLeft size={14} />} {bTargetAll ? "All members" : "Selected only"}
                                    </button>
                                </div>
                                {!bTargetAll && (
                                    <div className="border border-gray-200 dark:border-gray-700 rounded-xl overflow-hidden max-h-40 overflow-y-auto">
                                        {users.map(u => (
                                            <label key={u.email} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer">
                                                <input type="checkbox" checked={bSelected.includes(u.email)} onChange={() => toggleUserSelect(u.email)} className="rounded text-indigo-600" />
                                                <span className="text-xs text-gray-700 dark:text-gray-300 truncate">{u.email}</span>
                                                <RoleBadge role={u.role} />
                                            </label>
                                        ))}
                                    </div>
                                )}
                            </div>
                            {/* ── Schedule Window (optional) ──────────────────────────── */}
                            <div className="space-y-2">
                                <div className="flex items-center gap-2">
                                    <Clock size={13} className="text-amber-500 shrink-0" />
                                    <p className="text-xs font-semibold text-gray-600 dark:text-gray-400">Scheduled Window <span className="font-normal text-gray-400">(optional)</span></p>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <DateTimePicker
                                        label="Start Time"
                                        value={bScheduleStart}
                                        onChange={v => setBScheduleStart(v)}
                                        placeholder="Pick start"
                                    />
                                    <DateTimePicker
                                        label="End Time"
                                        value={bScheduleEnd}
                                        onChange={v => setBScheduleEnd(v)}
                                        min={bScheduleStart || undefined}
                                        placeholder="Pick end"
                                    />
                                </div>
                                {(bScheduleStart || bScheduleEnd) && (
                                    <p className="text-[10px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                                        <Clock size={10} /> Broadcast will only be visible within this time window.
                                        <button onClick={() => { setBScheduleStart(""); setBScheduleEnd(""); }} className="ml-auto text-gray-400 hover:text-red-400 transition-colors">Clear all</button>
                                    </p>
                                )}
                            </div>

                            <div className="flex gap-2">
                                <button onClick={createBroadcast} disabled={bCreating || !bTitle.trim()} className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-all flex items-center justify-center gap-2">
                                    {bCreating ? <Loader2 size={14} className="animate-spin" /> : <Megaphone size={14} />}
                                    {editingBroadcastId ? "Save Changes" : (bScheduleStart ? "Schedule Broadcast" : "Broadcast Now")}
                                </button>
                                <button onClick={() => { setShowForm(false); setEditingBroadcastId(null); setBTitle(""); setBMessage(""); setBBullets(["", "", ""]); }} className="px-4 py-2 text-sm text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 border border-gray-200 dark:border-gray-700 rounded-xl transition-all">Cancel</button>
                            </div>
                        </div>
                    )}

                    {/* Broadcasts list */}
                    {bLoading ? <div className="flex justify-center py-8"><Loader2 className="animate-spin text-gray-400" size={20} /></div> : (
                        <div className="space-y-3">
                            {broadcasts.length === 0 && !showForm && <div className="text-center py-10 text-gray-400 text-sm">No broadcasts yet. Create one to push a message to your team.</div>}
                            {broadcasts.map(b => (
                                <div key={b.id} className={`rounded-2xl border p-4 ${b.active ? "border-green-500/30 bg-green-500/5" : "border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/30 opacity-60"}`}>
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                {b.type === "maintenance" ? <Wrench size={14} className="shrink-0 text-amber-500" /> : <Sparkles size={14} className="shrink-0 text-indigo-400" />}
                                                <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{b.title}</p>
                                                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${b.active ? "bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400" : "bg-gray-100 dark:bg-gray-700 text-gray-500"}`}>{b.active ? "LIVE" : "OFF"}</span>
                                            </div>
                                            {b.message && <p className="text-xs text-gray-400 mt-1 truncate">{b.message}</p>}
                                            <p className="text-[10px] text-gray-400 mt-1">
                                                {b.targetEmails?.includes("__all__") ? "→ All members" : `→ ${b.targetEmails?.length} selected`}
                                                {b.type === "whats_new" && ` · ${b.dismissedBy?.length || 0} dismissed`}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                            <button onClick={() => toggleBroadcast(b.id, !b.active)} title={b.active ? "Deactivate" : "Activate"} className={`p-1.5 rounded-lg transition-all ${b.active ? "text-green-500 hover:bg-green-50 dark:hover:bg-green-900/20" : "text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"}`}>
                                                {b.active ? <ToggleRight size={18} /> : <ToggleLeft size={18} />}
                                            </button>
                                            <button onClick={() => openEditBroadcast(b)} title="Edit broadcast" className="p-1.5 text-gray-400 hover:text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg transition-all"><Pencil size={14} /></button>
                                            <button onClick={() => deleteBroadcast(b.id)} title="Delete" className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-all"><Trash2 size={14} /></button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* ── TEAM ACCESS TAB ────────────────────────────────────────── */}
            {activeTab === "team" && <>



                {/* ── Pending Access Requests ─────────────────────────────── */}
                {pendingError && (
                    <div role="alert" className="flex items-center justify-between gap-3 bg-red-500/5 border border-red-500/20 rounded-2xl px-4 py-3">
                        <p className="text-sm text-red-500">Couldn't load access requests.</p>
                        <button onClick={refreshPending} className="text-sm font-semibold text-red-500 underline">Retry</button>
                    </div>
                )}
                {(loading || pending.length > 0) && (
                    <div className="bg-amber-500/5 border border-amber-500/20 rounded-2xl overflow-hidden">
                        <div className="px-4 py-3 border-b border-amber-500/20 flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-2">
                                <Clock size={15} /> Pending Access Requests
                            </h3>
                            {pending.length > 0 && (
                                <span className="text-xs bg-amber-500 text-white px-2 py-0.5 rounded-full font-bold">
                                    {pending.length}
                                </span>
                            )}
                        </div>

                        {loading ? (
                            <div className="flex items-center justify-center py-8">
                                <Loader2 size={18} className="animate-spin text-gray-400" />
                            </div>
                        ) : (
                            <ul className="divide-y divide-amber-500/10">
                                {pending.map(u => (
                                    <li key={u.email} className="px-4 py-3 space-y-3">
                                        {/* Top row: avatar + info */}
                                        <div className="flex items-center gap-3">
                                            {u.photo
                                                ? <img src={u.photo} alt={u.name} className="w-10 h-10 rounded-full flex-shrink-0 ring-2 ring-amber-500/30" />
                                                : <div className="w-10 h-10 rounded-full bg-amber-500/20 flex items-center justify-center text-amber-600 font-bold flex-shrink-0">{u.email[0].toUpperCase()}</div>
                                            }
                                            <div className="min-w-0">
                                                {u.name && <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{u.name}</p>}
                                                <p className="text-xs text-gray-400 truncate">{u.email}</p>
                                                <p className="text-[10px] text-gray-500 mt-0.5">
                                                    Requested {new Date(u.requestedAt).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })}
                                                </p>
                                            </div>
                                        </div>
                                        {/* Bottom row: role + approve + dismiss */}
                                        <div className="flex items-center gap-2">
                                            <select
                                                id={`role-${u.email}`}
                                                defaultValue="member"
                                                className="flex-1 text-sm px-3 py-2 rounded-xl bg-gray-100 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 focus:outline-none"
                                            >
                                                {ROLE_OPTIONS.map(r => (
                                                    <option key={r.value} value={r.value}>{r.icon} {r.label}</option>
                                                ))}
                                            </select>
                                            <button
                                                onClick={() => {
                                                    const sel = document.getElementById(`role-${u.email}`) as HTMLSelectElement;
                                                    approve(u.email, sel?.value ?? "member", true);
                                                }}
                                                disabled={approvingEmail === u.email}
                                                className="flex items-center gap-1.5 px-4 py-2 bg-green-500 text-white text-sm font-semibold rounded-xl hover:bg-green-600 disabled:opacity-50 transition-colors flex-shrink-0"
                                            >
                                                {approvingEmail === u.email ? <Loader2 size={14} className="animate-spin" /> : <UserCheck size={14} />}
                                                Approve
                                            </button>
                                            <button
                                                onClick={() => dismissPending(u.email)}
                                                className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors flex-shrink-0"
                                                title="Dismiss"
                                            >
                                                <X size={16} />
                                            </button>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}

                {/* ── Manual Add ─────────────────────────────────────────── */}
                <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 p-4 space-y-3">
                    <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-2">
                        <UserPlus size={15} /> Add Member Manually
                    </h3>
                    <div className="flex flex-col sm:flex-row gap-2">
                        <input
                            type="email"
                            value={newEmail}
                            onChange={e => setNewEmail(e.target.value)}
                            onKeyDown={e => e.key === "Enter" && approve(newEmail.trim().toLowerCase(), newRole)}
                            placeholder="member@gmail.com"
                            className="flex-1 px-3 py-2.5 text-sm rounded-xl bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <select
                            value={newRole}
                            onChange={e => setNewRole(e.target.value)}
                            className="px-3 py-2.5 text-sm rounded-xl bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                            {ROLE_OPTIONS.map(r => (
                                <option key={r.value} value={r.value}>{r.icon} {r.label}</option>
                            ))}
                        </select>
                        <button
                            onClick={() => approve(newEmail.trim().toLowerCase(), newRole)}
                            disabled={adding || !newEmail.trim()}
                            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 text-white text-sm font-semibold rounded-xl hover:bg-indigo-700 disabled:opacity-50 transition-colors"
                        >
                            {adding ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                            Approve
                        </button>
                    </div>
                </div>

                {/* ── Approved Members ───────────────────────────────────── */}
                <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                    <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-2">
                            <Users size={15} /> Approved Members
                        </h3>
                        <div className="flex items-center gap-2">
                            <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-700 px-2 py-0.5 rounded-full">
                                {users.length} member{users.length !== 1 ? "s" : ""}
                            </span>
                            <button
                                onClick={() => onConfirm
                                    ? onConfirm("Send welcome email to ALL approved members?", handleWelcomeBlast)
                                    : handleWelcomeBlast()}
                                disabled={isSendingBlast || users.length === 0}
                                title="Send welcome email to all members"
                                className="flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white transition-all"
                            >
                                {isSendingBlast
                                    ? <><Loader2 size={12} className="animate-spin" />Sending…</>
                                    : <><Mail size={12} />Welcome All</>}
                            </button>
                        </div>
                    </div>

                    {loading ? (
                        <div className="flex items-center justify-center py-10">
                            <Loader2 size={20} className="animate-spin text-gray-400" />
                        </div>
                    ) : users.length === 0 ? (
                        <div className="text-center py-10 text-gray-400 text-sm">No approved members yet.</div>
                    ) : (
                        <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                            {users.map(u => (
                                <li key={u.email} className="px-4 py-3 transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/30">
                                    {editingRoleFor === u.email ? (
                                        /* ── Inline role-edit row ── */
                                        <div className="flex flex-col gap-2">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <ShieldAlert size={15} className="text-amber-500 shrink-0" />
                                                <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{u.email}</p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <select
                                                    value={pendingRole}
                                                    onChange={e => setPendingRole(e.target.value)}
                                                    className="flex-1 text-sm px-3 py-2 rounded-xl bg-gray-100 dark:bg-gray-700 border border-indigo-300 dark:border-indigo-600 text-gray-700 dark:text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                                                >
                                                    {ROLE_OPTIONS.map(r => (
                                                        <option key={r.value} value={r.value}>{r.icon} {r.label}</option>
                                                    ))}
                                                </select>
                                                <button
                                                    onClick={() => saveRole(u.email)}
                                                    disabled={savingRole || pendingRole === u.role}
                                                    className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 text-white text-sm font-semibold rounded-xl hover:bg-indigo-700 disabled:opacity-40 transition-colors shrink-0"
                                                >
                                                    {savingRole ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
                                                    Save
                                                </button>
                                                <button
                                                    onClick={cancelEditRole}
                                                    className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-xl border border-gray-200 dark:border-gray-600 transition-colors shrink-0"
                                                    title="Cancel"
                                                >
                                                    <X size={15} />
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        /* ── Normal display row ── */
                                        <div className="flex items-center justify-between gap-3">
                                            <div className="min-w-0">
                                                <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{u.email}</p>
                                                <div className="flex items-center gap-2 mt-1 flex-wrap">
                                                    <RoleBadge role={u.role} />
                                                    {u.approvedAt && (
                                                        <span className="text-[10px] text-gray-400">
                                                            Added {new Date(u.approvedAt).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    onClick={() => startEditRole(u)}
                                                    title="Change role"
                                                    className="p-1.5 text-gray-400 hover:text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg transition-colors"
                                                >
                                                    <Pencil size={14} />
                                                </button>
                                                <button
                                                    onClick={() => revokeUser(u.email)}
                                                    title="Remove access"
                                                    className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </>}

            {/* ── PLANNER ACCESS TAB ──────────────────────────────────────── */}
            {activeTab === "planner" && (
                <div className="space-y-4">
                    {/* Description card */}
                    <div className="bg-gradient-to-r from-violet-500/10 via-fuchsia-500/10 to-pink-500/10 border border-violet-200 dark:border-violet-800/40 rounded-2xl px-4 py-4">
                        <div className="flex items-center gap-2.5 mb-1">
                            <SquareKanban size={18} className="text-violet-500" />
                            <h3 className="text-sm font-bold text-gray-900 dark:text-white">Planner Full Access</h3>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                            Grant any member the <span className="font-semibold text-violet-500">Plan Lead</span> tag to unlock full Planner access — without changing their current role.
                        </p>
                    </div>

                    {/* Member list */}
                    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                        <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-2">
                                <Users size={15} /> All Members
                            </h3>
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-700 px-2 py-0.5 rounded-full">
                                    {plannerMembers.filter(m => m.plannerAccess).length} / {plannerMembers.length} granted
                                </span>
                                <button onClick={fetchPlannerMembers} title="Refresh"
                                    className="p-1.5 text-gray-400 hover:text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg transition-colors">
                                    <RefreshCw size={13} className={plannerLoading ? "animate-spin" : ""} />
                                </button>
                            </div>
                        </div>

                        {plannerLoading && plannerMembers.length === 0 ? (
                            <div className="flex items-center justify-center py-10">
                                <Loader2 size={20} className="animate-spin text-gray-400" />
                            </div>
                        ) : plannerMembers.length === 0 ? (
                            <div className="text-center py-10 text-gray-400 text-sm">No members found. Add members first.</div>
                        ) : (
                            <ul className="divide-y divide-gray-100 dark:divide-gray-700/60">
                                {plannerMembers.map(m => {
                                    const granted = !!m.plannerAccess;
                                    const isMe = grantingId === m.id;
                                    return (
                                        <li key={m.id} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
                                            {/* Avatar with optional spinning gradient ring */}
                                            <div className="relative shrink-0" style={{ width: 38, height: 38 }}>
                                                {granted && (
                                                    <div
                                                        className="planner-ring-spin absolute inset-0 rounded-full"
                                                        style={{ background: 'conic-gradient(from 0deg, var(--wf-c2-hex), #a855f7, #ec4899, #f43f5e, #ea580c, var(--wf-c2-hex))', zIndex: 0 }}
                                                    />
                                                )}
                                                <div
                                                    className="absolute rounded-full overflow-hidden"
                                                    style={{ inset: granted ? 2.5 : 0, zIndex: 1 }}
                                                >
                                                    {m.photo
                                                        ? <img src={m.photo} alt={m.name} className="w-full h-full object-cover" />
                                                        : <div className="w-full h-full bg-indigo-100 dark:bg-indigo-900/40 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-bold text-sm">{(m.name || "?")[0].toUpperCase()}</div>
                                                    }
                                                </div>
                                            </div>

                                            {/* Name + role + glowing kanban icon */}
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{m.name}</p>
                                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                                    <RoleBadge role={m.role ?? "member"} />
                                                    {granted && (
                                                        <span className="relative group/kbtt">
                                                            <SquareKanban
                                                                size={13}
                                                                style={{ color: '#a855f7', filter: 'drop-shadow(0 0 5px #a855f7aa)' }}
                                                            />
                                                            <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2 py-1 rounded-lg bg-gray-900 dark:bg-gray-700 text-white text-[10px] font-semibold whitespace-nowrap opacity-0 group-hover/kbtt:opacity-100 transition-opacity z-50 shadow-lg">
                                                                Planner Full Access
                                                            </span>
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Grant / Revoke toggle button */}
                                            <button
                                                onClick={() => togglePlannerAccess(m.id, granted)}
                                                disabled={isMe}
                                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all shrink-0 ${
                                                    granted
                                                        ? "bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 dark:hover:text-red-400 border border-violet-200 dark:border-violet-700"
                                                        : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400 hover:bg-violet-50 dark:hover:bg-violet-900/20 hover:text-violet-700 dark:hover:text-violet-300 border border-gray-200 dark:border-gray-600"
                                                } disabled:opacity-50 disabled:cursor-not-allowed`}
                                            >
                                                {isMe
                                                    ? <Loader2 size={12} className="animate-spin" />
                                                    : granted
                                                        ? <><Check size={12} /> Plan Lead</>
                                                        : <><SquareKanban size={12} /> Grant Access</>
                                                }
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                </div>
            )}

            {/* ── EVENTS ACCESS TAB ────────────────────────────────────────── */}
            {activeTab === "events" && (
                <div className="space-y-4">
                    {/* Description card */}
                    <div className="bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-rose-500/10 border border-amber-200 dark:border-amber-800/40 rounded-2xl px-4 py-4">
                        <div className="flex items-center gap-2.5 mb-1">
                            <Ticket size={18} className="text-amber-500" />
                            <h3 className="text-sm font-bold text-gray-900 dark:text-white">Events Full Access</h3>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                            Grant any member the <span className="font-semibold text-amber-500">Event Lead</span> tag to unlock full Events module access — without changing their current role.
                        </p>
                    </div>

                    {/* Member list */}
                    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                        <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-2">
                                <Users size={15} /> All Members
                            </h3>
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-700 px-2 py-0.5 rounded-full">
                                    {eventsMembers.filter(m => m.eventsAccess).length} / {eventsMembers.length} granted
                                </span>
                                <button onClick={fetchEventsMembers} title="Refresh"
                                    className="p-1.5 text-gray-400 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-lg transition-colors">
                                    <RefreshCw size={13} className={eventsLoading ? "animate-spin" : ""} />
                                </button>
                            </div>
                        </div>

                        {eventsLoading && eventsMembers.length === 0 ? (
                            <div className="flex items-center justify-center py-10">
                                <Loader2 size={20} className="animate-spin text-gray-400" />
                            </div>
                        ) : eventsMembers.length === 0 ? (
                            <div className="text-center py-10 text-gray-400 text-sm">No members found. Add members first.</div>
                        ) : (
                            <ul className="divide-y divide-gray-100 dark:divide-gray-700/60">
                                {eventsMembers.map(m => {
                                    const granted = !!m.eventsAccess;
                                    const isMe = grantingEventsId === m.id;
                                    return (
                                        <li key={m.id} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
                                            {/* Avatar with optional spinning gradient ring */}
                                            <div className="relative shrink-0" style={{ width: 38, height: 38 }}>
                                                {granted && (
                                                    <div
                                                        className="planner-ring-spin absolute inset-0 rounded-full"
                                                        style={{ background: 'conic-gradient(from 0deg, #f59e0b, #f97316, #ef4444, #f59e0b)', zIndex: 0 }}
                                                    />
                                                )}
                                                <div
                                                    className="absolute rounded-full overflow-hidden"
                                                    style={{ inset: granted ? 2.5 : 0, zIndex: 1 }}
                                                >
                                                    {m.photo
                                                        ? <img src={m.photo} alt={m.name} className="w-full h-full object-cover" />
                                                        : <div className="w-full h-full bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center text-amber-600 dark:text-amber-400 font-bold text-sm">{(m.name || "?")[0].toUpperCase()}</div>
                                                    }
                                                </div>
                                            </div>

                                            {/* Name + role + glowing ticket icon */}
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{m.name}</p>
                                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                                    <RoleBadge role={m.role ?? "member"} />
                                                    {granted && (
                                                        <span className="relative group/evtt">
                                                            <Ticket
                                                                size={13}
                                                                style={{ color: '#f59e0b', filter: 'drop-shadow(0 0 5px #f59e0baa)' }}
                                                            />
                                                            <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2 py-1 rounded-lg bg-gray-900 dark:bg-gray-700 text-white text-[10px] font-semibold whitespace-nowrap opacity-0 group-hover/evtt:opacity-100 transition-opacity z-50 shadow-lg">
                                                                Events Full Access
                                                            </span>
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Grant / Revoke toggle button */}
                                            <button
                                                onClick={() => toggleEventsAccess(m.id, granted)}
                                                disabled={isMe}
                                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all shrink-0 ${
                                                    granted
                                                        ? "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 dark:hover:text-red-400 border border-amber-200 dark:border-amber-700"
                                                        : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 hover:text-amber-700 dark:hover:text-amber-300 border border-gray-200 dark:border-gray-600"
                                                } disabled:opacity-50 disabled:cursor-not-allowed`}
                                            >
                                                {isMe
                                                    ? <Loader2 size={12} className="animate-spin" />
                                                    : granted
                                                        ? <><Check size={12} /> Event Lead</>
                                                        : <><Ticket size={12} /> Grant Access</>
                                                }
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                </div>
            )}

            {/* ── LIVE STAGE ACCESS TAB ────────────────────────────────────── */}
            {activeTab === "live-stage" && (
                <div className="space-y-4">
                    <div className="bg-gradient-to-r from-red-500/10 via-rose-500/10 to-pink-500/10 border border-red-200 dark:border-red-800/40 rounded-2xl px-4 py-4">
                        <div className="flex items-center gap-2.5 mb-1">
                            <Wifi size={18} className="text-red-500" />
                            <h3 className="text-sm font-bold text-gray-900 dark:text-white">Live Stage Access</h3>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                            Grant any member the <span className="font-semibold text-red-500">Stage Tech</span> tag to unlock Live Stage module access — without changing their current role.
                        </p>
                    </div>

                    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                        <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-2">
                                <Users size={15} /> All Members
                            </h3>
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-700 px-2 py-0.5 rounded-full">
                                    {liveStageMembers.filter(m => m.liveStageAccess).length} / {liveStageMembers.length} granted
                                </span>
                                <button onClick={fetchLiveStageMembers} title="Refresh"
                                    className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors">
                                    <RefreshCw size={13} className={liveStageLoading ? "animate-spin" : ""} />
                                </button>
                            </div>
                        </div>

                        {liveStageLoading && liveStageMembers.length === 0 ? (
                            <div className="flex items-center justify-center py-10">
                                <Loader2 size={20} className="animate-spin text-gray-400" />
                            </div>
                        ) : liveStageMembers.length === 0 ? (
                            <div className="text-center py-10 text-gray-400 text-sm">No members found. Add members first.</div>
                        ) : (
                            <ul className="divide-y divide-gray-100 dark:divide-gray-700/60">
                                {liveStageMembers.map(m => {
                                    const granted = !!m.liveStageAccess;
                                    const isMe = grantingLiveStageId === m.id;
                                    return (
                                        <li key={m.id} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
                                            <div className="relative shrink-0" style={{ width: 38, height: 38 }}>
                                                {granted && (
                                                    <div
                                                        className="planner-ring-spin absolute inset-0 rounded-full"
                                                        style={{ background: 'conic-gradient(from 0deg, #ef4444, #f97316, #ec4899, #ef4444)', zIndex: 0 }}
                                                    />
                                                )}
                                                <div
                                                    className="absolute rounded-full overflow-hidden"
                                                    style={{ inset: granted ? 2.5 : 0, zIndex: 1 }}
                                                >
                                                    {m.photo
                                                        ? <img src={m.photo} alt={m.name} className="w-full h-full object-cover" />
                                                        : <div className="w-full h-full bg-red-100 dark:bg-red-900/40 flex items-center justify-center text-red-600 dark:text-red-400 font-bold text-sm">{(m.name || "?")[0].toUpperCase()}</div>
                                                    }
                                                </div>
                                            </div>

                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{m.name}</p>
                                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                                    <RoleBadge role={m.role ?? "member"} />
                                                    {granted && (
                                                        <span className="relative group/lst">
                                                            <Wifi
                                                                size={13}
                                                                style={{ color: '#ef4444', filter: 'drop-shadow(0 0 5px #ef4444aa)' }}
                                                            />
                                                            <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2 py-1 rounded-lg bg-gray-900 dark:bg-gray-700 text-white text-[10px] font-semibold whitespace-nowrap opacity-0 group-hover/lst:opacity-100 transition-opacity z-50 shadow-lg">
                                                                Live Stage Access
                                                            </span>
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            <button
                                                onClick={() => toggleLiveStageAccess(m.id, granted)}
                                                disabled={isMe}
                                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all shrink-0 ${
                                                    granted
                                                        ? "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 border border-red-200 dark:border-red-700"
                                                        : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-700 dark:hover:text-red-300 border border-gray-200 dark:border-gray-600"
                                                } disabled:opacity-50 disabled:cursor-not-allowed`}
                                            >
                                                {isMe
                                                    ? <Loader2 size={12} className="animate-spin" />
                                                    : granted
                                                        ? <><Check size={12} /> Stage Tech</>
                                                        : <><Wifi size={12} /> Grant Access</>
                                                }
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                </div>
            )}

            {/* ── BIRTHDAYS TAB ───────────────────────────────────────────── */}
            {activeTab === "birthdays" && (
                <BirthdayTab members={members} />
            )}

            {/* ── ACTIVITY MONITOR TAB ────────────────────────────────────── */}
            {activeTab === "activity" && (
                <div className="space-y-5">
                    {/* Header row */}
                    <div className="flex items-center justify-between">
                        <div>
                            <p className="text-sm text-gray-500 dark:text-gray-400">
                                Live presence updates every <span className="font-semibold text-gray-700 dark:text-gray-300">30s</span>.
                                Sessions expire after <span className="font-semibold text-gray-700 dark:text-gray-300">2 min</span> of inactivity.
                            </p>
                        </div>
                        <button
                            onClick={() => { setActivityLoading(true); fetchActivity().finally(() => setActivityLoading(false)); }}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300 transition-all"
                        >
                            <RefreshCw size={13} className={activityLoading ? "animate-spin" : ""} /> Refresh
                        </button>
                    </div>

                    {/* 🟢 Live Now */}
                    <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                        <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse inline-block" />
                                Live Now
                                <span className="text-xs bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 rounded-full font-bold">
                                    {activityData.online.length} online
                                </span>
                            </h3>
                            {/* 👉 Poke All — blast everyone online (except self) */}
                            <PokeAll
                                onlineUsers={activityData.online}
                                senderId={user?.uid ?? ""}
                                senderName={user?.displayName ?? "Admin"}
                                senderPhoto={user?.photoURL ?? ""}
                            />
                        </div>

                        {activityLoading && activityData.online.length === 0 ? (
                            <div className="flex justify-center py-8"><Loader2 size={18} className="animate-spin text-gray-400" /></div>
                        ) : activityData.online.length === 0 ? (
                            <div className="flex flex-col items-center py-10 gap-2 text-gray-400">
                                <WifiOff size={28} className="opacity-40" />
                                <p className="text-sm">No one is online right now.</p>
                            </div>
                        ) : (
                            <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                                {[...activityData.online].sort((a: any, b: any) => {
                                    if (a.userId === user?.uid) return -1;
                                    if (b.userId === user?.uid) return 1;
                                    return 0;
                                }).map((u: any) => {
                                    const elapsedMs = u.sessionStart ? Date.now() - new Date(u.sessionStart).getTime() : 0;
                                    const elapsedMin = Math.floor(elapsedMs / 60_000);
                                    const elapsedStr = elapsedMin < 1 ? "Just joined" : elapsedMin < 60 ? `${elapsedMin}m` : `${Math.floor(elapsedMin / 60)}h ${elapsedMin % 60}m`;
                                    const opt = ROLE_OPTIONS.find(r => r.value === u.role) ?? ROLE_OPTIONS[0];
                                    return (
                                        <li key={u.userId} className="flex items-center gap-3 px-4 py-3">
                                            <div className="relative shrink-0">
                                                {u.photo
                                                    ? <img src={u.photo} alt={u.name} className="w-9 h-9 rounded-full object-cover ring-2 ring-emerald-400 dark:ring-emerald-500" />
                                                    : <div className="w-9 h-9 rounded-full bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-700 dark:text-emerald-400 font-bold text-sm">{(u.name || u.email || "?")[0].toUpperCase()}</div>
                                                }
                                                <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white dark:border-gray-800" />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{u.name || u.email}</p>
                                                <p className="text-xs text-gray-400 truncate">{u.email}</p>
                                            </div>
                                            {/* 👉 Poke button — hidden for self */}
                                            {u.userId !== user?.uid && (
                                                <PokeButton targetUserId={u.userId} targetName={u.name || u.email} senderId={user?.uid ?? ""} senderName={user?.displayName ?? "Admin"} senderPhoto={user?.photoURL ?? ""} />
                                            )}
                                            <div className="flex flex-col items-end gap-1 shrink-0">
                                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${opt.bg} ${opt.color}`}>
                                                    {opt.icon} {opt.label}
                                                </span>
                                                <span className="flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                                                    <Timer size={11} /> {elapsedStr}
                                                </span>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>

                    {/* 👤 Last Login — OFFLINE users only (online users are in Live Now above) */}
                    {(() => {
                        const VIEW_LABEL: Record<string, { label: string; icon: string }> = {
                            dashboard:    { label: "Dashboard",      icon: "🏠" },
                            songs:        { label: "Songs",          icon: "🎵" },
                            members:      { label: "Members",        icon: "👥" },
                            schedule:     { label: "Schedule",       icon: "📅" },
                            rehearsal:    { label: "Rehearsal View", icon: "🎤" },
                            "team-notes": { label: "Team Notes",     icon: "📝" },
                            admin:        { label: "Admin Panel",    icon: "🛡️" },
                            playground:   { label: "Playground",     icon: "🧪" },
                        };
                        // Filter: only show users NOT currently online
                        const offlineLogins = activityData.lastLogins.filter(
                            (u: any) => !activityData.online.some((o: any) => o.userId === u.userId)
                        );
                        return (
                            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                                <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
                                    <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-2">
                                        <Clock size={14} className="text-indigo-400" /> Last Login
                                    </h3>
                                    <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-700 px-2 py-0.5 rounded-full">
                                        {offlineLogins.length} offline
                                    </span>
                                </div>
                                {activityLoading && offlineLogins.length === 0 ? (
                                    <div className="flex justify-center py-8"><Loader2 size={18} className="animate-spin text-gray-400" /></div>
                                ) : offlineLogins.length === 0 ? (
                                    <div className="flex flex-col items-center py-10 gap-2 text-gray-400">
                                        <Users size={24} className="opacity-40" />
                                        <p className="text-sm">Everyone is currently online!</p>
                                    </div>
                                ) : (
                                    <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                                        {offlineLogins.map((u: any) => {
                                            const loginTs = u.lastLogin || u.lastSeen;
                                            const loginDate = loginTs ? new Date(loginTs) : null;
                                            const opt = ROLE_OPTIONS.find((r: any) => r.value === u.role) ?? ROLE_OPTIONS[0];
                                            const viewInfo = VIEW_LABEL[u.lastView] ?? { label: u.lastView ?? "Dashboard", icon: "📱" };
                                            return (
                                                <LastLoginRow
                                                    key={`last-login-${u.userId}`}
                                                    u={u}
                                                    loginDate={loginDate}
                                                    opt={opt}
                                                    viewInfo={viewInfo}
                                                />
                                            );
                                        })}
                                    </ul>
                                )}
                            </div>
                        );
                    })()}

                    {/* ── Push Coverage Card ─────────────────────────────── */}
                    {(() => {
                        const noCoverage = pushStatus.filter(u => u.deviceCount === 0);
                        const covered    = pushStatus.filter(u => u.deviceCount > 0);
                        return (
                            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                                {/* Header */}
                                <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
                                    <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-2">
                                        <WifiOff size={14} className="text-rose-400" /> Push Coverage
                                    </h3>
                                    <button
                                        onClick={fetchPushStatus}
                                        title="Refresh push status"
                                        className="p-1.5 text-gray-400 hover:text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg transition-colors"
                                    >
                                        <RefreshCw size={13} className={pushLoading ? "animate-spin" : ""} />
                                    </button>
                                </div>

                                {/* Summary stats */}
                                {pushStatus.length > 0 && (
                                    <div className="grid grid-cols-2 gap-0 border-b border-gray-100 dark:border-gray-700">
                                        <div className="px-4 py-3 text-center border-r border-gray-100 dark:border-gray-700">
                                            <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400">{covered.length}</p>
                                            <p className="text-[11px] text-gray-400 mt-0.5">✅ Push enabled</p>
                                        </div>
                                        <div className="px-4 py-3 text-center">
                                            <p className={`text-xl font-bold ${noCoverage.length > 0 ? "text-rose-500" : "text-gray-400"}`}>{noCoverage.length}</p>
                                            <p className="text-[11px] text-gray-400 mt-0.5">⚠️ No device registered</p>
                                        </div>
                                    </div>
                                )}

                                {/* Member list */}
                                {pushLoading && pushStatus.length === 0 ? (
                                    <div className="flex justify-center py-8"><Loader2 size={18} className="animate-spin text-gray-400" /></div>
                                ) : pushStatus.length === 0 ? (
                                    <div className="text-center py-8 text-sm text-gray-400">No data available.</div>
                                                                ) : (
                                    <ul className="divide-y divide-gray-100 dark:divide-gray-700 max-h-80 overflow-y-auto"
                                        style={{ scrollbarWidth: "thin", scrollbarColor: "rgba(0,0,0,0.15) transparent" }}>
                                        {pushStatus.map((u: any) => {
                                            const opt = ROLE_OPTIONS.find(r => r.value === u.role) ?? ROLE_OPTIONS[0];
                                            const hasDevices = u.deviceCount > 0;

                                            // Prompt status badge
                                            const promptBadge = (() => {
                                                if (hasDevices) return { label: "\u2705 Enabled", cls: "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400" };
                                                if (u.browserBlocked) return { label: "\uD83D\uDEAB Blocked", cls: "bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400" };
                                                if (u.lastPromptType === "forced_modal") return { label: "\u26A0\uFE0F Forced modal seen", cls: "bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400" };
                                                if (u.skipCount >= 1) return { label: `\u23ED Skipped ${u.skipCount}\u00D7`, cls: "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400" };
                                                return { label: "\u2753 Never prompted", cls: "bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400" };
                                            })();

                                            const lastSeen = u.lastSeenAt?._seconds
                                                ? new Date(u.lastSeenAt._seconds * 1000).toLocaleDateString("en", { month: "short", day: "numeric" })
                                                : null;

                                            return (
                                                <li key={u.email} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
                                                    {u.photo
                                                        ? <img src={u.photo} alt={u.name || u.email} className="w-8 h-8 rounded-full object-cover shrink-0" />
                                                        : <div className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-gray-500 font-bold text-xs shrink-0">{(u.name || u.email || "?")[0].toUpperCase()}</div>
                                                    }
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{u.name || u.email}</p>
                                                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                                            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${promptBadge.cls}`}>
                                                                {promptBadge.label}
                                                            </span>
                                                            {lastSeen && (
                                                                <span className="text-[10px] text-gray-400">seen {lastSeen}</span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    {hasDevices ? (
                                                        <span className="flex items-center gap-1 px-2 py-1 rounded-full bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 text-[11px] font-bold shrink-0">
                                                            <Wifi size={11} /> {u.deviceCount}
                                                        </span>
                                                    ) : (
                                                        <span className="flex items-center gap-1 px-2 py-1 rounded-full bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 text-[11px] font-bold shrink-0">
                                                            <WifiOff size={11} /> 0
                                                        </span>
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}

                                {/* Legend */}
                                <div className="px-4 py-3 border-t border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 space-y-1">
                                    <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1.5">Status Legend</p>
                                    {[
                                        { label: "\u2705 Enabled", desc: "Notifications on — will receive all alerts" },
                                        { label: "\uD83D\uDEAB Blocked", desc: "Browser is hard-blocked — must change in browser settings" },
                                        { label: "\u26A0\uFE0F Forced modal seen", desc: "Saw the blocking modal (skipped 2+ times)" },
                                        { label: "\u23ED Skipped N\u00D7", desc: "Dismissed the banner — hasn't enabled yet" },
                                        { label: "\u2753 Never prompted", desc: "Hasn't seen any prompt yet" },
                                    ].map(({ label, desc }) => (
                                        <p key={label} className="text-[10px] text-gray-400 leading-snug">
                                            <span className="font-semibold text-gray-500 dark:text-gray-300">{label}</span> — {desc}
                                        </p>
                                    ))}
                                </div>
                            </div>
                        );
                    })()}
                </div>
            )}

            {/* ── What's New Preview Modal ─────────────────────────────────── */}
            {previewBroadcast && (
                <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4" onClick={() => setPreviewBroadcast(null)}>
                    <div className="relative bg-gray-900 border border-gray-700/60 rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden" onClick={e => e.stopPropagation()}>
                        {/* Header gradient strip */}
                        <div className="h-1.5 w-full bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500" />

                        {/* Preview badge */}
                        <div className="flex items-center justify-between px-5 pt-4 pb-0">
                            <span className="text-[10px] font-bold tracking-widest text-indigo-400 uppercase">Preview — what your team sees</span>
                            <button onClick={() => setPreviewBroadcast(null)} className="p-1 text-gray-500 hover:text-gray-300 rounded-lg transition-colors">
                                <X size={14} />
                            </button>
                        </div>

                        <div className="px-6 pt-4 pb-8 space-y-5">

                            {previewBroadcast.type === "maintenance" ? (
                                /* ── Maintenance Preview ── */
                                <div className="text-center space-y-5 py-2">
                                    <div className="relative mx-auto w-20 h-20">
                                        <img src="/icon-192x192.png" alt="WorshipFlow" className="w-20 h-20" />
                                        <div className="absolute -top-1.5 -right-1.5 w-7 h-7 rounded-full bg-amber-500/70 flex items-center justify-center animate-bounce" style={{ animationDuration: "1.5s" }}>
                                            <Wrench size={13} className="text-white" />
                                        </div>
                                    </div>
                                    <div>
                                        <h2 className="text-lg font-bold text-white">{previewBroadcast.title}</h2>
                                        {previewBroadcast.message && <p className="text-sm text-gray-400 mt-1">{previewBroadcast.message}</p>}
                                    </div>
                                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amber-500/10 border border-amber-500/20">
                                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                                        <span className="text-xs text-amber-400 font-medium">Maintenance in progress</span>
                                    </div>
                                    <button className="flex items-center gap-2 mx-auto px-5 py-2 rounded-xl bg-gray-800 border border-gray-700 text-gray-400 text-sm font-medium opacity-60 cursor-default">
                                        <svg width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
                                        Sign out
                                    </button>
                                </div>
                            ) : (
                                /* ── What's New Preview ── */
                                <>
                                    <div className="flex items-start gap-4">
                                        <div className="relative shrink-0 w-14 h-14">
                                            <img src="/icon-192x192.png" alt="WorshipFlow" className="w-14 h-14" />
                                            <div className="absolute -top-2 -right-2 w-8 h-8 rounded-full bg-indigo-500/70 flex items-center justify-center animate-bounce" style={{ animationDuration: "1.8s" }}>
                                                <Sparkles size={14} className="text-white" />
                                            </div>
                                        </div>
                                        <div>
                                            <p className="text-[11px] text-indigo-400 font-bold uppercase tracking-wider mb-0.5">What's New</p>
                                            <h2 className="text-lg font-bold text-white leading-tight">{previewBroadcast.title}</h2>
                                        </div>
                                    </div>
                                    {previewBroadcast.message && <p className="text-sm text-gray-400 leading-relaxed">{previewBroadcast.message}</p>}
                                    {previewBroadcast.bulletPoints?.filter(Boolean).length > 0 && (
                                        <ul className="space-y-2.5">
                                            {previewBroadcast.bulletPoints.filter(Boolean).map((point: string, i: number) => (
                                                <li key={i} className="flex items-start gap-3">
                                                    <span className="shrink-0 w-5 h-5 rounded-full bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center mt-0.5">
                                                        <svg width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24" className="text-indigo-400"><path d="M5 13l4 4L19 7" /></svg>
                                                    </span>
                                                    <span className="text-sm text-gray-300 leading-snug">{point}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                    <button className="w-full py-3 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 text-white font-semibold text-sm shadow-lg opacity-70 cursor-default flex items-center justify-center gap-2"><ThumbsUp size={14} /> Got it!</button>
                                </>
                            )}
                            <p className="text-center text-[10px] text-gray-600">Preview only — no action taken</p>
                        </div>
                    </div>
                </div>
            )}

            {/* ── APPEARANCE TAB ─────────────────────────────────────────────── */}
            {activeTab === "appearance" && (
                <div className="space-y-6">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-indigo-100 dark:bg-indigo-900/40 flex items-center justify-center shrink-0">
                            <Palette size={18} className="text-indigo-600 dark:text-indigo-400" />
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-gray-900 dark:text-white">App Theme</h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Choose a look & feel. Saved to this device only.</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        {/* Default Purple */}
                        <button onClick={() => setTheme("default")}
                            className={`text-left rounded-2xl border-2 overflow-hidden transition-all duration-200 ${theme === "default" ? "border-indigo-500 shadow-lg shadow-indigo-500/20" : "border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-indigo-600"}`}>
                            <div className="h-28 w-full relative overflow-hidden" style={{ background: "linear-gradient(135deg,#0e0f1a 0%,#1a1b2e 50%,#0f0f20 100%)" }}>
                                <div className="absolute inset-0 p-3 flex flex-col gap-2">
                                    <div className="flex gap-1.5">
                                        <div className="w-16 h-2.5 rounded-full bg-indigo-500/80" /><div className="w-10 h-2.5 rounded-full bg-indigo-900/60" />
                                    </div>
                                    <div className="flex gap-2 mt-1">
                                        <div className="w-14 h-10 rounded-xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center"><div className="w-4 h-4 rounded-full bg-indigo-500/70" /></div>
                                        <div className="flex-1 space-y-1.5"><div className="h-2 w-3/4 rounded-full bg-white/10" /><div className="h-2 w-1/2 rounded-full bg-white/6" /></div>
                                    </div>
                                    <div className="flex gap-1 mt-1">
                                        <div className="h-1.5 flex-1 rounded-full bg-indigo-600/50" /><div className="h-1.5 flex-1 rounded-full bg-violet-600/40" /><div className="h-1.5 flex-1 rounded-full bg-indigo-900/40" />
                                    </div>
                                </div>
                                <div className="absolute bottom-2 left-3 flex gap-1.5">
                                    <span className="w-3 h-3 rounded-full bg-indigo-500" /><span className="w-3 h-3 rounded-full bg-violet-600" /><span className="w-3 h-3 rounded-full" style={{ background: "#1a1b2e" }} />
                                </div>
                            </div>
                            <div className="p-4 bg-white dark:bg-gray-800">
                                <div className="flex items-start justify-between">
                                    <div><p className="text-sm font-bold text-gray-900 dark:text-white">Default Purple</p><p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Dark indigo · Violet accents</p></div>
                                    {theme === "default" && <CheckCircle2 size={18} className="text-indigo-500 shrink-0 mt-0.5" />}
                                </div>
                            </div>
                        </button>

                        {/* Luxury Black */}
                        <button onClick={() => setTheme("luxury")}
                            className={`text-left rounded-2xl border-2 overflow-hidden transition-all duration-200 ${theme === "luxury" ? "border-blue-500/70 shadow-lg shadow-blue-500/15" : "border-gray-200 dark:border-gray-700 hover:border-blue-400/50 dark:hover:border-blue-600/40"}`}>
                            <div className="h-28 w-full relative overflow-hidden" style={{ background: "linear-gradient(135deg,#000 0%,#0c0c0c 60%,#050505 100%)" }}>
                                <div className="absolute inset-0 p-3 flex flex-col gap-2">
                                    <div className="flex gap-1.5">
                                        <div className="w-16 h-2.5 rounded-full" style={{ background: "rgba(59,130,246,.85)" }} /><div className="w-10 h-2.5 rounded-full" style={{ background: "rgba(59,130,246,.2)" }} />
                                    </div>
                                    <div className="flex gap-2 mt-1">
                                        <div className="w-14 h-10 rounded-xl border flex items-center justify-center" style={{ background: "rgba(59,130,246,.08)", borderColor: "rgba(59,130,246,.3)" }}><div className="w-4 h-4 rounded-full" style={{ background: "rgba(59,130,246,.7)" }} /></div>
                                        <div className="flex-1 space-y-1.5"><div className="h-2 w-3/4 rounded-full" style={{ background: "rgba(255,255,255,.08)" }} /><div className="h-2 w-1/2 rounded-full" style={{ background: "rgba(255,255,255,.04)" }} /></div>
                                    </div>
                                    <div className="flex gap-1 mt-1">
                                        <div className="h-1.5 flex-1 rounded-full" style={{ background: "rgba(59,130,246,.65)" }} /><div className="h-1.5 flex-1 rounded-full" style={{ background: "rgba(59,130,246,.35)" }} /><div className="h-1.5 flex-1 rounded-full" style={{ background: "rgba(59,130,246,.15)" }} />
                                    </div>
                                </div>
                                <div className="absolute bottom-2 left-3 flex gap-1.5">
                                    <span className="w-3 h-3 rounded-full" style={{ background: "#60a5fa" }} /><span className="w-3 h-3 rounded-full" style={{ background: "#2563eb" }} /><span className="w-3 h-3 rounded-full border" style={{ background: "#0c0c0c", borderColor: "rgba(59,130,246,.4)" }} />
                                </div>
                                <div className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide" style={{ background: "rgba(59,130,246,.12)", border: "1px solid rgba(59,130,246,.4)", color: "#60a5fa" }}>✦ LUXURY</div>
                            </div>
                            <div className="p-4 bg-white dark:bg-gray-800">
                                <div className="flex items-start justify-between">
                                    <div><p className="text-sm font-bold text-gray-900 dark:text-white">Luxury Black</p><p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">True black · Electric Blue accents</p></div>
                                    {theme === "luxury" && <CheckCircle2 size={18} className="shrink-0 mt-0.5 text-blue-400" />}
                                </div>
                            </div>
                        </button>

                        {/* Blush */}
                        <button onClick={() => setTheme("blush")}
                            className={`text-left rounded-2xl border-2 overflow-hidden transition-all duration-200 ${theme === "blush" ? "border-pink-500/70 shadow-lg" : "border-gray-200 dark:border-gray-700 hover:border-pink-400/50 dark:hover:border-pink-600/40"}`}
                            style={theme === "blush" ? { boxShadow: "0 8px 24px rgba(236,72,153,0.18)" } : {}}>
                            <div className="h-28 w-full relative overflow-hidden" style={{ background: "linear-gradient(135deg,#000 0%,#0c0005 60%,#050005 100%)" }}>
                                <div className="absolute inset-0 p-3 flex flex-col gap-2">
                                    <div className="flex gap-1.5">
                                        <div className="w-16 h-2.5 rounded-full" style={{ background: "rgba(236,72,153,.85)" }} /><div className="w-10 h-2.5 rounded-full" style={{ background: "rgba(236,72,153,.2)" }} />
                                    </div>
                                    <div className="flex gap-2 mt-1">
                                        <div className="w-14 h-10 rounded-xl border flex items-center justify-center" style={{ background: "rgba(236,72,153,.08)", borderColor: "rgba(236,72,153,.3)" }}><div className="w-4 h-4 rounded-full" style={{ background: "rgba(236,72,153,.7)" }} /></div>
                                        <div className="flex-1 space-y-1.5"><div className="h-2 w-3/4 rounded-full" style={{ background: "rgba(255,255,255,.08)" }} /><div className="h-2 w-1/2 rounded-full" style={{ background: "rgba(255,255,255,.04)" }} /></div>
                                    </div>
                                    <div className="flex gap-1 mt-1">
                                        <div className="h-1.5 flex-1 rounded-full" style={{ background: "rgba(236,72,153,.75)" }} /><div className="h-1.5 flex-1 rounded-full" style={{ background: "rgba(219,39,119,.45)" }} /><div className="h-1.5 flex-1 rounded-full" style={{ background: "rgba(157,23,77,.3)" }} />
                                    </div>
                                </div>
                                <div className="absolute bottom-2 left-3 flex gap-1.5">
                                    <span className="w-3 h-3 rounded-full" style={{ background: "#f472b6" }} /><span className="w-3 h-3 rounded-full" style={{ background: "#ec4899" }} /><span className="w-3 h-3 rounded-full" style={{ background: "#fbcfe8" }} />
                                </div>
                                <div className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide" style={{ background: "rgba(236,72,153,.12)", border: "1px solid rgba(236,72,153,.4)", color: "#f472b6" }}>✦ BLUSH</div>
                            </div>
                            <div className="p-4 bg-white dark:bg-gray-800">
                                <div className="flex items-start justify-between">
                                    <div><p className="text-sm font-bold text-gray-900 dark:text-white">Blush</p><p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">True black · Deep Rose accents</p></div>
                                    {theme === "blush" && <CheckCircle2 size={18} className="shrink-0 mt-0.5" style={{ color: "#f472b6" }} />}
                                </div>
                            </div>
                        </button>
                    </div>

                    <div className={`flex items-center gap-3 px-4 py-3.5 rounded-2xl border text-sm ${
                        theme === "luxury" ? "border-blue-500/20 bg-blue-500/5 text-blue-400"
                        : theme === "blush" ? "border-pink-500/20 bg-pink-500/5 text-pink-400"
                        : "border-indigo-500/20 bg-indigo-500/5 text-indigo-600 dark:text-indigo-400"
                    }`}>
                        <span className="text-base">{theme === "luxury" ? "✦" : theme === "blush" ? "✿" : "◈"}</span>
                        <span className="font-semibold">{theme === "luxury" ? "Luxury Black" : theme === "blush" ? "Blush" : "Default Purple"}</span>
                        <span className="text-gray-500 dark:text-gray-400 font-normal">is active.</span>
                        <span className="ml-auto text-[11px] text-gray-400">Saved to device</span>
                    </div>

                    <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-gray-100 dark:bg-gray-800/60 border border-gray-200 dark:border-gray-700">
                        <Sparkles size={13} className="text-gray-400 shrink-0 mt-0.5" />
                        <p className="text-xs text-gray-500 dark:text-gray-400">Each team member can set their own theme preference — it only affects their own device.</p>
                    </div>
                </div>
            )}
        </div>
    );
}
