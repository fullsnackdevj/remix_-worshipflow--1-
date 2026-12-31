// First sign-in: a short guided setup over the welcome background.
import React, { useRef, useState } from "react";
import { AlertTriangle, Bell, Calendar, CalendarOff, Check, ChevronDown, Music } from "lucide-react";
import DatePicker from "./DatePicker";
import { ROLE_CATEGORIES } from "./constants";
import { useTheme, AppTheme } from "./ThemeContext";
import { SIZES, readPref, savePref } from "./textPrefs";

interface Props {
  user: { displayName?: string | null; email?: string | null; photoURL?: string | null };
  /** Looks through the steps without saving a profile */
  preview?: boolean;
  onSuccess: (newMember: any) => void;
  onEnableNotifications: () => Promise<unknown>;
  onSkipNotifications: () => void;
  onFinish: () => void;
}

const THEMES: { id: AppTheme; name: string; accent: string }[] = [
  { id: "default", name: "Default Purple", accent: "#7c3aed" },
  { id: "luxury", name: "Ocean Blue", accent: "#1d4ed8" },
  { id: "blush", name: "Rose", accent: "#be185d" },
  { id: "emerald", name: "Emerald", accent: "#047857" },
  { id: "amber", name: "Amber", accent: "#b45309" },
];

const LAST = 5;
const LABEL = "block text-xs font-extrabold text-gray-300 mb-1.5";
const BOX = "rounded-2xl border border-white/15 bg-gray-900/80";
const field = (bad?: string) => `w-full min-h-[46px] px-3.5 rounded-xl border text-sm font-semibold bg-gray-900/80 text-white placeholder-gray-400 outline-none focus:ring-2 focus:ring-indigo-500 ${bad ? "border-red-400" : "border-white/15"}`;
const chip = (on: boolean) => `min-h-[38px] px-3.5 rounded-full border text-[13px] font-extrabold ${on ? "bg-indigo-600 border-indigo-600 text-white" : "border-white/25 bg-black/40 text-white"}`;
const problem = (msg?: string) => msg ? <p className="mt-1 text-[11.5px] font-bold text-red-400">{msg}</p> : null;
const title = (heading: string, sub: string) => (
  <>
    <h2 className="text-2xl font-extrabold leading-tight text-white">{heading}</h2>
    <p className="mt-1.5 mb-4 text-sm text-gray-300">{sub}</p>
  </>
);

export default function Onboarding({ user, preview, onSuccess, onEnableNotifications, onSkipNotifications, onFinish }: Props) {
  const google = (user.displayName || "").trim().split(/\s+/);
  const [step, setStep] = useState(0);
  const [firstName, setFirstName] = useState(google[0] || "");
  const [lastName, setLastName] = useState(google.slice(1).join(" "));
  const [phone, setPhone] = useState("");
  const [gender, setGender] = useState("");
  const [genderOpen, setGenderOpen] = useState(false);
  const [birthdate, setBirthdate] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [size, setSize] = useState(() => readPref("text"));
  const { theme, setTheme } = useTheme();
  const submitting = useRef(false); // one profile only, even on a double tap

  const email = (user.email || "").trim().toLowerCase();
  const today = new Date().toLocaleDateString("en-CA");
  const clear = (key: string) => setErrors(e => ({ ...e, [key]: "", submit: "" }));
  const next = () => setStep(s => Math.min(LAST, s + 1));

  const checkAbout = () => {
    const e: Record<string, string> = {};
    if (!firstName.trim()) e.firstName = "First name is required.";
    if (!phone.trim()) e.phone = "Phone number is required.";
    else if (!/^\+?[\d\s\-()]{7,}$/.test(phone.trim())) e.phone = "Enter a valid phone number.";
    if (!gender) e.gender = "Please select your gender.";
    if (!birthdate) e.birthdate = "Birthdate is required.";
    setErrors(e);
    if (!Object.keys(e).length) next();
  };

  const saveProfile = async () => {
    if (!roles.length) { setErrors({ roles: "Select at least one role." }); return; }
    if (preview || saved) { next(); return; }
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setErrors({});
    const profile = {
      firstName: firstName.trim(),
      middleInitial: "",
      lastName: lastName.trim(),
      name: [firstName.trim(), lastName.trim()].filter(Boolean).join(" "),
      phone: phone.trim(),
      email,
      photo: user.photoURL || "",
      roles,
      status: "active",
      birthdate,
      gender,
      notes: "",
    };
    try {
      const res = await fetch("/api/members", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile) });
      if (!res.ok) throw new Error("Failed");
      const { id } = await res.json();
      setSaved(true);
      onSuccess({ id, ...profile });
      next();
    } catch {
      submitting.current = false;
      setErrors({ submit: "Something went wrong. Please try again." });
    } finally {
      setSaving(false);
    }
  };

  const action = [
    { label: "Get started", run: next },
    { label: "Continue", run: checkAbout },
    { label: saving ? "Saving your profile…" : "Continue", run: saveProfile },
    { label: "Continue", run: next },
    { label: "Turn on alerts", run: async () => { await onEnableNotifications(); next(); } },
    { label: "Go to my dashboard", run: onFinish },
  ][step];

  return (
    <div className="dark fixed inset-0 z-[650] bg-black text-white" role="dialog" aria-modal="true" aria-label="Set up your account">
      <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: "url(/signin-bg.webp)" }} />
      {/* Clear on the welcome screen, dimmed by half from then on */}
      <div className={`absolute inset-0 bg-black transition-opacity duration-500 motion-reduce:transition-none ${step ? "opacity-50" : "opacity-0"}`} />

      <div className="relative h-full w-full max-w-md mx-auto flex flex-col px-5 pt-[max(1.125rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex gap-1.5" role="progressbar" aria-label="Setup progress" aria-valuemin={1} aria-valuemax={LAST + 1} aria-valuenow={step + 1}>
          {Array.from({ length: LAST + 1 }, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-indigo-500" : "bg-white/20"}`} />)}
        </div>

        <div key={step} className="flex-1 min-h-0 overflow-y-auto no-scrollbar py-5">
          {step === 0 && (
            <div className="min-h-full flex flex-col items-center justify-center text-center">
              <img src="/icon-192x192.png?v=2" alt="WorshipFlow" className="w-[104px] h-[104px] mb-6" />
              <h2 className="text-[32px] font-extrabold leading-tight break-words max-w-full">Welcome{firstName.trim() ? `, ${firstName.trim()}` : ""}</h2>
              <p className="mt-2 text-sm text-white">Let's set you up. It takes about a minute.</p>
            </div>
          )}

          {step === 1 && (
            <>
              {title("About you", "So the team knows who you are.")}
              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="min-w-0"><span className={LABEL}>First name *</span>
                    <input value={firstName} onChange={e => { setFirstName(e.target.value); clear("firstName"); }} className={field(errors.firstName)} />
                    {problem(errors.firstName)}
                  </label>
                  <label className="min-w-0"><span className={LABEL}>Last name</span>
                    <input value={lastName} onChange={e => setLastName(e.target.value)} className={field()} />
                  </label>
                </div>
                <div>
                  <span className={LABEL}>Email, from your Google account</span>
                  <div className="flex items-center gap-2 min-h-[46px] px-3.5 rounded-xl border border-dashed border-white/20 bg-black/40">
                    <Check size={16} className="shrink-0 text-emerald-400" />
                    <span className="truncate text-[13.5px] font-bold text-gray-300">{email}</span>
                  </div>
                </div>
                <label className="block"><span className={LABEL}>Phone number *</span>
                  <input type="tel" value={phone} placeholder="+63 9XX XXX XXXX" onChange={e => { setPhone(e.target.value); clear("phone"); }} className={field(errors.phone)} />
                  {problem(errors.phone)}
                </label>
                <div onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setGenderOpen(false); }}
                  onKeyDown={e => { if (e.key === "Escape") setGenderOpen(false); }}>
                  <span className={LABEL}>Gender *</span>
                  <button type="button" aria-haspopup="listbox" aria-expanded={genderOpen} onClick={() => setGenderOpen(o => !o)}
                    className={`${field(errors.gender)} flex items-center justify-between text-left`}>
                    <span className={gender ? "" : "text-gray-400"}>{gender || "Select"}</span>
                    <ChevronDown size={16} className={`text-gray-400 ${genderOpen ? "rotate-180" : ""}`} />
                  </button>
                  {genderOpen && (
                    <div role="listbox" aria-label="Gender" className={`${BOX} mt-1.5 p-1.5 bg-gray-900!`}>
                      {["Male", "Female"].map(g => (
                        <button key={g} type="button" role="option" aria-selected={gender === g}
                          onClick={() => { setGender(g); setGenderOpen(false); clear("gender"); }}
                          className={`w-full min-h-[42px] px-3 flex items-center justify-between rounded-lg text-sm font-bold ${gender === g ? "bg-indigo-600" : "hover:bg-white/10"}`}>
                          {g} {gender === g && <Check size={16} />}
                        </button>
                      ))}
                    </div>
                  )}
                  {problem(errors.gender)}
                </div>
                <div>
                  <span className={LABEL}>Birthdate *</span>
                  <DatePicker value={birthdate} onChange={v => { setBirthdate(v); clear("birthdate"); }} max={today} min="1920-01-01"
                    ariaLabel="Birthdate" placeholder="Select your birthdate" error={!!errors.birthdate} />
                  {problem(errors.birthdate)}
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              {title("Where do you serve?", "Pick all that apply.")}
              {ROLE_CATEGORIES.map(cat => (
                <div key={cat.label} className="mb-3">
                  <p className="mb-1.5 text-xs font-extrabold text-gray-300">{cat.label}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {cat.roles.map(role => (
                      <button key={role} type="button" aria-pressed={roles.includes(role)} disabled={saved}
                        onClick={() => { setRoles(r => r.includes(role) ? r.filter(x => x !== role) : [...r, role]); clear("roles"); }}
                        className={chip(roles.includes(role))}>
                        {role}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {problem(errors.roles)}
            </>
          )}

          {step === 3 && (
            <>
              {title("Make it yours", "You can change these later in Settings.")}
              <span className={LABEL}>Colour</span>
              <div role="group" aria-label="Colour" className="flex gap-3 mb-5 p-1">
                {THEMES.map(t => (
                  <button key={t.id} type="button" onClick={() => setTheme(t.id)} aria-pressed={theme === t.id} aria-label={t.name}
                    className={`w-10 h-10 rounded-full flex items-center justify-center ${theme === t.id ? "ring-2 ring-white ring-offset-2 ring-offset-black" : ""}`}
                    style={{ background: t.accent }}>
                    {theme === t.id && <Check size={17} strokeWidth={3} />}
                  </button>
                ))}
              </div>
              <span className={LABEL}>Text size</span>
              <div role="group" aria-label="Text size" className="flex flex-wrap gap-2">
                {SIZES.map(s => (
                  <button key={s.id} type="button" aria-pressed={size === s.id} onClick={() => { savePref("text", s.id); setSize(s.id); }} className={chip(size === s.id)}>
                    {s.name}
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 4 && (
            <>
              {title("Don't miss your schedule", "Turn on alerts on this device.")}
              {[[Bell, "You're scheduled", "Know as soon as you're added to a service"], [Music, "New songs", "Learn them before practice"]].map(([Icon, head, text]: any) => (
                <div key={head} className={`${BOX} flex items-center gap-3 p-3.5 mb-3`}>
                  <span className="w-9 h-9 shrink-0 flex items-center justify-center rounded-xl bg-indigo-600"><Icon size={17} /></span>
                  <span><b className="block text-sm">{head}</b><span className="block text-xs text-gray-300">{text}</span></span>
                </div>
              ))}
            </>
          )}

          {step === LAST && (
            <>
              {title("You're all set", "Three places to start.")}
              {[[Calendar, "Scheduling", "See when you serve"], [Music, "Songs", "Lyrics and chords"], [CalendarOff, "Leave Calendar", "Tell the team when you're away"]].map(([Icon, head, text]: any) => (
                <div key={head} className={`${BOX} flex items-center gap-3 p-3.5 mb-3`}>
                  <span className="w-9 h-9 shrink-0 flex items-center justify-center rounded-xl bg-indigo-600"><Icon size={17} /></span>
                  <span><b className="block text-sm">{head}</b><span className="block text-xs text-gray-300">{text}</span></span>
                </div>
              ))}
            </>
          )}
        </div>

        {errors.submit && (
          <p role="alert" className="flex items-center justify-center gap-1.5 mb-2 text-xs font-bold text-red-400"><AlertTriangle size={14} /> {errors.submit}</p>
        )}
        <div className="flex gap-2">
          {step > 0 && !(saved && step <= 3) && (
            <button type="button" onClick={() => setStep(s => s - 1)} className="min-h-[50px] px-5 rounded-2xl text-sm font-extrabold bg-gray-900/80 border border-white/15">Back</button>
          )}
          <button type="button" onClick={action.run} disabled={saving}
            className="flex-1 min-h-[50px] rounded-2xl text-[15px] font-extrabold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60">
            {action.label}
          </button>
        </div>
        {step === 4 && (
          <button type="button" onClick={() => { onSkipNotifications(); next(); }} className="min-h-[40px] mt-1 text-[13px] font-extrabold text-gray-300">Maybe later</button>
        )}
      </div>
    </div>
  );
}
