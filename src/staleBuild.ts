// After an update the files an open app asks for are gone (each build renames them).
// Loading the page again picks up the new ones.

const KEY = "wf_stale_reload";

/** True for the errors browsers raise when a part of the app cannot be loaded. */
export const isMissingFile = (message: string) =>
    /dynamically imported module|importing a module script failed|error loading dynamically|preload CSS|valid JavaScript MIME type/i.test(message);

/** Reloads by itself, at most once a minute so a real fault cannot loop. Does nothing offline. */
export function reloadForUpdate(): void {
    try {
        if (!navigator.onLine) return;
        if (Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 60_000) return;
        sessionStorage.setItem(KEY, String(Date.now()));
    } catch { return; }
    window.location.reload();
}

// Vite reports every part that fails to load
if (typeof window !== "undefined") window.addEventListener("vite:preloadError", () => reloadForUpdate());
