// Who can be picked for events. One rule for the Team list and every picker.

/** Members the team treats as inactive although their record does not say so. */
const INACTIVE_NAMES = ["ricknel", "angelica"];

export function isInactive(m: { name?: string; status?: string }): boolean {
    const name = (m.name || "").toLowerCase();
    return m.status === "inactive" || INACTIVE_NAMES.some(n => name.includes(n));
}

export const activeOnly = <T extends { name?: string; status?: string }>(list: T[]) => list.filter(m => !isInactive(m));
