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
