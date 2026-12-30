// An invite link, worshipflow.dev/join/{church}. The church is remembered through
// Google sign-in, then the address is tidied back to the app's front page.
const KEY = "wf_join";

const found = typeof window !== "undefined" ? window.location.pathname.match(/^\/join\/([a-z0-9-]+)\/?$/) : null;
if (found) {
    try { localStorage.setItem(KEY, found[1]); } catch { /* private browsing */ }
    window.history.replaceState(null, "", "/");
}
let current: string | null = found?.[1] ?? null;
try { current = current || localStorage.getItem(KEY); } catch { /* private browsing */ }

/** The church from the invite link, or null without one. */
export const joinChurch = () => current;

export function clearJoin() {
    current = null;
    try { localStorage.removeItem(KEY); } catch { /* private browsing */ }
}

/** The church's name for the join page; null when the link is not valid. */
export const joinName = async (): Promise<string | null> => {
    if (!current) return null;
    try {
        const res = await fetch(`/api/churches/public/${current}`);
        return res.ok ? (await res.json()).name ?? null : null;
    } catch { return null; }
};
