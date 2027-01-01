// Who gets a Bible reading reminder, and what it says. Used by the timed server function.
import { PLAN, PLAN_YEAR, doneKey } from "./readingPlanData";

const PAUSE_AFTER = 7 * 24 * 60 * 60 * 1000;

// What each person's plan document holds
export interface PlanRecord {
  done?: Record<string, boolean>;
  reminders?: boolean;    // false once switched off in Settings
  activeAt?: number;      // last tick, or when reminders were switched back on
  remindedSince?: number; // first reminder, for people who have not ticked anything yet
}

// The reading due now in Philippine time, or null outside the plan's year
export function reminderSlot(now: number) {
  const ph = new Date(now + 8 * 60 * 60 * 1000);
  if (ph.getUTCFullYear() !== PLAN_YEAR) return null;
  const month = ph.getUTCMonth(), day = ph.getUTCDate() - 1;
  const part: 0 | 1 = ph.getUTCHours() < 12 ? 0 : 1;
  const label = PLAN[month][day][part].label;
  return {
    id: `${PLAN_YEAR}-${month + 1}-${day + 1}-${part}`,
    key: doneKey({ month, day, part }),
    part,
    title: part === 0 ? "Good morning" : "Evening reading",
    body: part === 0 ? `Today's reading: ${label}` : `Your evening reading is waiting: ${label}`,
  };
}

// Not if switched off, already read, or quiet for a week
export function shouldRemind(record: PlanRecord, key: string, now: number) {
  if (record.reminders === false || record.done?.[key]) return false;
  const lastActive = record.activeAt ?? record.remindedSince;
  return lastActive === undefined || now - lastActive <= PAUSE_AFTER;
}
