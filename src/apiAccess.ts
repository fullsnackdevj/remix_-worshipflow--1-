// Who may call each /api route. Used by the app (to know when to send the sign-in
// token) and by both servers. For now the servers only RECORD what they would refuse.
// Paths here have no "/api" prefix, e.g. "/songs".

export type Access = "public" | "signed-in" | "team";

export function accessNeeded(method: string, path: string): Access {
  const read = method === "GET" || method === "HEAD";
  if (method === "OPTIONS") return "public";
  if (read && path === "/auth/check") return "public";                       // asked while signing in
  if (/^\/preaching-shares\/public\/[^/]+(\/submit)?$/.test(path)) return "public"; // the preacher's link
  if (method === "GET" && /^\/churches\/public\/[^/]+$/.test(path)) return "public"; // the invite link's church name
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

type Save = (key: string, r: { method: string; route: string; reason: string }) => Promise<unknown>;
/** Writes down a refusal, each kind once an hour, so a wrongly blocked request shows up. */
async function note(method: string, route: string, reason: string, save: Save, now: number) {
  const key = `${method} ${route} ${reason}`.replace(/\//g, "_");
  if ((written.get(key) ?? 0) > now) return;
  written.set(key, now + 60 * MINUTE);
  console.warn(`[access] refused ${method} ${route}: ${reason}`);
  try { await save(key, { method, route, reason }); } catch (e) { console.error("[access] could not note it:", e); }
}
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
  await note(r.method, r.route, r.reason, save, now);
  return ANSWERS[r.reason];
}

// ── Who the request says it is from ──────────────────────────────────────────
// Several requests name their sender. The sign-in proves who that is, so a request
// naming anyone else is refused, and the sender's role is read from the team list.

export interface Me { uid: string; email: string }
type Fields = Record<string, unknown> | null | undefined;

/** Fields that always mean "me". */
const ID_FIELDS = ["userId", "authorId", "actorUserId", "_actorUserId", "senderUserId", "designerId"];

/** The first field that names someone other than the signed-in person, if any. */
export function namesSomeoneElse(path: string, query: Fields, body: Fields, me: Me): string | null {
  const mine = (v: unknown) => v === undefined || v === null || v === ""
    || (typeof v === "string" && (v === me.uid || v.toLowerCase() === me.email.toLowerCase()));
  const ids = [...ID_FIELDS];
  if (path.startsWith("/preaching-shares")) ids.push("createdBy");
  // An email means the sender only here; elsewhere it is the person being managed
  const emails = path === "/fcm-token" || path === "/activity/heartbeat" ? ["email"]
    : path === "/help/read" ? ["userEmail"] : [];
  for (const source of [query, body]) {
    for (const field of [...ids, ...emails]) if (source && !mine(source[field])) return field;
  }
  return null;
}

/** Replaces the role a request claims for its sender with the one on the team list. */
export function useRealRole(path: string, query: Fields, body: Fields, role: string) {
  if (body && "userRole" in body) body.userRole = role;
  if (body && "role" in body && (path === "/fcm-token" || path === "/activity/heartbeat")) body.role = role;
  if (query && "role" in query && path === "/notifications") query.role = role;
  if (body && "isAdmin" in body) body.isAdmin = role === "admin" || role === "qa_specialist";
}

export interface Sender {
  me: () => Promise<Me | null>;                  // proven by the sign-in token
  role: (email: string) => Promise<string>;      // from the team list
  /** Why this role may not make the change (see apiRoles.ts), or null. */
  may?: (me: Me & { role: string }) => Promise<string | null>;
}

/**
 * For team requests, after guard(): refuses one that names another person as its sender,
 * and replaces any role it claims with the real one. Null lets it through.
 */
export async function checkSender(method: string, path: string, query: Fields, body: Fields, who: Sender, save: Save, now = Date.now()): Promise<Answer | null> {
  if (accessNeeded(method, path) !== "team") return null;
  try {
    const me = await who.me();
    if (!me) return ANSWERS["no sign-in"];
    const field = namesSomeoneElse(path, query, body, me);
    if (field) {
      await note(method, routeShape(path), `not your ${field}`, save, now);
      return { status: 403, error: "This was sent for a different account. Please reload and sign in again." };
    }
    const writes = method !== "GET" && method !== "HEAD";
    const claims = (body && ("userRole" in body || "role" in body || "isAdmin" in body)) || (query && "role" in query);
    if (!claims && !(writes && who.may)) return null;
    const role = await who.role(me.email);
    // The role check comes first: it must see the body as sent (a role being given to someone else)
    const why = writes ? await who.may?.({ ...me, role }) : null;
    if (why) {
      await note(method, routeShape(path), "role not allowed", save, now);
      return { status: 403, error: why };
    }
    useRealRole(path, query, body, role);
    return null;
  } catch (e) {
    console.error("[access] could not check the sender:", e);
    return { status: 503, error: "Could not check your sign-in. Please try again." };
  }
}
