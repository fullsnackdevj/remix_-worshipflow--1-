import React, { useCallback, useEffect, useState } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { db } from "./firebase";
import { PLAN, PLAN_YEAR, Reading, doneKey } from "./readingPlanData";
export { doneKey };

export const PARTS = ["Morning", "Evening"] as const;
export interface PlanDay { month: number; day: number; }                   // both from 0
export interface PlanReading extends PlanDay { part: 0 | 1; reading: Reading; }
export type PlanDone = Record<string, boolean>;
export const PLAN_NAME = `${PLAN_YEAR} Reading Plan`;

// The earliest reading in the plan that is not ticked yet
export const firstUnread = (done: PlanDone): PlanReading | null => {
  for (let month = 0; month < PLAN.length; month++)
    for (let day = 0; day < PLAN[month].length; day++)
      for (const part of [0, 1] as const)
        if (!done[doneKey({ month, day, part })]) return { month, day, part, reading: PLAN[month][day][part] };
  return null;
};

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const CARD = "rounded-2xl bg-white dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/60 p-3.5";

export const dayName = ({ month, day }: PlanDay) => `${MONTH_NAMES[month]} ${day + 1}`;

// Today in the plan, or null outside the plan's year
export const planToday = (): PlanDay | null => {
  const now = new Date();
  return now.getFullYear() === PLAN_YEAR ? { month: now.getMonth(), day: now.getDate() - 1 } : null;
};

// Each person's ticks, kept in their own account so they follow them to any device
export function useReadingPlan(userId: string) {
  const [done, setDone] = useState<PlanDone>({});
  const signedIn = !!userId && userId !== "guest";
  const [loaded, setLoaded] = useState(!signedIn); // true once the saved ticks are known

  useEffect(() => {
    setDone({});
    setLoaded(!signedIn);
    if (!signedIn) return;
    // Do not hold up the reader if the ticks are slow to arrive
    const giveUp = window.setTimeout(() => setLoaded(true), 3000);
    const stop = onSnapshot(
      doc(db, "users", userId, "bibleCollection", `plan${PLAN_YEAR}`),
      snap => { setDone((snap.data()?.done as PlanDone) ?? {}); setLoaded(true); },
      () => setLoaded(true), // offline or refused: keep what is on screen
    );
    return () => { window.clearTimeout(giveUp); stop(); };
  }, [userId, signedIn]);

  const setRead = useCallback((key: string, read: boolean) => {
    if (!signedIn) return;
    setDone(prev => ({ ...prev, [key]: read }));
    // merge, so ticks made on another device are not overwritten
    setDoc(doc(db, "users", userId, "bibleCollection", `plan${PLAN_YEAR}`), { done: { [key]: read }, activeAt: Date.now() }, { merge: true })
      .catch(() => {
        setDone(prev => ({ ...prev, [key]: !read }));
        alert("Could not save your reading progress. Please check your connection and try again.");
      });
  }, [userId, signedIn]);

  return { done, setRead, signedIn, loaded };
}

// The morning and evening reminders, off until the person switches them on
function useReadingReminders(userId: string) {
  const [on, setOn] = useState<boolean | null>(null); // null until the saved choice is known
  useEffect(() => {
    setOn(null);
    if (!userId) return;
    return onSnapshot(
      doc(db, "users", userId, "bibleCollection", `plan${PLAN_YEAR}`),
      snap => setOn(snap.data()?.reminders === true),
      () => setOn(null),
    );
  }, [userId]);

  const set = (reminders: boolean) => {
    setOn(reminders);
    // switching on also ends the pause for a quiet week
    setDoc(doc(db, "users", userId, "bibleCollection", `plan${PLAN_YEAR}`), reminders ? { reminders, activeAt: Date.now() } : { reminders }, { merge: true })
      .catch(() => { setOn(!reminders); alert("Could not save the reminder setting. Please check your connection and try again."); });
  };
  return { on, set };
}

const permission = () => (typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator ? Notification.permission : "unsupported");

// The switch shown in the Reading Plan and in Settings
export function ReminderSwitch({ userId, onEnableNotifications, className = "" }: { userId: string; onEnableNotifications?: () => Promise<void>; className?: string }) {
  const { on, set } = useReadingReminders(userId);
  const [, refresh] = useState(0);
  if (!planToday() || on === null) return null;
  const state = permission();
  const toggle = async () => {
    set(!on);
    // turning reminders on is useless without permission, so ask for it now
    if (!on && state === "default" && onEnableNotifications) { await onEnableNotifications(); refresh(n => n + 1); }
  };
  const note = !on ? "Off. Turn on for a nudge at 6:00 AM and 7:00 PM."
    : state === "granted" ? "On at 6:00 AM and 7:00 PM Philippine time, only for unticked readings."
      : state === "denied" ? "Notifications are blocked. Allow them for this app in your device settings."
        : state === "unsupported" ? "Notifications are not available here. On iPhone, add the app to your Home Screen first."
          : "Allow notifications to receive these.";
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold text-gray-900 dark:text-white">Daily reading reminders</p>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{note}</p>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label="Daily reading reminders" onClick={toggle}
        className={`relative shrink-0 w-11 h-[26px] rounded-full ${on ? "bg-indigo-600" : "bg-gray-300 dark:bg-gray-600"}`}>
        <span className={`absolute top-[3px] w-5 h-5 rounded-full bg-white transition-all ${on ? "left-[21px]" : "left-[3px]"}`} />
      </button>
    </div>
  );
}

interface DayProps {
  date: PlanDay;
  done: PlanDone;
  setRead: (key: string, read: boolean) => void;
  onOpen: (r: PlanReading) => void;
}

function DayReadings({ date, done, setRead, onOpen }: DayProps) {
  return (
    <div className="space-y-2">
      {PLAN[date.month][date.day].map((reading, i) => {
        const part = i as 0 | 1;
        const key = doneKey({ ...date, part });
        const read = !!done[key];
        return (
          <div key={key} className="flex items-center gap-2 pr-2 rounded-xl bg-gray-100 dark:bg-gray-700/60">
            <button onClick={() => onOpen({ ...date, part, reading })} className="flex-1 min-w-0 text-left px-3 py-2 min-h-[56px] rounded-xl">
              <span className="block text-xs font-semibold text-gray-500 dark:text-gray-400">{PARTS[part]}</span>
              <span className="block text-[15px] font-bold text-gray-900 dark:text-white">{reading.label}</span>
            </button>
            <button onClick={() => setRead(key, !read)} aria-pressed={read} aria-label={`${PARTS[part]} reading done`}
              className={`shrink-0 w-11 h-11 rounded-full flex items-center justify-center border-2 ${read ? "bg-emerald-600 border-emerald-600 text-white" : "border-gray-400 dark:border-gray-500 text-transparent"}`}>
              <Check size={20} strokeWidth={3} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function MonthProgress({ month, done }: { month: number; done: PlanDone }) {
  const total = PLAN[month].length * 2;
  let read = 0;
  PLAN[month].forEach((_, day) => [0, 1].forEach(part => { if (done[doneKey({ month, day, part })]) read++; }));
  return (
    <div className="mt-3">
      <div className="h-2 rounded-full overflow-hidden bg-gray-100 dark:bg-gray-700/60">
        <div className="h-full bg-indigo-600" style={{ width: `${(read / total) * 100}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">{read} of {total} {MONTH_NAMES[month]} readings</p>
    </div>
  );
}

export function PlanCalendar({ picked, onPick, reminder, ...props }: Omit<DayProps, "date"> & { picked: PlanDay; onPick: (d: PlanDay) => void; reminder?: React.ReactNode }) {
  const { month } = picked;
  const today = planToday();
  const blanks = new Date(PLAN_YEAR, month, 1).getDay();
  const arrow = "w-11 h-11 flex items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 disabled:opacity-30";

  return (
    <div className="space-y-3">
      <div className={CARD}>
        <p className="text-sm font-bold text-gray-900 dark:text-white mb-2.5">{today?.month === month && today.day === picked.day ? "Today, " : ""}{dayName(picked)}</p>
        <DayReadings date={picked} {...props} />
      </div>
      {reminder}
      <div className={CARD}>
        <div className="flex items-center justify-between mb-2">
          <button onClick={() => onPick({ month: month - 1, day: 0 })} disabled={month === 0} aria-label="Previous month" className={arrow}><ChevronLeft size={18} /></button>
          <p className="text-sm font-bold text-gray-900 dark:text-white">{MONTH_NAMES[month]} {PLAN_YEAR}</p>
          <button onClick={() => onPick({ month: month + 1, day: 0 })} disabled={month === 11} aria-label="Next month" className={arrow}><ChevronRight size={18} /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i} className="text-[11px] font-bold text-gray-500 dark:text-gray-400">{d}</span>)}
          {Array.from({ length: blanks }, (_, i) => <span key={`blank${i}`} />)}
          {PLAN[month].map((_, day) => {
            const full = !!props.done[doneKey({ month, day, part: 0 })] && !!props.done[doneKey({ month, day, part: 1 })];
            const on = picked.day === day;
            const isToday = today?.month === month && today.day === day;
            return (
              <button key={day} onClick={() => onPick({ month, day })} aria-pressed={on} aria-label={`${dayName({ month, day })}${full ? ", done" : ""}`}
                className={`min-h-[38px] rounded-lg text-[13px] font-semibold ${on ? "bg-indigo-600 text-white" : full ? "bg-emerald-600/25 text-emerald-700 dark:text-emerald-300" : "bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200"} ${isToday && !on ? "ring-2 ring-indigo-500" : ""}`}>
                {day + 1}
              </button>
            );
          })}
        </div>
        <MonthProgress month={month} done={props.done} />
      </div>
    </div>
  );
}
