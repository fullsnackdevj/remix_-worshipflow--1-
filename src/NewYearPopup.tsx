import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { activeOnly } from "./activeMembers";
import { bootReady } from "./bootReady";
import { Member } from "./types";

// Shows once per person from January 1 to 7. Add ?newyear to the address to preview it any day.
const YEAR = 2027;
const inSeason = (d: Date) => d.getFullYear() === YEAR && d.getMonth() === 0 && d.getDate() <= 7;
const isPreview = () => new URLSearchParams(window.location.search).has("newyear");

// One burst of fireworks: a ring of short streaks, each ending in a spark
function Burst({ x, y, r, color, delay, rays = 14 }: { x: number; y: number; r: number; color: string; delay: number; rays?: number; key?: React.Key }) {
    return (
        <g className="ny-boom" style={{ animationDelay: `${delay}s` }}>
            {Array.from({ length: rays }, (_, i) => {
                const a = (i * 2 * Math.PI) / rays;
                const at = (q: number) => [x + Math.cos(a) * r * q, y + Math.sin(a) * r * q];
                const [x1, y1] = at(0.45), [x2, y2] = at(0.85), [cx, cy] = at(1);
                return (
                    <React.Fragment key={i}>
                        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth="3" strokeLinecap="round" />
                        <circle cx={cx} cy={cy} r="2.5" fill={color} />
                    </React.Fragment>
                );
            })}
        </g>
    );
}

const hasPhoto = (m: Member) => !!m.photo && (m.photo.startsWith("http") || m.photo.startsWith("data:image"));

// Shared and testing accounts are not people, so they stay out of the avatar row
const isAccountOnly = (m: Member) => /iclc\s*project\s*8|\btest\b/i.test(m.name ?? "");

function Avatars({ members }: { members: Member[] }) {
    const [broken, setBroken] = useState<Record<string, boolean>>({});
    // People with a photo first, so the row shows faces
    const team = activeOnly(members).filter(m => !isAccountOnly(m)).sort((a, b) => Number(hasPhoto(b)) - Number(hasPhoto(a)));
    if (team.length === 0) return null;
    const shown = team.slice(0, 7);
    const circle = "w-9 h-9 rounded-full border-2 border-[#17122b] shrink-0";
    return (
        <div className="flex justify-center -space-x-2 mt-4" aria-label={`${team.length} team members`}>
            {shown.map(m => hasPhoto(m) && !broken[m.id]
                ? <img key={m.id} src={m.photo} alt={m.name} className={`${circle} object-cover`} onError={() => setBroken(b => ({ ...b, [m.id]: true }))} />
                : <span key={m.id} title={m.name} className={`${circle} flex items-center justify-center bg-violet-600 text-white text-sm font-bold`}>{(m.name || "?")[0].toUpperCase()}</span>)}
            {team.length > shown.length && (
                <span className={`${circle} flex items-center justify-center bg-[#e6dcff] text-[#1a1033] text-xs font-bold`}>+{team.length - shown.length}</span>
            )}
        </div>
    );
}

export default function NewYearPopup({ userId, members }: { userId: string; members: Member[] }) {
    const [open, setOpen] = useState(false);
    const seenKey = `wf_newyear_${YEAR}_${userId}`;

    useEffect(() => {
        if (!userId) return;
        let timer: number | undefined;
        let gone = false;
        const check = () => {
            const seen = (() => { try { return !!localStorage.getItem(seenKey); } catch { return false; } })();
            if (isPreview() || (!seen && inSeason(new Date()))) setOpen(true);
        };
        // Wait for the welcome screen, then keep watching in case the app is open at midnight
        bootReady.then(() => {
            if (gone) return;
            check();
            timer = window.setInterval(() => { if (!isPreview()) check(); }, 30_000);
        });
        return () => { gone = true; window.clearInterval(timer); };
    }, [userId, seenKey]);

    const close = () => {
        try { localStorage.setItem(seenKey, "1"); } catch { /* storage full: it may show again */ }
        setOpen(false);
    };

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open]);

    if (!open) return null;

    return createPortal(
        <div className="ny-fade fixed inset-0 z-[10000] flex items-center justify-center p-5 bg-[#05030c]/80 backdrop-blur-sm">
            <div role="dialog" aria-modal="true" aria-labelledby="ny-title"
                className="ny-in relative w-full max-w-[350px] max-h-[92dvh] overflow-y-auto no-scrollbar rounded-[28px] bg-[#17122b] text-center text-[#f7f4ff] shadow-2xl">
                <button type="button" onClick={close} aria-label="Close"
                    className="absolute top-2.5 right-2.5 z-10 w-10 h-10 flex items-center justify-center rounded-full bg-black/40 hover:bg-black/60 text-white">
                    <X size={18} />
                </button>

                <div className="relative h-[210px] overflow-hidden" style={{ background: "radial-gradient(120% 100% at 50% 100%, #3b1a8f, #0c0822 70%)" }}>
                    <svg viewBox="0 0 390 260" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="absolute inset-0 w-full h-full">
                        <Burst x={92} y={82} r={62} color="#5ee6ff" delay={0} />
                        <Burst x={292} y={66} r={56} color="#ff7ce5" delay={0.7} />
                        <Burst x={212} y={120} r={40} color="#ffd36e" delay={1.4} rays={12} />
                        <Burst x={330} y={160} r={30} color="#a996ff" delay={1.9} rays={10} />
                        <Burst x={50} y={170} r={28} color="#ffd36e" delay={1.1} rays={10} />
                    </svg>
                    <img src="/icon-192x192.png" alt="WorshipFlow" className="absolute left-1/2 -translate-x-1/2 bottom-3.5 w-[76px] h-[76px] drop-shadow-xl" />
                </div>

                <div className="px-6 pt-5 pb-6">
                    <h2 id="ny-title" className="text-[28px] leading-tight font-bold tracking-tight">
                        Happy New Year
                        <span className="block text-[50px] leading-none mt-1 bg-clip-text text-transparent bg-gradient-to-r from-[#5ee6ff] via-[#8f8bff] to-[#ff7ce5]">{YEAR}</span>
                    </h2>
                    <p className="mt-3 text-sm leading-relaxed text-[#c9c0ea]">
                        Thank you for serving with us. May this year be full of joy, grace and new songs.
                    </p>
                    <Avatars members={members} />
                    <p className="mt-4 pt-3.5 border-t border-white/10 text-[13px] leading-relaxed text-[#c9c0ea]">
                        "You crown the year with your bounty."
                        <b className="block">Psalm 65:11</b>
                    </p>
                    <button type="button" onClick={close}
                        className="mt-4 w-full min-h-[50px] rounded-2xl font-bold text-white bg-gradient-to-b from-[#8b5cf6] to-[#6d28d9] shadow-lg shadow-violet-600/30">
                        Amen, let's go
                    </button>
                </div>
            </div>

            <style>{`
              @keyframes nyFade { from { opacity: 0; } }
              @keyframes nyIn { from { opacity: 0; transform: scale(.88) translateY(20px); } }
              @keyframes nyBoom { 0% { transform: scale(.1); opacity: 0; } 15% { opacity: 1; } 70% { opacity: .9; } 100% { transform: scale(1.15); opacity: 0; } }
              .ny-fade { animation: nyFade .25s ease both; }
              .ny-in { animation: nyIn .5s cubic-bezier(.2,1.3,.4,1) both; }
              .ny-boom { transform-box: fill-box; transform-origin: center; opacity: 0; animation: nyBoom 2.4s ease-out infinite; }
              @media (prefers-reduced-motion: reduce) {
                .ny-fade, .ny-in { animation: none; }
                .ny-boom { animation: none; opacity: .9; }
              }
            `}</style>
        </div>,
        document.body,
    );
}
