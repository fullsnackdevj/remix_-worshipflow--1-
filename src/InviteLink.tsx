// The admin's own church's invite link, to send to new members.
import { Copy } from "lucide-react";
import { myChurch } from "./church";

export default function InviteLink({ onToast }: { onToast?: (t: "success" | "error", m: string) => void }) {
    const link = `${window.location.origin}/join/${myChurch()}`;
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(link);
            onToast?.("success", "Invite link copied");
        } catch { onToast?.("error", "Couldn't copy. Press and hold the link to copy it."); }
    };
    return (
        <section className="space-y-2">
            <h3 className="text-sm font-extrabold text-gray-900 dark:text-white">Invite link</h3>
            <div className="flex items-center gap-2 p-3 rounded-[18px] border border-gray-200 dark:border-gray-700">
                <p className="flex-1 min-w-0 text-[13px] break-all select-all text-gray-600 dark:text-gray-300">{link}</p>
                <button onClick={copy} className="shrink-0 min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-bold">
                    <Copy size={14} /> Copy
                </button>
            </div>
        </section>
    );
}
