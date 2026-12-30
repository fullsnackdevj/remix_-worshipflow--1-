// What the multi-church tool does to a database. It is handed an open database, so it can
// be tried against an emulator. scripts/churches.mjs connects it to the real one.
import fs from "node:fs";
import path from "node:path";

export const CHURCH = { id: "project8", name: "ICLC Project8" };
// Not tied to a church: the shared tag list, the church list itself, and server bookkeeping
const SHARED = new Set(["tags", "churches", "access_check", "live_state", "chat_rate_limits"]);

export async function run(command, { db, admin, dir = "backups", log = console.log, table = console.table }) {
  const { Timestamp, GeoPoint, DocumentReference, FieldValue } = admin.firestore;

  // Keeps the types that plain JSON would lose
  const plain = v => {
    if (v instanceof Timestamp) return { __time: v.toDate().toISOString() };
    if (v instanceof GeoPoint) return { __geo: [v.latitude, v.longitude] };
    if (v instanceof DocumentReference) return { __ref: v.path };
    if (Buffer.isBuffer(v)) return { __bytes: v.toString("base64") };
    if (Array.isArray(v)) return v.map(plain);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
    return v;
  };

  // Every document, including ones under a parent that was never saved itself
  const dump = async (collection, out) => {
    const refs = await collection.listDocuments();
    for (let i = 0; i < refs.length; i += 100) {
      for (const snap of await db.getAll(...refs.slice(i, i + 100))) {
        if (snap.exists) out[snap.ref.path] = plain(snap.data());
        for (const sub of await snap.ref.listCollections()) await dump(sub, out);
      }
    }
  };

  const unmarked = async () => {
    const found = [], counts = {};
    for (const collection of await db.listCollections()) {
      if (SHARED.has(collection.id)) continue;
      const docs = (await collection.get()).docs.filter(d => !d.data().churchId);
      if (docs.length) counts[collection.id] = docs.length;
      found.push(...docs.map(d => d.ref));
    }
    return { found, counts };
  };

  const inBatches = async (refs, change) => {
    for (let i = 0; i < refs.length; i += 400) {
      const batch = db.batch();
      refs.slice(i, i + 400).forEach(ref => batch.update(ref, change));
      await batch.commit();
    }
  };

  const files = prefix => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.startsWith(prefix)).sort() : [];
  const save = (name, data) => {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${name}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    fs.writeFileSync(file, JSON.stringify(data));
    return file;
  };

  if (command === "backup") {
    const out = {};
    for (const collection of await db.listCollections()) await dump(collection, out);
    const file = save("backup", out);
    log(`Saved ${Object.keys(out).length} records to ${file}`);
    log("It holds your members' details. Keep it private.");
    return true;
  }

  if (command === "preview" || command === "apply") {
    const recent = files("backup-").some(f => Date.now() - fs.statSync(path.join(dir, f)).mtimeMs < 24 * 3600e3);
    if (command === "apply" && !recent) {
      log("Make a backup first: npm run churches -- backup");
      return false;
    }
    const { found, counts } = await unmarked();
    table(counts);
    log(`${found.length} records have no church yet.`);
    if (command === "preview") {
      log("Nothing was changed.");
      return true;
    }
    await db.collection("churches").doc(CHURCH.id).set({ name: CHURCH.name, slug: CHURCH.id }, { merge: true });
    // Written first, so undo knows what to clear even if the marking stops halfway
    const list = save("applied", found.map(r => r.path));
    await inBatches(found, { churchId: CHURCH.id });
    log(`Marked ${found.length} records as ${CHURCH.name}. Undo list: ${list}`);
    return true;
  }

  if (command === "undo") {
    const paths = [...new Set(files("applied-").flatMap(f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))))];
    const snaps = [];
    for (let i = 0; i < paths.length; i += 100) snaps.push(...await db.getAll(...paths.slice(i, i + 100).map(p => db.doc(p))));
    const refs = snaps.filter(s => s.exists && s.data().churchId === CHURCH.id).map(s => s.ref);
    await inBatches(refs, { churchId: FieldValue.delete() });
    log(`Removed the church mark from ${refs.length} records.`);
    return true;
  }

  log("Use one of: preview, backup, apply, undo");
  return false;
}
