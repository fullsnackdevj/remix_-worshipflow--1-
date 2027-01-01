// Each person's own settings, saved on their device.
import React, { useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { useTheme, AppTheme } from "./ThemeContext";
import { FONTS, SIZES, readPref, savePref } from "./textPrefs";
import { useAuth } from "./AuthContext";
import { planToday, useReadingReminders } from "./ReadingPlan";

// Written out so each dot shows its own colour, whatever theme is active
const THEMES: { id: AppTheme; name: string; accent: string }[] = [
  { id: "default", name: "Default Purple", accent: "#6d28d9" },
  { id: "luxury", name: "Ocean Blue", accent: "#1d4ed8" },
  { id: "blush", name: "Rose", accent: "#be185d" },
  { id: "emerald", name: "Emerald", accent: "#047857" },
  { id: "amber", name: "Amber", accent: "#b45309" },
];

const CARD = "rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700";
const GROUP = `${CARD} divide-y divide-gray-200 dark:divide-gray-700`;
const HEADING = "mt-2 px-1 text-sm font-extrabold text-gray-900 dark:text-white";
const TITLE = "text-sm font-bold text-gray-900 dark:text-white";
const SUB = "text-xs text-gray-500 dark:text-gray-400 mt-0.5";
const TRACK = "flex gap-1 p-1 rounded-xl bg-gray-100 dark:bg-gray-700/60";
const choice = (on: boolean) => `min-h-[36px] px-3.5 rounded-lg text-[13px] font-bold ${on ? "bg-indigo-600 text-white" : "text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"}`;
const permission = () => (typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator ? Notification.permission : "unsupported");

interface Props {
  isDarkMode: boolean;
  onDarkMode: (dark: boolean) => void;
  onEnableNotifications: () => Promise<void>;
}

export default function SettingsView({ isDarkMode, onDarkMode, onEnableNotifications }: Props) {
  const { theme, setTheme } = useTheme();
  const [state, setState] = useState(permission);
  const [font, setFont] = useState(() => readPref("font"));
  const [size, setSize] = useState(() => readPref("text"));
  const on = state === "granted";
  const { user } = useAuth();
  const reading = useReadingReminders(user?.uid ?? "");
  const enable = async () => { await onEnableNotifications(); setState(permission()); };
  const note = on ? "On for this device. To turn them off, use your device settings."
    : state === "denied" ? "Blocked. Allow notifications for this app in your device settings."
      : state === "unsupported" ? "Not available here. On iPhone, add the app to your Home Screen first."
        : "Off. Tap the switch to turn them on.";

  const current = THEMES.find(t => t.id === theme) ?? THEMES[0];

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col gap-3">
      {/* The only card that follows the chosen font and text size. Stays in view while choosing. */}
      <section aria-label="Preview" className={`${CARD} sticky top-0 z-10 p-4 shadow-lg shadow-black/10`}>
        <p className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-2">Preview</p>
        <div className="flex items-center gap-3 rounded-xl border-l-4 border-l-indigo-600! bg-gray-100 dark:bg-gray-700/60 px-3 py-2.5">
          <div className="flex-1 min-w-0">
            <p className="text-base font-extrabold text-gray-900 dark:text-white">Sunday Service</p>
            <p className="text-sm text-gray-500 dark:text-gray-400">You are leading worship</p>
          </div>
          <span className="shrink-0 rounded-xl bg-indigo-600 text-white text-sm font-bold px-3.5 py-2">View lineup</span>
        </div>
      </section>

      {/* Everything below keeps the standard font and size */}
      <div className="wf-fixed-text flex flex-col gap-3">
        <h2 className={HEADING}>Look</h2>
        <div className={GROUP}>
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="flex-1 min-w-[120px]">
              <p className={TITLE}>Appearance</p>
              <p className={SUB}>Light or dark</p>
            </div>
            <div role="group" aria-label="Light or dark mode" className={TRACK}>
              {([["Light", false], ["Dark", true]] as const).map(([label, dark]) => (
                <button key={label} type="button" onClick={() => onDarkMode(dark)} aria-pressed={isDarkMode === dark} className={choice(isDarkMode === dark)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="flex-1 min-w-[120px]">
              <p className={TITLE}>Colour</p>
              <p className={SUB}>{current.name}</p>
            </div>
            <div role="group" aria-label="Theme" className="flex gap-2.5">
              {THEMES.map(t => (
                <button key={t.id} type="button" onClick={() => setTheme(t.id)} aria-pressed={theme === t.id} aria-label={t.name} title={t.name}
                  className={`w-9 h-9 rounded-full flex items-center justify-center text-white ${theme === t.id ? "ring-2 ring-offset-2 ring-offset-white dark:ring-offset-gray-800 ring-gray-900 dark:ring-white" : ""}`}
                  style={{ background: t.accent }}>
                  {theme === t.id && <Check size={16} strokeWidth={3} />}
                </button>
              ))}
            </div>
          </div>
        </div>

        <h2 className={HEADING}>Reading</h2>
        <div className={GROUP}>
          <div className="px-4 py-3">
            <p className={`${TITLE} mb-2`}>Font</p>
            <div role="group" aria-label="Font" className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {FONTS.map(f => (
                <button key={f.id} type="button" onClick={() => { savePref("font", f.id); setFont(f.id); }} aria-pressed={font === f.id}
                  className={`py-2 px-1 rounded-xl border-2 bg-gray-100 dark:bg-gray-700/60 ${font === f.id ? "border-indigo-500" : "border-transparent"}`}>
                  <span className="block text-xl font-bold leading-tight text-gray-900 dark:text-white" style={{ fontFamily: f.family }}>Aa</span>
                  <span className="block mt-0.5 text-[11px] font-bold whitespace-nowrap text-gray-500 dark:text-gray-400">{f.name}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="px-4 py-3">
            <p className={`${TITLE} mb-2`}>Text size</p>
            <div role="group" aria-label="Text size" className={TRACK}>
              {SIZES.map(s => (
                <button key={s.id} type="button" onClick={() => { savePref("text", s.id); setSize(s.id); }} aria-pressed={size === s.id}
                  className={`${choice(size === s.id)} flex-1 min-w-0 px-1!`}>
                  {s.name}
                </button>
              ))}
            </div>
          </div>
        </div>

        <h2 className={HEADING}>General</h2>
        <div className={GROUP}>
          <div className="flex items-center gap-3 px-4 py-3">
            <div className="flex-1 min-w-0">
              <p className={TITLE}>Notifications</p>
              <p className={SUB}>{note}</p>
            </div>
            <button type="button" role="switch" aria-checked={on} aria-label="Notifications" onClick={enable} disabled={state !== "default"}
              className={`relative shrink-0 w-11 h-[26px] rounded-full ${on ? "bg-indigo-600" : "bg-gray-300 dark:bg-gray-600"} ${state === "denied" || state === "unsupported" ? "opacity-50" : ""}`}>
              <span className={`absolute top-[3px] w-5 h-5 rounded-full bg-white transition-all ${on ? "left-[21px]" : "left-[3px]"}`} />
            </button>
          </div>
          {planToday() && reading.on !== null && (
            <div className="flex items-center gap-3 px-4 py-3">
              <div className="flex-1 min-w-0">
                <p className={TITLE}>Bible reading reminders</p>
                <p className={SUB}>6:00 AM and 7:00 PM Philippine time, only for readings you have not ticked.{on ? "" : " Notifications must be on too."}</p>
              </div>
              <button type="button" role="switch" aria-checked={reading.on} aria-label="Bible reading reminders" onClick={() => reading.set(!reading.on)}
                className={`relative shrink-0 w-11 h-[26px] rounded-full ${reading.on ? "bg-indigo-600" : "bg-gray-300 dark:bg-gray-600"}`}>
                <span className={`absolute top-[3px] w-5 h-5 rounded-full bg-white transition-all ${reading.on ? "left-[21px]" : "left-[3px]"}`} />
              </button>
            </div>
          )}
          <a href="/privacy" className={`flex items-center justify-between min-h-[52px] px-4 ${TITLE}`}>Privacy <ChevronRight size={18} className="text-gray-400" /></a>
        </div>
      </div>
    </div>
  );
}
