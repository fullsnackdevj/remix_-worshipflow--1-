import { authFetch } from "./authFetch";
import { useEffect, useState } from "react";
import { X, Heart } from "lucide-react";
import { useAuth } from "./AuthContext";

export default function WelcomeToast() {
    const { user } = useAuth();
    const [visible, setVisible] = useState(false);
    const [exiting, setExiting] = useState(false);

    useEffect(() => {
        if (!user?.uid || !user?.email) return;

        // Check Firestore (cross-device) for welcomed flag
        fetch(`/api/user-flags?userId=${user.uid}`)
            .then(r => r.json())
            .then(async flags => {
                // Already welcomed on any device before — skip
                if (flags?.welcomed) return;

                // Check if there's a live broadcast — if yes, defer welcome toast
                const broadcastRes = await authFetch(`/api/broadcasts?email=${encodeURIComponent(user.email!)}`);
                const broadcast = await broadcastRes.json();
                if (broadcast?.id) return; // Broadcast takes priority — skip for now

                // Mark as welcomed in Firestore (works on ALL devices)
                await fetch("/api/user-flags", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ userId: user.uid, welcomed: true }),
                });

                // Show the toast
                setTimeout(() => setVisible(true), 200);
            })
            .catch(() => {
                // If API fails, fall back to localStorage
                const key = `wf_welcomed_${user.uid}`;
                if (!localStorage.getItem(key)) {
                    localStorage.setItem(key, "1");
                    setTimeout(() => setVisible(true), 200);
                }
            });
    }, [user?.uid, user?.email]);

    useEffect(() => {
        if (!visible) return;
        const t = setTimeout(() => dismiss(), 5000);
        return () => clearTimeout(t);
    }, [visible]);

    const dismiss = () => {
        setExiting(true);
        setTimeout(() => { setVisible(false); setExiting(false); }, 400);
    };

    if (!visible || !user) return null;

    const firstName = user.displayName?.split(" ")[0] || user.email?.split("@")[0] || "there";

    return (
        /* Same look and position as the app's other messages: a card under the top bar */
        <div
            role="status"
            className={`fixed top-[calc(env(safe-area-inset-top,0px)+74px)] inset-x-3 sm:left-auto sm:right-4 sm:w-[360px] z-[300] flex items-center gap-2.5 p-2.5 rounded-[18px] bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-xl transition-all duration-400 ${exiting ? "opacity-0 translate-x-4" : "opacity-100 translate-x-0"}`}
            style={{ animation: exiting ? undefined : "slideInRight 0.25s ease-out" }}
        >
            <span className="shrink-0 w-8 h-8 rounded-[11px] flex items-center justify-center bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                <Heart size={18} strokeWidth={2.4} />
            </span>
            <div className="flex-1 min-w-0">
                <p className="text-[13px] font-extrabold leading-snug text-gray-900 dark:text-white break-words">Welcome, {firstName}!</p>
                <p className="text-xs leading-snug text-gray-500 dark:text-gray-400">You're now part of the WorshipFlow team.</p>
            </div>
            <button
                onClick={dismiss}
                className="shrink-0 p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors"
                aria-label="Dismiss"
            >
                <X size={16} />
            </button>
        </div>
    );
}
