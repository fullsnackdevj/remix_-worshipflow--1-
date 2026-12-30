// Font and text size, chosen in Settings and saved on this device.
export const FONTS = [
    { id: "default", name: "Default", family: "Inter, system-ui, sans-serif" },
    { id: "rounded", name: "Rounded", family: "'Nunito Variable', sans-serif" },
    { id: "geometric", name: "Geometric", family: "Poppins, sans-serif" },
    { id: "serif", name: "Serif", family: "'Lora Variable', serif" },
    { id: "readable", name: "Easy read", family: "'Atkinson Hyperlegible', sans-serif" },
] as const;

export const SIZES = [
    { id: "small", name: "Small", sample: 13 },
    { id: "default", name: "Default", sample: 15 },
    { id: "large", name: "Large", sample: 18 },
    { id: "xlarge", name: "Extra", sample: 21 },
] as const;

type Kind = "font" | "text";
const key = (kind: Kind) => `wf_ui_${kind}`;

export function readPref(kind: Kind): string {
    try {
        const saved = localStorage.getItem(key(kind));
        const list: readonly { id: string }[] = kind === "font" ? FONTS : SIZES;
        return list.some(o => o.id === saved) ? saved! : "default";
    } catch { return "default"; }
}

function apply(kind: Kind, id: string) {
    if (id === "default") document.documentElement.removeAttribute(`data-${kind}`);
    else document.documentElement.setAttribute(`data-${kind}`, id);
}

export function savePref(kind: Kind, id: string) {
    apply(kind, id);
    try { localStorage.setItem(key(kind), id); } catch { /* noop */ }
}

// Applied as the app loads, before anything is drawn
apply("font", readPref("font"));
apply("text", readPref("text"));
