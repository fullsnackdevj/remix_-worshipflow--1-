type Scheduled = { active?: boolean; scheduledStart?: string; scheduledEnd?: string };

/** What a saved broadcast is doing right now. */
export function broadcastStatus(b: Scheduled, now = Date.now()): "off" | "scheduled" | "ended" | "live" {
  if (b.active === false) return "off";
  if (b.scheduledStart && new Date(b.scheduledStart).getTime() > now) return "scheduled";
  if (b.scheduledEnd && new Date(b.scheduledEnd).getTime() < now) return "ended";
  return "live";
}

/** "Jan 3, 9:00 AM" */
export function scheduleTime(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const ms = (iso: unknown) => (typeof iso === "string" && iso ? new Date(iso).getTime() : null);

/** Why these times cannot be saved, or "" when they are fine. Used by the form and the server. */
export function scheduleError(start?: unknown, end?: unknown, now = Date.now()): string {
  const from = ms(start), to = ms(end);
  if (Number.isNaN(from) || Number.isNaN(to)) return "That date or time is not valid.";
  if (from !== null && to !== null && to <= from) return "End time must be after the start time.";
  if (to !== null && to <= now) return "That end time has already passed.";
  return "";
}

type Targeted = Scheduled & { type?: string; targetEmails?: string[]; dismissedBy?: string[] };

/**
 * The one broadcast to put on this person's screen. Pass them newest first.
 * Maintenance wins, so a newer "What's New" can never hide it and let people back in.
 */
export function currentBroadcast<T extends Targeted>(newestFirst: T[], email: string, now = Date.now()): T | null {
  const mine = newestFirst.filter(b =>
    broadcastStatus(b, now) === "live"
    && (b.targetEmails?.includes("__all__") || b.targetEmails?.includes(email))
    && !(b.type === "whats_new" && b.dismissedBy?.includes(email)));
  return mine.find(b => b.type === "maintenance") ?? mine[0] ?? null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A time in the "YYYY-MM-DDTHH:mm" form the picker uses, moved up to the next 5-minute mark. */
export function nextSlot(time: number): string {
  const d = new Date(Math.ceil(time / 300_000) * 300_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
