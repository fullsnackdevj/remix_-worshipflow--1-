// Which devices a push goes to, and where tapping it leads. Used by both servers.

export interface DeviceRow { token?: string; role?: string; userId?: string }
export interface PushTarget { targetAudience: string; actorUserId?: string; targetUserId?: string }

export function pickTokens(rows: DeviceRow[], p: PushTarget): string[] {
  // "direct" with nobody named must reach nobody, not the whole team
  if (p.targetAudience === "direct" && !p.targetUserId) return [];
  const tokens = rows.filter(r => {
    if (!r.token) return false;
    if (p.actorUserId && r.userId === p.actorUserId) return false;
    if (p.targetUserId && r.userId !== p.targetUserId) return false;
    if (p.targetAudience === "admin_only" && r.role !== "admin") return false;
    if (p.targetAudience === "non_member" && (r.role || "member") === "member") return false;
    return true;
  }).map(r => r.token!);
  return [...new Set(tokens)]; // one phone, one notification
}

export function deepLinkFor(type?: string, resourceId?: string, resourceDate?: string): string {
  if (type === "new_song" && resourceId) return `/?notif=new_song&id=${resourceId}`;
  if ((type === "new_event" || type === "updated_event") && resourceId) {
    return `/?notif=${type}&id=${resourceId}${resourceDate ? `&date=${resourceDate}` : ""}`;
  }
  if (type === "access_request") return "/?notif=access_request";
  return "/";
}

/** The push service only accepts a full https address. */
export const fullLink = (path: string, site?: string) =>
  new URL(path, site?.startsWith("https://") ? site : "https://worshipflow.dev").href;
