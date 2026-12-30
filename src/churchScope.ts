// Keeps each church's records apart. The server talks to the database through this wrapper,
// so one place decides what a church can see and change, not hundreds of routes.
// It covers the calls the server makes: collection, doc, where, orderBy, limit, get, add,
// set, update, delete, batch and runTransaction.

/** Records saved before churches existed carry no mark and belong here. */
export const HOME_CHURCH = "project8";

// Not tied to a church: the tag list, the church list, server bookkeeping, and each
// person's own folder (already limited to its owner by the sender check)
const SHARED = new Set(["tags", "churches", "access_check", "live_state", "chat_rate_limits", "users"]);
// Every church reads these; only the church that added one may change it
const LIBRARY = new Set(["songs"]);
// Fixed names that every church would otherwise share, such as a date
const KEYED = new Set(["verseOfDay", "assembly_cooldown", "live_stage", "event_manager"]);

export class OtherChurch extends Error {
  constructor(path: string) { super(`belongs to another church: ${path}`); }
}

export interface Scope {
  church: string;
  /** The main admin may change any church's songs. */
  mainAdmin?: boolean;
}

type Any = any;

export function scopedDb(db: Any, { church, mainAdmin = false }: Scope): Any {
  const home = church === HOME_CHURCH;
  const owner = (data: Any): string => data?.churchId || HOME_CHURCH;

  const rootOf = (path: string) => path.split("/")[0];
  const canSee = (root: string, data: Any) => SHARED.has(root) || LIBRARY.has(root) || owner(data) === church;
  const canChange = (root: string, data: Any) =>
    SHARED.has(root) || (LIBRARY.has(root) && mainAdmin) || owner(data) === church;
  const stamp = (root: string, data: Any) => SHARED.has(root) ? data : { ...data, churchId: church };
  // An edit must never move a record to another church
  const keep = (root: string, data: Any) => {
    if (SHARED.has(root) || !data || !("churchId" in data)) return data;
    const { churchId: _ignored, ...rest } = data;
    return rest;
  };
  const check = (ref: Any, snap: Any) => {
    if (snap.exists && !canChange(rootOf(ref.path), snap.data())) throw new OtherChurch(ref.path);
  };

  const docSnap = (snap: Any) => {
    const visible = snap.exists && canSee(rootOf(snap.ref.path), snap.data());
    return {
      id: snap.id,
      ref: docRef(snap.ref),
      exists: visible,
      data: () => visible ? snap.data() : undefined,
      get: (field: string) => visible ? snap.get(field) : undefined,
    };
  };

  const docRef = (real: Any): Any => {
    const root = rootOf(real.path);
    return {
      real,
      id: real.id,
      path: real.path,
      collection: (name: string) => collectionRef(real.collection(name)),
      get: async () => docSnap(await real.get()),
      async set(data: Any, options?: Any) {
        check(real, await real.get());
        return options ? real.set(stamp(root, data), options) : real.set(stamp(root, data));
      },
      async update(data: Any) {
        check(real, await real.get());
        return real.update(keep(root, data));
      },
      async delete() {
        check(real, await real.get());
        return real.delete();
      },
    };
  };

  // `plain`: no sorting or ranges, so the database can filter by church without an index
  const query = (real: Any, root: string, plain: boolean): Any => ({
    where: (field: string, op: string, value: unknown) =>
      query(real.where(field, op, value), root, plain && (op === "==" || op === "in" || op === "array-contains")),
    orderBy: (...args: unknown[]) => query(real.orderBy(...args), root, false),
    limit: (n: number) => query(real.limit(n), root, plain),
    limitToLast: (n: number) => query(real.limitToLast(n), root, plain),
    async get() {
      // The home church cannot ask the database for its mark: older records have none
      const narrowed = plain && !home && !SHARED.has(root) && !LIBRARY.has(root)
        ? real.where("churchId", "==", church) : real;
      const snap = await narrowed.get();
      const docs = snap.docs.filter((d: Any) => canSee(root, d.data())).map(docSnap);
      return { docs, size: docs.length, empty: docs.length === 0, forEach: (fn: (d: Any) => void) => docs.forEach(fn) };
    },
  });

  const collectionRef = (real: Any): Any => {
    const root = rootOf(real.path);
    return {
      ...query(real, root, true),
      id: real.id,
      path: real.path,
      doc(id?: string) {
        if (id === undefined) return docRef(real.doc());
        return docRef(real.doc(!home && KEYED.has(real.path) ? `${church}_${id}` : id));
      },
      add: async (data: Any) => docRef(await real.add(stamp(root, data))),
    };
  };

  const write = (target: Any, kind: "set" | "update" | "delete", ref: Any, data?: Any, options?: Any) => {
    const root = rootOf(ref.path);
    if (kind === "delete") return target.delete(ref.real);
    if (kind === "update") return target.update(ref.real, keep(root, data));
    return options ? target.set(ref.real, stamp(root, data), options) : target.set(ref.real, stamp(root, data));
  };

  return {
    collection: (name: string) => collectionRef(db.collection(name)),
    doc: (path: string) => docRef(db.doc(path)),
    batch() {
      const ops: ["set" | "update" | "delete", Any, Any?, Any?][] = [];
      const batch = {
        set: (ref: Any, data: Any, options?: Any) => { ops.push(["set", ref, data, options]); return batch; },
        update: (ref: Any, data: Any) => { ops.push(["update", ref, data]); return batch; },
        delete: (ref: Any) => { ops.push(["delete", ref]); return batch; },
        async commit() {
          // Every record is checked before any of them is written
          for (let i = 0; i < ops.length; i += 100) {
            const part = ops.slice(i, i + 100);
            const snaps = await Promise.all(part.map(([, ref]) => ref.real.get()));
            part.forEach(([, ref], j) => check(ref.real, snaps[j]));
          }
          const real = db.batch();
          ops.forEach(([kind, ref, data, options]) => write(real, kind, ref, data, options));
          return real.commit();
        },
      };
      return batch;
    },
    runTransaction: (work: (tx: Any) => Promise<unknown>) => db.runTransaction((real: Any) => {
      // A transaction reads before it writes; writes are checked against what was read
      const read = new Map<string, Any>();
      const guarded = (kind: "set" | "update" | "delete", ref: Any, data?: Any, options?: Any) => {
        const snap = read.get(ref.path);
        if (!snap) throw new Error(`read ${ref.path} in the transaction before writing it`);
        check(ref.real, snap);
        write(real, kind, ref, data, options);
      };
      return work({
        async get(ref: Any) {
          const snap = await real.get(ref.real);
          read.set(ref.path, snap);
          return docSnap(snap);
        },
        set: (ref: Any, data: Any, options?: Any) => guarded("set", ref, data, options),
        update: (ref: Any, data: Any) => guarded("update", ref, data),
        delete: (ref: Any) => guarded("delete", ref),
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
