// "Auto-generate" for a What's New broadcast: what went live in the last 24 hours, one line per module.
// Used by both the local server and the Netlify function.
import { GoogleGenAI } from "@google/genai";

const REPO = "fullsnackdevj/remix_-worshipflow--1-";
const DAY = 24 * 60 * 60 * 1000;

// First match wins, so the more specific names come first
const MODULES: [string, RegExp][] = [
    ["Broadcasts", /broadcast/i],
    ["Design Requests", /design request|preacher|preaching/i],
    ["Leave Calendar", /\bleave\b/i],
    ["Bible", /bible|devotion|verse/i],
    ["Rehearsal", /rehearsal/i],
    ["Team Chat", /\bchat\b|message actions|mentions/i],
    ["Scheduling", /schedul|line-?up|event details|midweek|sunday service/i],
    ["Songs", /song|tabs editor|new tab's|library player|chord|lyric/i],
    ["Notes", /\bnotes?\b/i],
    ["Team Access", /team access|admin panel|activity tab|appearance tab|birthdays tab/i],
    ["Team Members", /team member|member (profile|list|screen)|profile setup/i],
    ["Dashboard", /dashboard|birthday|counter tiles/i],
];

// Housekeeping that means nothing to the team
const SKIP = /^(merge |merged |bump |chore|docs|test|ci|build|refactor)|for .* routes$/i;

const clean = (subject: string) => subject
    .replace(/^(feat|fix|style|perf|hotfix|checkpoint)(\([^)]+\))?:\s*/i, "")
    .replace(/ -- .+$/, "")
    .trim()
    .replace(/^./, c => c.toUpperCase());

/** Commit titles (newest first) sorted into the app's modules, in order of most recent change. */
export function groupByModule(subjects: string[]) {
    const groups = new Map<string, string[]>();
    for (const subject of subjects) {
        if (subject.length <= 5 || SKIP.test(subject)) continue;
        const name = MODULES.find(([, pattern]) => pattern.test(subject))?.[0] ?? "General";
        const text = clean(subject).replace(new RegExp(`^${name}( popups?)?:\\s*`, "i"), "").replace(/^./, c => c.toUpperCase());
        const list = groups.get(name) ?? [];
        if (!list.includes(text)) groups.set(name, [...list, text]);
    }
    return [...groups].sort((a, b) => Number(a[0] === "General") - Number(b[0] === "General"));
}

async function github(path: string): Promise<any> {
    const res = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
        headers: { Accept: "application/vnd.github.v3+json", "User-Agent": "WorshipFlow/1.0" },
    });
    if (!res.ok) throw new Error(`GitHub is unavailable (status ${res.status}). Please wait a moment and try again.`);
    return res.json();
}

/** Titles of everything that reached the live app since `since`. */
async function recentSubjects(since: string): Promise<string[]> {
    const recent: any[] = await github(`commits?since=${since}&per_page=100`);
    // A merge can bring in work written days ago that only went live now
    const merged = await Promise.all(recent
        .filter(c => c.parents?.length > 1)
        .slice(0, 5)
        .map(c => github(`compare/${c.parents[0].sha}...${c.parents[1].sha}`).then(r => [...r.commits].reverse()).catch(() => [])));
    const all = new Map<string, string>();
    for (const c of [...recent, ...merged.flat()]) all.set(c.sha, c.commit.message.split("\n")[0].trim());
    return [...all.values()];
}

/** AI wording, one line per module. Returns null if it is slow, unavailable or off-format. */
async function describe(groups: [string, string[]][], apiKey: string): Promise<{ title?: string; message?: string; bullets: string[] } | null> {
    const prompt = `You are writing a "What's New" announcement for WorshipFlow, a church worship team app.

These are the only changes, grouped by module:
${groups.map(([name, items]) => `${name}:\n${items.map(i => `- ${i}`).join("\n")}`).join("\n")}

Do not invent anything. Use plain words a church volunteer understands. No emojis or markdown.
Write exactly one BULLET for each module above, in the same order, starting with the module name.

Output only:
TITLE: [5-8 words]
MESSAGE: [one friendly sentence]
BULLET: Module name: [what changed, under 18 words]`;

    try {
        const ai = new GoogleGenAI({ apiKey });
        const res: any = await Promise.race([
            ai.models.generateContent({ model: "gemini-3.8-flash", contents: [{ role: "user", parts: [{ text: prompt }] }] }),
            new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), 6000)),
        ]);
        const raw: string = res.text ?? "";
        const bullets = [...raw.matchAll(/^BULLET:\s*(.+)$/gm)].map(m => m[1].trim());
        // A missing module means the answer can't be trusted to be complete
        if (!groups.every(([name]) => bullets.some(b => b.startsWith(`${name}:`)))) return null;
        return { title: raw.match(/^TITLE:\s*(.+)$/m)?.[1]?.trim(), message: raw.match(/^MESSAGE:\s*(.+)$/m)?.[1]?.trim(), bullets };
    } catch (e: any) {
        console.warn("[release-notes] AI wording unavailable:", e?.message);
        return null;
    }
}

export async function releaseNotes(apiKey = ""): Promise<{ status: number; body: Record<string, unknown> }> {
    try {
        const groups = groupByModule(await recentSubjects(new Date(Date.now() - DAY).toISOString()));
        if (!groups.length) return { status: 404, body: { error: "No app updates went live in the last 24 hours." } };
        const ai = apiKey ? await describe(groups, apiKey) : null;
        const today = new Date().toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Manila" });
        return {
            status: 200,
            body: {
                title: ai?.title ?? `What's New — ${today}`,
                message: ai?.message ?? "Here's what was updated in the last day:",
                bulletPoints: ai?.bullets ?? groups.map(([name, items]) =>
                    `${name}: ${items.slice(0, 2).join("; ")}${items.length > 2 ? ` (+${items.length - 2} more)` : ""}`),
            },
        };
    } catch (e: any) {
        console.error("[release-notes]", e?.message ?? e);
        return { status: 503, body: { error: e?.message ?? "Could not generate release notes." } };
    }
}
