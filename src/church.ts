// Which church the signed-in person belongs to. The first church's data stays where it has
// always been; every other church reads and writes under churches/{id}/.
// Mirrors pathFor() in churchScope.ts for the screens that use the database directly.

const HOME = "project8";
const KEY = "wf_church"; // cleared with the other wf_ keys on sign-out

const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
let current = stored() || HOME;

/** Set from the sign-in check, before any screen reads data. */
export function setChurch(id?: string | null) {
    current = id || HOME;
    try { localStorage.setItem(KEY, current); } catch { /* private browsing */ }
}

/** The path of one of this church's collections, e.g. inChurch("leaves"). */
export const inChurch = (name: string) => current === HOME ? name : `churches/${current}/${name}`;

/** This person's church when it isn't the first one, else null. */
export const otherChurch = () => current === HOME ? null : current;

/** This person's church, as it appears in its invite link. */
export const myChurch = () => current;
