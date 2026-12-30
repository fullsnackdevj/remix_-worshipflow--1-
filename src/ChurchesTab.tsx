// The main admin's list of churches: invite links, admins and who is waiting.
import { useEffect, useState, type FormEvent } from "react";
import { Copy, Plus } from "lucide-react";
import { authFetch } from "./authFetch";

interface Church { id: string; name: string; members: number; waiting: number; admin: string; main: boolean }

export default function ChurchesTab({ onToast }: { onToast?: (t: "success" | "error", m: string) => void }) {
    const [churches, setChurches] = useState<Church[] | null>(null);
    const [error, setError] = useState("");
    const [adding, setAdding] = useState(false);
    const [name, setName] = useState("");
    const [adminEmail, setAdminEmail] = useState("");
    const [saving, setSaving] = useState(false);

    const load = async () => {
        setError("");
        try {
            const res = await authFetch("/api/churches");
            const data = await res.json();
            if (!res.ok) throw new Error(data.error);
            setChurches(data);
        } catch (e: any) { setError(e?.message || "Couldn't load the churches."); }
    };
    useEffect(() => { load(); }, []);

    const add = async (e: FormEvent) => {
        e.preventDefault();
        setSaving(true);
        try {
            const res = await authFetch("/api/churches", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name, adminEmail }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error);
            onToast?.("success", `${data.name} added. Send its admin the invite link.`);
            setName(""); setAdminEmail(""); setAdding(false);
            load();
        } catch (e: any) { onToast?.("error", e?.message || "Couldn't add the church."); }
        finally { setSaving(false); }
    };

    const copy = async (id: string) => {
        const link = `${window.location.origin}/join/${id}`;
        try {
            await navigator.clipboard.writeText(link);
            onToast?.("success", "Invite link copied");
        } catch { onToast?.("error", `Copy this link: ${link}`); }
    };

    const field = "w-full min-h-[44px] px-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white";

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-extrabold text-gray-900 dark:text-white">Churches</h3>
                <button onClick={() => setAdding(a => !a)}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-extrabold">
                    <Plus size={15} /> {adding ? "Close" : "Add church"}
                </button>
            </div>

            {adding && (
                <form onSubmit={add} className="p-4 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 space-y-3">
                    <label className="block text-[12.5px] font-bold text-gray-700 dark:text-gray-300 space-y-1">Church name
                        <input required value={name} onChange={e => setName(e.target.value)} className={field} />
                    </label>
                    <label className="block text-[12.5px] font-bold text-gray-700 dark:text-gray-300 space-y-1">Admin's Google email
                        <input required type="email" value={adminEmail} onChange={e => setAdminEmail(e.target.value)} className={field} />
                    </label>
                    <button disabled={saving} className="w-full min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-sm font-extrabold">
                        {saving ? "Adding..." : "Add church"}
                    </button>
                </form>
            )}

            {error && (
                <div role="alert" className="flex items-center justify-between gap-3 bg-red-500/5 border border-red-500/20 rounded-2xl px-4 py-3">
                    <p className="text-sm text-red-500">{error}</p>
                    <button onClick={load} className="text-sm font-semibold text-red-500 underline">Retry</button>
                </div>
            )}
            {!error && !churches && <p className="text-sm text-gray-500">Loading churches...</p>}

            {churches && (
                <ul className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                    {churches.map(c => (
                        <li key={c.id} className="flex items-center gap-3 px-3.5 py-3">
                            <span className="shrink-0 w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-300 font-extrabold flex items-center justify-center">{c.name[0]?.toUpperCase()}</span>
                            <span className="flex-1 min-w-0">
                                <span className="block text-sm font-extrabold text-gray-900 dark:text-white truncate">{c.name}</span>
                                <span className="block text-[12.5px] text-gray-500 dark:text-gray-400">
                                    {c.members} {c.members === 1 ? "member" : "members"}
                                    {c.waiting > 0 && <span className="font-extrabold text-amber-600 dark:text-amber-400"> · {c.waiting} waiting</span>}
                                </span>
                                <span className="block text-[12.5px] text-gray-500 dark:text-gray-400 truncate">{c.main ? "Main church" : c.admin ? `Admin: ${c.admin}` : "No admin"}</span>
                            </span>
                            <button onClick={() => copy(c.id)} aria-label={`Copy invite link for ${c.name}`}
                                className="shrink-0 inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-gray-100 dark:bg-gray-700 text-[12.5px] font-bold text-gray-700 dark:text-gray-200">
                                <Copy size={14} /> Link
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <p className="text-[12.5px] text-gray-500 dark:text-gray-400">You see each church's admin and member count. Their schedules, chat and notes stay private.</p>
        </div>
    );
}
