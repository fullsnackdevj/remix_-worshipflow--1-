// Erases a person who is leaving, for the privacy promise (see PrivacyPage.tsx).
// Erased: profile, sign-in access, devices, personal and Bible notes, leave requests, chat.
// Kept without their name: past schedules and things they wrote for the team. Songs stay.
// Upcoming schedules simply lose them.
import { HOME_CHURCH } from "./churchScope";

type Any = any;
export const REMOVED = "Removed member";
const GONE_ID = "removed";

export interface Leaving {
  email: string;
  /** Their sign-in account, when they have one. */
  uid?: string | null;
}

const each = async (docs: Any[], work: (d: Any) => Promise<unknown>) => {
  for (let i = 0; i < docs.length; i += 50) await Promise.all(docs.slice(i, i + 50).map(work));
};

/**
 * @param db  the admin's view of their own church; nothing outside it is read or changed
 * @param raw the database itself, only for the person's own folder
 * @returns null when this person is not in the admin's church
 */
export async function erasePerson(db: Any, raw: Any, church: string, who: Leaving, today: string) {
  const email = who.email.trim();
  const lower = email.toLowerCase();

  const everyone = (await db.collection("members").get()).docs;
  const profiles = everyone.filter((d: Any) => String(d.data().email || "").toLowerCase() === lower);
  const access = await db.collection("approved_users").doc(email).get();
  if (!access.exists && profiles.length === 0) return null;

  // Someone who has since joined another church keeps their account and own notes
  const current = await raw.collection("approved_users").doc(email).get();
  const moved = current.exists && (current.data().churchId || HOME_CHURCH) !== church;

  const ids = new Set<string>(profiles.map((d: Any) => d.id));
  const uid = who.uid || profiles.map((d: Any) => d.data().userId).find(Boolean) || null;
  // Names are only trusted when nobody else in the church has the same one
  const others = new Set(everyone.filter((d: Any) => !ids.has(d.id)).map((d: Any) => String(d.data().name || "").trim().toLowerCase()));
  const names = new Set<string>(profiles.map((d: Any) => String(d.data().name || "").trim().toLowerCase())
    .filter((n: string) => n && !others.has(n)));
  const isName = (v: unknown) => typeof v === "string" && names.has(v.trim().toLowerCase());

  const removeWhere = async (collection: string, field: string, value: unknown) => {
    if (value === null || value === undefined || value === "") return;
    const found = await db.collection(collection).where(field, "==", value).get();
    await each(found.docs, d => d.ref.delete());
  };
  const change = async (collection: string, edit: (data: Any) => Any) => {
    const all = await db.collection(collection).get();
    await each(all.docs, async d => {
      const update = edit(d.data());
      if (update && Object.keys(update).length) await d.ref.update(update);
    });
  };

  // ── Leave requests, devices and notices ──
  for (const id of ids) await removeWhere("leaves", "memberId", id);
  await removeWhere("leaves", "userId", uid);
  if (!moved) {
    await removeWhere("fcm_tokens", "email", lower);
    await removeWhere("fcm_tokens", "userId", uid);
  }
  for (const field of ["actorUserId", "targetUserId", "recipientId"]) await removeWhere("notifications", field, uid);
  for (const p of profiles) if (names.has(String(p.data().name || "").trim().toLowerCase())) await removeWhere("notifications", "actorName", p.data().name);
  await removeWhere("notifications", "actorName", email);
  await removeWhere("pokes", "fromId", uid);
  await removeWhere("pokes", "toUserId", uid);
  await removeWhere("help_reads", "userId", uid);

  // ── Chat ──
  for (const channel of await db.collection("chat_channels").listDocuments()) {
    const messages = (await channel.collection("messages").get()).docs;
    const theirs = messages.filter((m: Any) => uid && m.data().userId === uid);
    const deleted = new Set(theirs.map((m: Any) => m.id));
    await each(theirs, m => m.ref.delete());
    // Replies quote the message they answer, so the quote goes too
    await each(messages.filter((m: Any) => !deleted.has(m.id) && deleted.has(m.data().replyTo?.id)),
      m => m.ref.update({ replyTo: { id: m.data().replyTo.id, userName: REMOVED, text: "Message removed" } }));
    if (uid) await channel.collection("seen_receipts").doc(uid).delete();
  }

  // ── Schedules ──
  const isThem = (p: Any) => !!p && (ids.has(p.memberId) || (!p.memberId && isName(p.name)));
  const nameless = (p: Any) => ({ ...p, memberId: GONE_ID, name: REMOVED, photo: "" });
  await change("schedules", s => {
    const past = String(s.date) < today;
    const people = (list: Any[]) => list.flatMap(p => isThem(p) ? (past ? [nameless(p)] : []) : [p]);
    const update: Any = {};
    if (isThem(s.worshipLeader)) update.worshipLeader = past ? nameless(s.worshipLeader) : null;
    for (const key of ["backupSingers", "musicians"]) if (s[key]?.some(isThem)) update[key] = people(s[key]);
    if (s.assignments?.some((a: Any) => a.members?.some(isThem))) {
      update.assignments = s.assignments.map((a: Any) => ({ ...a, members: people(a.members || []) }));
    }
    if (uid && s.lineupAcks?.some((a: Any) => a.userId === uid)) update.lineupAcks = s.lineupAcks.filter((a: Any) => a.userId !== uid);
    if (uid && s.created_by_uid === uid) Object.assign(update, { created_by_uid: "", created_by_name: REMOVED, created_by_photo: "" });
    return update;
  });

  // ── Rotation lists, which hold names as text ──
  await change("worship_leader_schedules", s => {
    const past = String(s.date) < today;
    const stand = past ? [REMOVED] : [];
    const update: Any = {};
    const leads = ids.has(s.worshipLeaderId);
    if (typeof s.worshipLeader === "string") {
      const parts = s.worshipLeader.split(", ");
      const next = leads ? stand : parts.flatMap((n: string) => isName(n) ? stand : [n]);
      if (next.join(", ") !== s.worshipLeader) Object.assign(update, { worshipLeader: next.join(", "), worshipLeaderId: "", worshipLeaderPhoto: "" });
    }
    for (const key of ["backupSingers", "assignedMembers", "musicians"]) {
      if (Array.isArray(s[key]) && s[key].some(isName)) update[key] = s[key].flatMap((n: string) => isName(n) ? stand : [n]);
    }
    if (s.backupSingerIds?.some((id: string) => ids.has(id))) update.backupSingerIds = s.backupSingerIds.filter((id: string) => !ids.has(id));
    return update;
  });

  // ── Saved team lineups ──
  await change("team_templates", t => {
    const update: Any = {};
    for (const [key, value] of Object.entries(t)) {
      if (Array.isArray(value) && value.some((p: Any) => ids.has(p?.memberId))) update[key] = value.filter((p: Any) => !ids.has(p?.memberId));
    }
    return update;
  });

  // ── Birthday greetings: theirs, and the ones they sent ──
  const birthdays = (await db.collection("birthday_reactions").get()).docs;
  await each(birthdays, async d => {
    const data = d.data();
    if (ids.has(data.memberId) || ids.has(d.id.split("_")[0])) return d.ref.delete();
    if (!uid) return;
    const reactions = Object.fromEntries(Object.entries(data.reactions || {}).map(([k, v]: [string, Any]) => [k, v.filter((u: string) => u !== uid)]));
    await d.ref.update({
      reactions,
      wishers: (data.wishers || []).filter((w: Any) => (w?.userId ?? w) !== uid),
      wishes: (data.wishes || []).filter((w: Any) => w.userId !== uid),
    });
  });

  if (uid) {
    const theirs = (x: Any) => x?.userId === uid || x?.authorId === uid;
    await change("lineupListens", l => l.listens?.some(theirs) ? { listens: l.listens.filter((x: Any) => !theirs(x)) } : null);
    await change("verseOfDay", v => {
      if (!Array.isArray(v.notes)) return null;
      const notes = v.notes.filter((n: Any) => !theirs(n))
        .map((n: Any) => n.replies ? { ...n, replies: n.replies.filter((r: Any) => !theirs(r)) } : n);
      return JSON.stringify(notes) === JSON.stringify(v.notes) ? null : { notes };
    });
    // Written for the team: the words stay, the name goes
    for (const collection of ["team_notes", "teamNotes", "preachingDrafts", "freedomWall", "help_suggestions"]) {
      const found = await db.collection(collection).where(collection === "help_suggestions" ? "userId" : "authorId", "==", uid).get();
      await each(found.docs, d => d.ref.update(collection === "help_suggestions"
        ? { userName: REMOVED, userPhoto: "" } : { authorName: REMOVED, authorPhoto: "" }));
    }
    for (const collection of ["user_presence", "push_prompt_status", "user_flags", "chat_rate_limits"]) {
      if (collection === "chat_rate_limits" && moved) continue;
      await db.collection(collection).doc(uid).delete();
    }
    if (!moved) await raw.recursiveDelete(raw.collection("users").doc(uid));
  }

  // ── Last, so a run that stops half way can be started again ──
  for (const p of profiles) await p.ref.delete();
  if (access.exists) await db.collection("approved_users").doc(email).delete();
  const request = await db.collection("pending_users").doc(email).get();
  if (request.exists) await request.ref.delete();

  return { uid, deleteAccount: !moved && !!uid };
}
