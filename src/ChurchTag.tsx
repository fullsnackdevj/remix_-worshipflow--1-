// "Riverside" tag, so people of another church can see whose space they are in.
// The first church shows nothing.
import { useEffect, useState } from "react";
import { Church } from "lucide-react";
import { otherChurch } from "./church";

const names = new Map<string, string>();

export default function ChurchTag({ className = "" }: { className?: string }) {
    const id = otherChurch();
    const [name, setName] = useState(id ? names.get(id) ?? "" : "");
    useEffect(() => {
        if (!id || names.has(id)) return;
        fetch(`/api/churches/public/${id}`)
            .then(res => res.ok ? res.json() : null)
            .then(data => { if (data?.name) { names.set(id, data.name); setName(data.name); } })
            .catch(() => { /* offline: no tag */ });
    }, [id]);
    if (!name) return null;
    return (
        <span className={`inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 ${className}`}>
            <Church size={13} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{name}</span>
        </span>
    );
}
