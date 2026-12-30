// Who may call each /api route. Used by the app (to know when to send the sign-in
// token) and by both servers. For now the servers only RECORD what they would refuse.
// Paths here have no "/api" prefix, e.g. "/songs".

export type Access = "public" | "signed-in" | "team";

export function accessNeeded(method: string, path: string): Access {
  const read = method === "GET" || method === "HEAD";
  if (method === "OPTIONS") return "public";
  if (read && path === "/auth/check") return "public";                       // asked while signing in
  if (/^\/preaching-shares\/public\/[^/]+(\/submit)?$/.test(path)) return "public"; // the preacher's link
  if (read && /^\/public-playlist\/(?!check-slug$)[^/]+$/.test(path)) return "public";
  if (read && /^\/playlist-manifest\/[^/]+$/.test(path)) return "public";
  if (read && /^\/(live-state|live-sse|live-bg-video)(\/.*)?$/.test(path)) return "public"; // OBS screen
  if (method === "POST" && path === "/auth/request") return "signed-in";     // not approved yet
  return "team";
}

/** "/members/AbC123" -> "/members/:id", so records never hold an ID or an email. */
export const routeShape = (path: string) =>
  path.split("/").map(p => (/^[a-z-]*$/.test(p) && p.length < 30 ? p : ":id")).join("/");

export interface Caller {
  email: () => Promise<string | null>;          // proven by the sign-in token
  isOnTeam: (email: string) => Promise<boolean>;
}
export interface Refusal { method: string; route: string; reason: "no sign-in" | "not on the team" }

const onTeam = new Map<string, number>();  // email -> remembered until
const written = new Map<string, number>(); // refusal -> not written again until
const MINUTE = 60_000;

export async function wouldRefuse(method: string, path: string, who: Caller, now = Date.now()): Promise<Refusal | null> {
  const need = accessNeeded(method, path);
  if (need === "public") return null;
  const refuse = (reason: Refusal["reason"]) => ({ method, route: routeShape(path), reason });
  const email = await who.email();
  if (!email) return refuse("no sign-in");
  if (need === "signed-in" || (onTeam.get(email) ?? 0) > now) return null;
  if (!(await who.isOnTeam(email))) return refuse("not on the team");
  onTeam.set(email, now + 5 * MINUTE); // saves a database read on the next requests
  return null;
}

export interface Answer { status: 401 | 403 | 503; error: string }
const ANSWERS: Record<Refusal["reason"], Answer> = {
  "no sign-in": { status: 401, error: "Please sign in again, then retry." },
  "not on the team": { status: 403, error: "Your account is not approved for this team." },
};

/**
 * Null lets the request through; anything else is the answer to send instead.
 * Refusals are also noted (each kind once an hour) so a wrongly blocked request shows up.
 * If the team list cannot be read, nothing is let through.
 */
export async function guard(method: string, path: string, who: Caller, save: (key: string, r: Refusal) => Promise<unknown>, now = Date.now()): Promise<Answer | null> {
  let r: Refusal | null;
  try { r = await wouldRefuse(method, path, who, now); }
  catch (e) {
    console.error("[access] could not check:", e);
    return { status: 503, error: "Could not check your sign-in. Please try again." };
  }
  if (!r) return null;
  const key = `${r.method} ${r.route} ${r.reason}`.replace(/\//g, "_");
  if ((written.get(key) ?? 0) <= now) {
    written.set(key, now + 60 * MINUTE);
    console.warn(`[access] refused ${r.method} ${r.route}: ${r.reason}`);
    try { await save(key, r); } catch (e) { console.error("[access] could not note it:", e); }
  }
  return ANSWERS[r.reason];
}
