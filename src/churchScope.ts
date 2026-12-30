// Keeps each church's data apart. The first church's data stays where it has always been;
// every other church has its own space under churches/{id}/. The server talks to the
// database through this view, so one place decides where a church reads and writes.

/** The church that was here first. Its records stay at the top level. */
export const HOME_CHURCH = "project8";

// The same for everyone: the church list, server bookkeeping, and each person's own folder
const SHARED = new Set(["churches", "access_check", "live_state", "chat_rate_limits", "users"]);
// Every church reads these; only the church that added one may change it
const LIBRARY = new Set(["songs", "tags"]);
// One list for all churches, because sign-in and public links must find a record before the
// church is known. Each church sees and changes only its own.
const DIRECTORY = new Set(["approved_users", "pending_users", "preachingShares", "sharedPlaylists"]);

export class OtherChurch extends Error {
  constructor(path: string) { super(`belongs to another church: ${path}`); }
}

export interface Scope {
  church: string;
  /** The main admin may change any church's songs and tags. */
  mainAdmin?: boolean;
}

type Any = any;

/** Where a church's records live, e.g. "schedules" or "churches/abc/schedules". */
export const pathFor = (church: string, path: string) => {
  const root = path.split("/")[0];
  return church === HOME_CHURCH || SHARED.has(root) || LIBRARY.has(root) || DIRECTORY.has(root)
    ? path : `churches/${church}/${path}`;
};

export function scopedDb(db: Any, { church, mainAdmin = false }: Scope): Any {
  const rootOf = (path: string) => path.split("/")[0];
  const marked = (path: string) => LIBRARY.has(rootOf(path)) || DIRECTORY.has(rootOf(path));
  const owner = (data: Any): string => data?.churchId || HOME_CHURCH;
  const canSee = (path: string, data: Any) => !DIRECTORY.has(rootOf(path)) || owner(data) === church;
  const canChange = (path: string, data: Any) =>
    (LIBRARY.has(rootOf(path)) && mainAdmin) || owner(data) === church;
  const stamp = (data: Any) => ({ ...data, churchId: church });
  // An edit must never move a record to another church
  const keep = (data: Any) => {
    if (!data || !("churchId" in data)) return data;
    const { churchId: _ignored, ...rest } = data;
    return rest;
  };
  const check = (path: string, snap: Any) => {
    if (snap.exists && !canChange(path, snap.data())) throw new OtherChurch(path);
  };

  // Only marked records need wrapping; a church's own space is used as it is
  const docSnap = (snap: Any) => {
    const visible = snap.exists && canSee(snap.ref.path, snap.data());
    return {
      id: snap.id,
      ref: docRef(snap.ref),
      exists: visible,
      data: () => visible ? snap.data() : undefined,
      get: (field: string) => visible ? snap.get(field) : undefined,
    };
  };

  const docRef = (real: Any): Any => ({
    real,
    id: real.id,
    path: real.path,
    collection: (name: string) => real.collection(name),
    get: async () => docSnap(await real.get()),
    async set(data: Any, options?: Any) {
      check(real.path, await real.get());
      return options ? real.set(stamp(data), options) : real.set(stamp(data));
    },
    async update(data: Any) {
      check(real.path, await real.get());
      return real.update(keep(data));
    },
    async delete() {
      check(real.path, await real.get());
      return real.delete();
    },
  });

  const query = (real: Any, path: string): Any => ({
    where: (...args: unknown[]) => query(real.where(...args), path),
    orderBy: (...args: unknown[]) => query(real.orderBy(...args), path),
    limit: (n: number) => query(real.limit(n), path),
    async get() {
      const snap = await real.get();
      const docs = snap.docs.filter((d: Any) => canSee(path, d.data())).map(docSnap);
      return { docs, size: docs.length, empty: docs.length === 0, forEach: (fn: (d: Any) => void) => docs.forEach(fn) };
    },
  });

  const markedCollection = (real: Any): Any => ({
    ...query(real, real.path),
    id: real.id,
    path: real.path,
    doc: (id?: string) => docRef(id === undefined ? real.doc() : real.doc(id)),
    add: async (data: Any) => docRef(await real.add(stamp(data))),
  });

  type Kind = "set" | "update" | "delete";
  const write = (target: Any, kind: Kind, ref: Any, data?: Any, options?: Any) => {
    if (!ref.real) return options ? target[kind](ref, data, options) : kind === "delete" ? target.delete(ref) : target[kind](ref, data);
    if (kind === "delete") return target.delete(ref.real);
    if (kind === "update") return target.update(ref.real, keep(data));
    return options ? target.set(ref.real, stamp(data), options) : target.set(ref.real, stamp(data));
  };

  return {
    collection(name: string) {
      const real = db.collection(pathFor(church, name));
      return marked(name) ? markedCollection(real) : real;
    },
    doc(path: string) {
      const real = db.doc(pathFor(church, path));
      return marked(path) ? docRef(real) : real;
    },
    batch() {
      const ops: [Kind, Any, Any?, Any?][] = [];
      const batch = {
        set: (ref: Any, data: Any, options?: Any) => { ops.push(["set", ref, data, options]); return batch; },
        update: (ref: Any, data: Any) => { ops.push(["update", ref, data]); return batch; },
        delete: (ref: Any) => { ops.push(["delete", ref]); return batch; },
        async commit() {
          // Every shared record is checked before anything is written
          const guarded = ops.filter(([, ref]) => ref.real);
          for (let i = 0; i < guarded.length; i += 100) {
            const part = guarded.slice(i, i + 100);
            const snaps = await Promise.all(part.map(([, ref]) => ref.real.get()));
            part.forEach(([, ref], j) => check(ref.path, snaps[j]));
          }
          const real = db.batch();
          ops.forEach(([kind, ref, data, options]) => write(real, kind, ref, data, options));
          return real.commit();
        },
      };
      return batch;
    },
    runTransaction: (work: (tx: Any) => Promise<unknown>) => db.runTransaction((real: Any) => {
      // A transaction reads before it writes; shared records are checked against what was read
      const read = new Map<string, Any>();
      const change = (kind: Kind, ref: Any, data?: Any, options?: Any) => {
        if (ref.real) {
          const snap = read.get(ref.path);
          if (!snap) throw new Error(`read ${ref.path} in the transaction before writing it`);
          check(ref.path, snap);
        }
        write(real, kind, ref, data, options);
      };
      return work({
        async get(ref: Any) {
          if (!ref.real) return real.get(ref);
          const snap = await real.get(ref.real);
          read.set(ref.path, snap);
          return docSnap(snap);
        },
        set: (ref: Any, data: Any, options?: Any) => change("set", ref, data, options),
        update: (ref: Any, data: Any) => change("update", ref, data),
        delete: (ref: Any) => change("delete", ref),
      });
    }),
  };
}

// ── Which database view a request gets ───────────────────────────────────────
// With only one church there is nothing to keep apart, so requests use the database
// directly. The filter switches on by itself once a second church exists.

const MINUTE = 60_000;
const remembered = new Map<string, { value: any; until: number }>();
async function remember<T>(key: string, ms: number, now: number, read: () => Promise<T>): Promise<T> {
  const hit = remembered.get(key);
  if (hit && hit.until > now) return hit.value;
  const value = await read();
  remembered.set(key, { value, until: now + ms });
  return value;
}

export interface Requester {
  /** The signed-in person, or null for a public page. */
  email: string | null;
  mainAdmin?: boolean;
  /** A preacher's share link: what it saves belongs to the church that made it. */
  shareId?: string;
}

/** The church this request belongs to, and the database view to use for it. */
export async function viewFor(db: Any, who: Requester, now = Date.now()): Promise<{ church: string; db: Any }> {
  const source: [string, string] | null = who.email ? ["approved_users", who.email]
    : who.shareId ? ["preachingShares", who.shareId] : null;
  const church: string = source
    ? await remember(`${source[0]}/${source[1]}`, 5 * MINUTE, now,
      async () => (await db.collection(source[0]).doc(source[1]).get()).data()?.churchId || HOME_CHURCH)
    : HOME_CHURCH;
  const several = church !== HOME_CHURCH || await remember("several", MINUTE, now,
    async () => (await db.collection("churches").limit(2).get()).size > 1);
  return { church, db: several ? scopedDb(db, { church, mainAdmin: who.mainAdmin }) : db };
}

/** For tests. */
export const forgetViews = () => remembered.clear();
