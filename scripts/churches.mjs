// Multi-church, phase 1. Run on your own computer, from the project folder:
//   npm run churches -- preview   shows what would be marked (changes nothing)
//   npm run churches -- backup    saves the whole database to backups/
//   npm run churches -- apply     marks existing records as Project8 (needs a backup first)
//   npm run churches -- undo      removes those marks again
// Safe to run more than once: records that already have a church are left alone.
import dotenv from "dotenv";
import admin from "firebase-admin";
import { run } from "./churchMarks.mjs";

dotenv.config();

// The same service account keys the local server reads from .env
const { FIREBASE_PROJECT_ID: projectId, FIREBASE_CLIENT_EMAIL: clientEmail, FIREBASE_PRIVATE_KEY: key } = process.env;
if (!projectId || !clientEmail || !key) {
  console.error("The Firebase keys are missing. Run this from the project folder that has your .env file.");
  process.exit(1);
}
admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey: key.replace(/\\n/g, "\n") }) });

console.log(`Project: ${projectId}`);
const ok = await run(process.argv[2] || "preview", { db: admin.firestore(), admin });
process.exit(ok ? 0 : 1);
