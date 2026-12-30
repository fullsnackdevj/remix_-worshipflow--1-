// Each person's own settings, saved on their device.
import React, { useState } from "react";
import { useTheme, AppTheme } from "./ThemeContext";
import { FONTS, SIZES, readPref, savePref } from "./textPrefs";

// Tile colours are written out: each tile shows its own theme, whatever theme is active
const THEMES: { id: AppTheme; name: string; accent: string; dark: [string, string]; light: string }[] = [
  { id: "default", name: "Default Purple", accent: "#6d28d9", dark: ["#07050d", "#140f24"], light: "#f1eff7" },
  { id: "luxury", name: "Ocean Blue", accent: "#1d4ed8", dark: ["#05080d", "#0f1724"], light: "#eff3f8" },
  { id: "blush", name: "Rose", accent: "#be185d", dark: ["#0c0608", "#221118"], light: "#f8eff2" },
  { id: "emerald", name: "Emerald", accent: "#047857", dark: ["#050d0a", "#10231d"], light: "#eff8f5" },
  { id: "amber", name: "Amber", accent: "#b45309", dark: ["#0c0906", "#211a12"], light: "#f7f3f0" },
];

const CARD = "rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700";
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
  const enable = async () => { await onEnableNotifications(); setState(permission()); };
  const note = on ? "On for this device. To turn them off, use your device settings."
    : state === "denied" ? "Blocked. Allow notifications for this app in your device settings."
      : state === "unsupported" ? "Not available here. On iPhone, add the app to your Home Screen first."
        : "Off. Tap the switch to turn them on.";

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col gap-3">
      <div role="group" aria-label="Light or dark mode" className={`${CARD} grid grid-cols-2 p-1`}>
        {([["Light", false], ["Dark", true]] as const).map(([label, dark]) => (
          <button key={label} type="button" onClick={() => onDarkMode(dark)} aria-pressed={isDarkMode === dark}
            className={`min-h-[40px] rounded-xl text-[13px] font-bold ${isDarkMode === dark ? "bg-indigo-600 text-white" : "text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"}`}>
            {label}
          </button>
        ))}
      </div>

      <div role="group" aria-label="Theme" className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        {THEMES.map(t => {
          const [page, panel] = isDarkMode ? t.dark : [t.light, "#ffffff"];
          return (
            <button key={t.id} type="button" onClick={() => setTheme(t.id)} aria-pressed={theme === t.id}
              className={`p-2 rounded-2xl bg-white dark:bg-gray-800 border-2 ${theme === t.id ? "" : "border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-500"}`}
              style={theme === t.id ? { borderColor: t.accent } : undefined}>
              <span className="flex flex-col gap-1.5 h-24 p-2.5 rounded-xl" style={{ background: page }}>
                <span className="block h-5 rounded-md" style={{ background: panel }} />
                <span className="block h-5 w-3/4 rounded-md" style={{ background: panel }} />
                <span className="block h-4 w-2/5 rounded-md mt-auto" style={{ background: t.accent }} />
              </span>
              <span className="block mt-2 text-[13px] font-bold text-gray-900 dark:text-white">{t.name}</span>
            </button>
          );
        })}
      </div>

      <h2 className="mt-2 text-sm font-extrabold text-gray-900 dark:text-white">Font</h2>
      <div role="group" aria-label="Font" className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        {FONTS.map(f => (
          <button key={f.id} type="button" onClick={() => { savePref("font", f.id); setFont(f.id); }} aria-pressed={font === f.id}
            className={`px-3 py-3 rounded-2xl bg-white dark:bg-gray-800 border-2 ${font === f.id ? "border-indigo-500" : "border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-500"}`}>
            <span className="block text-2xl font-bold leading-tight text-gray-900 dark:text-white" style={{ fontFamily: f.family }}>Aa</span>
            <span className="block mt-1 text-[13px] font-bold text-gray-500 dark:text-gray-400">{f.name}</span>
          </button>
        ))}
      </div>

      <h2 className="mt-2 text-sm font-extrabold text-gray-900 dark:text-white">Text size</h2>
      <div role="group" aria-label="Text size" className={`${CARD} grid grid-cols-4 p-1`}>
        {SIZES.map(s => (
          <button key={s.id} type="button" onClick={() => { savePref("text", s.id); setSize(s.id); }} aria-pressed={size === s.id}
            className={`min-h-[56px] flex flex-col items-center justify-end pb-1.5 rounded-xl font-bold ${size === s.id ? "bg-indigo-600 text-white" : "text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"}`}>
            {/* fixed sizes: these show the difference between the choices */}
            <span className="leading-none" style={{ fontSize: s.sample }}>A</span>
            <span className="mt-1" style={{ fontSize: 12 }}>{s.name}</span>
          </button>
        ))}
      </div>

      <div className={`${CARD} mt-2 flex items-center gap-3 px-4 py-3`}>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-gray-900 dark:text-white">Notifications</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{note}</p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label="Notifications" onClick={enable} disabled={state !== "default"}
          className={`relative shrink-0 w-11 h-[26px] rounded-full ${on ? "bg-indigo-600" : "bg-gray-300 dark:bg-gray-600"} ${state === "denied" || state === "unsupported" ? "opacity-50" : ""}`}>
          <span className={`absolute top-[3px] w-5 h-5 rounded-full bg-white transition-all ${on ? "left-[21px]" : "left-[3px]"}`} />
        </button>
      </div>

      <a href="/privacy" className={`${CARD} mt-2 flex items-center min-h-[48px] px-4 text-sm font-bold text-gray-900 dark:text-white`}>Privacy</a>
    </div>
  );
}
