// Runs on Netlify's timer at 6:00 AM and 7:00 PM Philippine time (the schedule is in UTC).
import admin from "firebase-admin";
import { PLAN_YEAR } from "../../src/readingPlanData";
import { PlanRecord, reminderSlot, shouldRemind } from "../../src/readingReminders";
import { deepLinkFor, fullLink, pickTokens } from "../../src/push";

export const config = { schedule: "0 11,22 * * *" };

function getDb() {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
    if (!projectId || !clientEmail || !privateKey) return null;
    if (admin.apps.length === 0) admin.initializeApp({ credential: admin.credential.cert({ projectId, clientEmail, privateKey }) });
    const db = admin.firestore();
    try { db.settings({ preferRest: true }); } catch { /* already set on a warm start */ }
    return db;
}

export default async function readingReminders() {
    const now = Date.now();
    const slot = reminderSlot(now);
    const db = getDb();
    if (!slot || !db) return new Response("nothing to send");

    // create() fails if this slot already ran, so nobody is reminded twice
    try { await db.collection("reminder_runs").doc(slot.id).create({ startedAt: now }); }
    catch (e: any) {
        if (e?.code === 6) return new Response("already sent");
        throw e;
    }

    const rows = (await db.collection("fcm_tokens").get()).docs.map(d => ({ ...d.data(), ref: d.ref }) as any);
    const people = [...new Set<string>(rows.filter(r => r.userId && r.token && r.role !== "guest").map(r => r.userId))];

    const results = await Promise.allSettled(people.map(async userId => {
        const ref = db.doc(`users/${userId}/bibleCollection/plan${PLAN_YEAR}`);
        const record = ((await ref.get()).data() ?? {}) as PlanRecord;
        if (!shouldRemind(record, slot.key, now)) return 0;

        const tokens = pickTokens(rows, { targetAudience: "direct", targetUserId: userId });
        if (tokens.length === 0) return 0;
        const deepLink = deepLinkFor("bible_reading", String(slot.part));
        const response = await admin.messaging().sendEachForMulticast({
            tokens,
            data: { type: "bible_reading", resourceId: String(slot.part), deepLink },
            notification: { title: slot.title, body: slot.body },
            webpush: {
                notification: { title: slot.title, body: slot.body, icon: "/icon-192x192.png", badge: "/favicon-32.png", tag: "wf-reading" },
                fcmOptions: { link: fullLink(deepLink, process.env.URL) },
            },
        });

        const dead = response.responses.flatMap((r, i) =>
            !r.success && ["messaging/invalid-registration-token", "messaging/registration-token-not-registered"].includes(r.error?.code ?? "") ? [tokens[i]] : []);
        await Promise.all(rows.filter(r => dead.includes(r.token)).map(r => r.ref.delete()));

        if (record.remindedSince === undefined) await ref.set({ remindedSince: now }, { merge: true });
        return response.successCount;
    }));

    const sent = results.reduce((n, r) => n + (r.status === "fulfilled" ? r.value : 0), 0);
    const failed = results.filter(r => r.status === "rejected").length;
    console.log(`reading reminders ${slot.id}: ${sent} devices, ${failed} people failed`);
    return new Response(`sent ${sent}`);
}
