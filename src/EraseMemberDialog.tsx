// Removing someone from the team: says exactly what is erased before it happens.
import { Loader2 } from "lucide-react";

const ERASED = ["Profile, photo, phone and birthday", "Sign-in access and notification devices", "Personal notes and Bible notes", "Leave requests", "Their chat messages"];
const KEPT = ["Past schedules, shown as \u201cRemoved member\u201d", "Team notes and requests they wrote, without their name", "Songs they added to the library"];

export default function EraseMemberDialog({ name, busy, onCancel, onErase, onAccessOnly }: {
    name: string;
    busy: boolean;
    onCancel: () => void;
    onErase: () => void;
    onAccessOnly: () => void;
}) {
    const list = (title: string, items: string[]) => (
        <div>
            <h4 className="text-[13px] font-extrabold text-gray-900 dark:text-white">{title}</h4>
            <ul className="mt-1 pl-5 list-disc text-[13px] leading-relaxed text-gray-600 dark:text-gray-400">
                {items.map(i => <li key={i}>{i}</li>)}
            </ul>
        </div>
    );
    return (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/70">
            <div role="dialog" aria-modal="true" aria-labelledby="erase-title"
                className="w-full max-w-[400px] max-h-full overflow-y-auto no-scrollbar rounded-[20px] border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5 space-y-3">
                <h3 id="erase-title" className="text-lg font-extrabold text-gray-900 dark:text-white break-words">Remove {name}?</h3>
                {list("Erased for good", ERASED)}
                {list("Kept", KEPT)}
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button onClick={onCancel} disabled={busy} className="min-h-[44px] rounded-xl bg-gray-100 dark:bg-gray-700 text-sm font-bold text-gray-800 dark:text-gray-200">Cancel</button>
                    <button onClick={onErase} disabled={busy} className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-extrabold disabled:opacity-60">
                        {busy && <Loader2 size={15} className="animate-spin" />}{busy ? "Erasing..." : "Erase member"}
                    </button>
                </div>
                <button onClick={onAccessOnly} disabled={busy} className="w-full min-h-[40px] text-[13px] font-bold text-gray-500 dark:text-gray-400 underline">
                    Only remove access, keep their data
                </button>
            </div>
        </div>
    );
}
