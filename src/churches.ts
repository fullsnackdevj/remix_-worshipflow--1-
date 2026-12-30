// Creating churches and listing them. Only the main admin can reach these (see the server).
// Takes the unfiltered database, since it looks across churches.
import { HOME_CHURCH, pathFor } from "./churchScope";

type Any = any;

/** The name as it appears in the invite link, e.g. "Riverside Chapel" → "riverside-chapel". */
export const slugOf = (name: string) =>
  name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

export async function listChurches(db: Any) {
  const [churches, people, waiting] = await Promise.all(
    ["churches", "approved_users", "pending_users"].map(name => db.collection(name).get()));
  const inChurch = (snap: Any, id: string) =>
    snap.docs.map((d: Any) => ({ id: d.id, ...d.data() })).filter((d: Any) => (d.churchId || HOME_CHURCH) === id);
  const found = churches.docs.map((d: Any) => ({ id: d.id, name: d.data().name || d.id }));
  if (!found.some((c: Any) => c.id === HOME_CHURCH)) found.push({ id: HOME_CHURCH, name: "ICLC Project8" });

  const list = await Promise.all(found.map(async (c: Any) => {
    const members = inChurch(people, c.id);
    const admin = members.find((m: Any) => m.role === "admin");
    let adminName = "";
    if (admin && c.id !== HOME_CHURCH) {
      const profile = await db.collection(pathFor(c.id, "members")).where("email", "==", admin.id.toLowerCase()).limit(1).get();
      adminName = profile.docs[0]?.data().name || admin.id;
    }
    return { id: c.id, name: c.name, members: members.length, waiting: inChurch(waiting, c.id).length, admin: adminName, main: c.id === HOME_CHURCH };
  }));
  return list.sort((a, b) => Number(b.main) - Number(a.main) || a.name.localeCompare(b.name));
}

export async function createChurch(db: Any, input: { name?: unknown; adminEmail?: unknown }) {
  const name = String(input.name ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const email = String(input.adminEmail ?? "").trim().toLowerCase();
  const id = slugOf(name);
  if (!id) return { status: 400, body: { error: "Give the church a name." } };
  if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email)) return { status: 400, body: { error: "Enter the admin's Google email." } };
  if (id === HOME_CHURCH || (await db.collection("churches").doc(id).get()).exists) {
    return { status: 409, body: { error: "A church with that name already exists." } };
  }
  if ((await db.collection("approved_users").doc(email).get()).exists) {
    return { status: 409, body: { error: "That person already belongs to a church. Choose another admin." } };
  }
  const now = new Date().toISOString();
  await db.collection("churches").doc(id).set({ name, slug: id, createdAt: now });
  await db.collection("approved_users").doc(email).set({ email, role: "admin", churchId: id, approvedAt: now });
  await db.collection("pending_users").doc(email).delete();
  return { status: 201, body: { id, name } };
}

/**
 * The church an access request is for: the invite link's, else the one already asked
 * for, else the first church. Clears a request left with another church.
 */
export async function requestedChurch(db: Any, email: string, asked: unknown): Promise<string> {
  const pending = db.collection("pending_users").doc(email);
  const before = await pending.get();
  const earlier: string | null = before.exists ? before.data().churchId || HOME_CHURCH : null;
  const id = typeof asked === "string" && asked === slugOf(asked) && asked
    && (asked === HOME_CHURCH || (await db.collection("churches").doc(asked).get()).exists) ? asked : null;
  if (id && earlier && id !== earlier) await pending.delete();
  return id ?? earlier ?? HOME_CHURCH;
}
