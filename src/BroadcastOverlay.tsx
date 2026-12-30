import { authFetch } from "./authFetch";
import { pollWhileVisible } from "./pollWhileVisible";
import { useEffect, useState } from "react";
import { useAuth } from "./AuthContext";
import { Check, Loader2 } from "lucide-react";
import PopupCard, { popupTitle, popupText, popupPrimary } from "./PopupCard";
import SignInBackdrop from "./SignInBackdrop";

interface Broadcast {
    id: string;
    type: "maintenance" | "whats_new";
    title: string;
    message: string;
    bulletPoints: string[];
    active: boolean;
    targetEmails: string[];
    dismissedBy: string[];
    createdAt?: string;
    scheduledEnd?: string;
}

export default function BroadcastOverlay() {
    const { user, isAdmin, logOut } = useAuth();
    const [broadcast, setBroadcast] = useState<Broadcast | null>(null);
    const [dismissing, setDismissing] = useState(false);
    // Start true so we block the dashboard until the check resolves.
    // Admins skip everything so we default to false for them immediately.
    const [isChecking, setIsChecking] = useState(!isAdmin);

    const MIN_LOAD_MS = 4000; // minimum splash duration in ms

    useEffect(() => {
        // Admins are never blocked, but they do get "What's New" like everyone else
        if (isAdmin) setIsChecking(false);
        // Wait until Firebase has resolved the user
        if (user?.email === undefined) return;
        if (!user?.email) {
            const t = setTimeout(() => setIsChecking(false), MIN_LOAD_MS);
            return () => clearTimeout(t);
        }

        const email = user.email;

        const poll = async () => {
            try {
                const r = await authFetch(`/api/broadcasts?email=${encodeURIComponent(email)}`);
                if (!r.ok) return; // keep what is on screen
                const data = await r.json();
                const lockedOut = isAdmin && data?.type === "maintenance";
                setBroadcast(data?.id && !lockedOut ? data : null);
            } catch { /* keep existing state on network error */ }
        };

        // Initial fetch + min splash delay
        const minDelay = new Promise<void>(res => setTimeout(res, MIN_LOAD_MS));
        Promise.all([poll(), minDelay]).finally(() => setIsChecking(false));

        // ── Poll every 5 minutes — broadcasts only change when admin manually toggles them ──
        return pollWhileVisible(poll, 5 * 60_000);
    }, [user?.email, isAdmin]);

    // Take it down at its end time instead of waiting for the next check
    useEffect(() => {
        if (!broadcast?.scheduledEnd) return;
        const left = new Date(broadcast.scheduledEnd).getTime() - Date.now();
        const id = setTimeout(() => setBroadcast(null), Math.min(Math.max(left, 0), 2 ** 31 - 1));
        return () => clearTimeout(id);
    }, [broadcast]);

    // ── Still loading: render an opaque overlay so dashboard never flashes ──
    // Same look as the splash screen before it, so it reads as one loading screen.
    if (isChecking) {
        return (
            <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center">
                <SignInBackdrop />
                <div className="relative flex flex-col items-center text-center px-6">
                    <img src="/icon-192x192.png" alt="WorshipFlow" className="w-[92px] h-[92px]" />
                    <p className="mt-6 text-[28px] font-bold text-white tracking-tight">WorshipFlow</p>
                    <p className="mt-1.5 text-[13px] text-gray-300">Glorifying God in Every Flow</p>
                    <div aria-label="Loading" role="status" className="mt-9 w-7 h-7 rounded-full border-[3px] border-white/15 border-t-indigo-400 animate-spin motion-reduce:animate-none" />
                </div>
            </div>
        );
    }

    if (!broadcast) return null;

    const handleDismiss = async () => {
        if (!user?.email || broadcast.type !== "whats_new") return;
        setDismissing(true);
        await authFetch(`/api/broadcasts/${broadcast.id}/dismiss`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: user.email }),
        });
        setBroadcast(null);
    };

    // ── Under Maintenance Screen ───────────────────────────────────────────────
    if (broadcast.type === "maintenance") {
        return (
            <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center px-7">
                <SignInBackdrop />
                <div className="relative max-w-sm w-full max-h-full overflow-y-auto no-scrollbar py-8 flex flex-col items-center text-center [text-shadow:0_1px_12px_#000a]">
                    <img src="/icon-192x192.png" alt="WorshipFlow" className="w-[92px] h-[92px]" />
                    <span className="mt-6 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500/20 text-amber-300 text-xs font-extrabold">
                        <span className="w-[7px] h-[7px] rounded-full bg-current" />
                        Maintenance in progress
                    </span>
                    <h1 className="mt-3 text-2xl font-extrabold text-white tracking-tight break-words">{broadcast.title}</h1>
                    {broadcast.message && (
                        <p className="mt-3 text-[13.5px] leading-relaxed text-gray-300 break-words">{broadcast.message}</p>
                    )}
                    {/* Sign out button — so users aren't fully stuck */}
                    <button
                        onClick={logOut}
                        className="mt-7 w-full max-w-[240px] min-h-[48px] rounded-2xl bg-white/10 hover:bg-white/20 text-gray-100 text-sm font-extrabold backdrop-blur transition-colors"
                    >
                        Sign out
                    </button>
                    <p className="mt-3 text-[11.5px] text-gray-400">Please check back soon.</p>
                </div>
            </div>
        );
    }

    // ── What's New Screen ──────────────────────────────────────────────────────
    return (
        <PopupCard
            label="What's new"
            z="z-[200]"
            footer={
                <button onClick={handleDismiss} disabled={dismissing} className={popupPrimary}>
                    {dismissing ? <Loader2 size={16} className="animate-spin" /> : "Got it"}
                </button>
            }
        >
            <span className="inline-block px-2.5 py-1 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-[11.5px] font-extrabold">What's new</span>
            <h2 className={`mt-2 ${popupTitle}`}>{broadcast.title}</h2>
            {broadcast.createdAt && (
                <p className="mt-1 text-[11.5px] font-bold text-gray-500 dark:text-gray-400">
                    Updated: {(() => {
                                        const d = new Date(broadcast.createdAt!);
                                        const mm = String(d.getMonth() + 1).padStart(2, "0");
                                        const dd = String(d.getDate()).padStart(2, "0");
                                        const yy = String(d.getFullYear()).slice(2);
                                        let h = d.getHours(), ampm = h >= 12 ? "PM" : "AM";
                                        h = h % 12 || 12;
                                        const min = String(d.getMinutes()).padStart(2, "0");
                                        return `${mm}-${dd}-${yy} | ${h}:${min} ${ampm}`;
                                    })()}
                </p>
            )}
            {broadcast.message && <p className={popupText}>{broadcast.message}</p>}
            {broadcast.bulletPoints?.length > 0 && (
                <ul className="mt-4 space-y-2.5 text-left">
                    {broadcast.bulletPoints.filter(Boolean).map((point, i) => (
                        <li key={i} className="flex items-start gap-2.5">
                            <Check size={18} strokeWidth={2.4} className="shrink-0 text-indigo-500 dark:text-indigo-400" />
                            <span className="min-w-0 text-[13px] font-semibold leading-snug text-gray-700 dark:text-gray-200 break-words">{point}</span>
                        </li>
                    ))}
                </ul>
            )}
        </PopupCard>
    );
}
