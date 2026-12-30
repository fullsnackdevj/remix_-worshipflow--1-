// Who may change what. Mirrors the buttons each role sees in the app, so the server
// refuses what the screens already hide. Reads are not limited here.

import type { Me } from "./apiAccess";

export interface Actor extends Me { role: string }
type Data = Record<string, any>;
export interface Lookup {
  /** A stored document by its path, e.g. ["members", id]. Null when there is none. */
  get: (path: string[]) => Promise<Data | null>;
  /** The signed-in person's own member profile. */
  myMember: () => Promise<Data | null>;
}

const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();
const manilaDay = (now: number) => new Date(now).toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

const NOT_YOURS = "Your role can't do this.";
const PAST = "This date has passed, so it can only be viewed.";

/** Null when allowed, otherwise the reason to show. Admin and QA can do everything except change past dates. */
export async function whyNot(method: string, path: string, body: Data, me: Actor, look: Lookup, now = Date.now()): Promise<string | null> {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
  const boss = me.role === "admin" || me.role === "qa_specialist";
  const is = (...roles: string[]) => boss || roles.includes(me.role);
  const only = (ok: boolean) => ok ? null : NOT_YOURS;
  const owns = async (doc: string[], field: string) => {
    const found = await look.get(doc);
    return !found || found[field] === me.uid; // a missing document is answered by the route itself
  };
  let m: RegExpMatchArray | null;

  // Schedules: admin, QA, worship leader, planning lead. Past dates are locked for everyone.
  if ((m = path.match(/^\/schedules(?:\/([^/]+))?(\/notify)?$/))) {
    if (!is("leader", "planning_lead")) return NOT_YOURS;
    if (m[2]) return null;
    const today = manilaDay(now);
    const old = m[1] ? await look.get(["schedules", m[1]]) : null;
    return (old?.date && old.date < today) || (body?.date && body.date < today) ? PAST : null;
  }

  // Songs and tags
  const songEditor = () => is("leader", "planning_lead", "musician", "audio_tech");
  if (/^\/songs(\/[^/]+)?$/.test(path)) return only(method === "DELETE" ? boss : songEditor());
  if (/^\/tags(\/[^/]+)?$/.test(path)) return only(method === "DELETE" ? boss : songEditor());

  // Team members: admin and QA; everyone else only their own profile
  if (path === "/members") {
    return only(boss || (lower(body?.email) === lower(me.email) && !(await look.myMember())));
  }
  if ((m = path.match(/^\/members\/([^/]+)$/))) {
    if (boss) return null;
    const mine = await look.get(["members", m[1]]);
    if (method === "DELETE" || !mine || lower(mine.email) !== lower(me.email)) return NOT_YOURS;
    if (method === "PUT" && (lower(body?.email) !== lower(mine.email)
      || (body?.status !== undefined && body.status !== (mine.status || "active")))) return "Only an admin can change your email or status.";
    return null;
  }
  if (/^\/members\/[^/]+\/(planner|events|live-stage)-access$/.test(path)) return only(boss);

  // Leave: anyone asks for themselves; only an admin decides or deletes
  if (path === "/leaves") {
    if (me.role === "admin") return null;
    const who = body?.memberId ? await look.get(["members", String(body.memberId)]) : null;
    return only(!!who && lower(who.email) === lower(me.email) && body.status === "pending");
  }
  if (/^\/leaves\/[^/]+$/.test(path)) return only(me.role === "admin");

  // Team notes and recaps: the author, or admin, QA, worship leader
  if ((m = path.match(/^\/notes\/trash\/(?:restore\/)?([^/]+)$/))) return only(is("leader") || await owns(["team_notes", m[1]], "authorId"));
  if (path === "/notes/trash") {
    // Without ids this only clears what has been in the trash for over 15 days
    for (const id of is("leader") || !Array.isArray(body?.ids) ? [] : body.ids) {
      if (!await owns(["team_notes", String(id)], "authorId")) return NOT_YOURS;
    }
    return null;
  }
  if ((m = path.match(/^\/team-notes\/([^/]+)(\/pin)?$/))) return only(is("leader") || await owns(["teamNotes", m[1]], "authorId"));

  // Chat: delete your own messages; admin and QA can delete any
  if (method === "DELETE" && (m = path.match(/^\/chat\/message\/([^/]+)$/))) {
    return only(boss || await owns(["chat_channels", String(body?.channelId), "messages", m[1]], "userId"));
  }

  // Design requests: admin, QA, Audio/Tech and Designers
  if (/^\/preaching-(drafts|shares)(\/|$)/.test(path)) {
    return only(is("audio_tech") || (await look.myMember())?.role === "Designer");
  }

  // Planner boards, lists and cards. Comments and reactions stay open to the team.
  if (/^\/planner\/(boards(\/[^/]+(\/lists|\/cards)?)?|lists\/[^/]+|cards(\/[^/]+(\/move)?)?)$/.test(path)) {
    return only(boss || !!(await look.myMember())?.plannerAccess);
  }
  return null;
}
