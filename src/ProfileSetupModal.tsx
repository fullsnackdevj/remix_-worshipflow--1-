import React, { useState, useRef } from "react";
import DatePicker from "./DatePicker";
import { ROLE_CATEGORIES } from "./constants";
import { Check, ChevronDown, AlertTriangle } from "lucide-react";

interface ProfileSetupModalProps {
  user: { displayName?: string | null; email?: string | null; photoURL?: string | null };
  onSuccess: (newMember: any) => void;
}

export default function ProfileSetupModal({ user, onSuccess }: ProfileSetupModalProps) {
  // Pre-fill from Google account
  const googleNameParts = (user.displayName || "").trim().split(/\s+/);
  const [firstName,  setFirstName]  = useState(googleNameParts[0] || "");
  const [lastName,   setLastName]   = useState(googleNameParts.slice(1).join(" ") || "");
  const [phone,      setPhone]      = useState("");
  const [birthdate,  setBirthdate]  = useState("");
  const [gender,     setGender]     = useState("");
  const [roles,      setRoles]      = useState<string[]>([]);
  const [showRoles,  setShowRoles]  = useState(false);
  const [errors,     setErrors]     = useState<Record<string, string>>({});
  const [saving,     setSaving]     = useState(false);
  const [done,       setDone]       = useState(false);

  /** Ref-based guard prevents double-submission on rapid taps before re-render */
  const submittedRef = useRef(false);

  const email    = (user.email    || "").trim().toLowerCase();
  const photoURL = user.photoURL || "";
  const firstName_ = firstName.trim();
  const today = new Date().toISOString().split("T")[0];

  const toggleRole = (role: string) =>
    setRoles(prev => prev.includes(role) ? prev.filter(r => r !== role) : [...prev, role]);

  const validate = () => {
    const e: Record<string, string> = {};
    if (!firstName_.trim())  e.firstName  = "First name is required.";
    if (!phone.trim())        e.phone      = "Phone number is required.";
    else if (!/^\+?[\d\s\-()]{7,}$/.test(phone.trim())) e.phone = "Enter a valid phone number.";
    if (!birthdate)           e.birthdate  = "Birthdate is required.";
    if (!gender)              e.gender     = "Please select your gender.";
    if (roles.length === 0)   e.roles      = "Select at least one role.";
    return e;
  };

  const handleSubmit = async () => {
    // Guard: bail immediately if already submitted (prevents double-tap duplicates)
    if (submittedRef.current || saving) return;
    const e = validate();
    if (Object.keys(e).length) { setErrors(e); return; }
    submittedRef.current = true;
    setSaving(true);
    setErrors({});
    const submittedPayload = {
      firstName: firstName.trim(),
      middleInitial: "",
      lastName: lastName.trim(),
      name: [firstName.trim(), lastName.trim()].filter(Boolean).join(" "),
      phone: phone.trim(),
      email,
      photo: photoURL,
      roles,
      status: "active",
      birthdate,
      gender,
      notes: "",
    };
    try {
      const res = await fetch("/api/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submittedPayload),
      });
      if (!res.ok) throw new Error("Failed");
      const { id } = await res.json();
      setDone(true);
      // Pass the FULL record (with email) back so App.tsx can resolve myMemberProfile immediately
      setTimeout(() => onSuccess({ id, ...submittedPayload }), 1500);
    } catch {
      submittedRef.current = false; // allow retry on failure
      setErrors({ submit: "Something went wrong. Please try again." });
    } finally {
      setSaving(false);
    }
  };


  const label = "block text-xs font-extrabold text-gray-500 dark:text-gray-400 mb-1.5";
  const field = (bad?: string) => `w-full min-h-[46px] px-3.5 rounded-[14px] border text-sm font-semibold bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${bad ? "border-red-400" : "border-gray-200 dark:border-gray-700"}`;
  const problem = (msg?: string) => msg ? <p className="mt-1 text-[11.5px] font-bold text-red-500 dark:text-red-400">{msg}</p> : null;

  return (
    /* Full screen on phones, a centred card on wider screens */
    <div className="fixed inset-0 z-[500] flex items-center justify-center bg-gray-950/85 backdrop-blur-sm sm:p-4">
      <div role="dialog" aria-label="Set up your profile"
        className="w-full h-[100dvh] sm:h-auto sm:max-h-[92dvh] sm:max-w-[460px] flex flex-col bg-white dark:bg-gray-900 sm:rounded-[26px] sm:border border-gray-200 dark:border-gray-700 shadow-2xl overflow-hidden">

        {done ? (
          /* ── Success ── */
          <div className="flex-1 sm:flex-none flex flex-col items-center justify-center py-16 px-8 text-center">
            <span className="w-[66px] h-[66px] rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-3.5">
              <Check size={30} strokeWidth={2.6} />
            </span>
            <h2 className="text-[21px] font-extrabold text-gray-900 dark:text-white">Profile created</h2>
            <p className="mt-1 text-[13px] text-gray-500 dark:text-gray-400" role="status">
              Welcome to the team, <span className="font-bold text-indigo-600 dark:text-indigo-400">{firstName_}</span>. Taking you in…
            </p>
          </div>
        ) : (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-5 pt-[max(1.125rem,env(safe-area-inset-top))] pb-4">
              {/* ── Header ── */}
              <div className="flex items-center gap-3.5 mb-5">
                {photoURL ? (
                  <img src={photoURL} alt={firstName_} className="w-14 h-14 rounded-full object-cover shrink-0" />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-indigo-600 text-white flex items-center justify-center text-xl font-extrabold shrink-0">
                    {(firstName_[0] || "?").toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="text-[21px] font-extrabold leading-tight text-gray-900 dark:text-white break-words">Hi {firstName_ || "there"}</h2>
                  <p className="mt-1 text-[13px] leading-normal text-gray-500 dark:text-gray-400">Set up your profile so the team knows who you are.</p>
                </div>
              </div>

              <div className="space-y-3.5">
                {/* Name row */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="min-w-0">
                    <label htmlFor="ps-first" className={label}>First name *</label>
                    <input id="ps-first" type="text" value={firstName} placeholder="First name" className={field(errors.firstName)}
                      onChange={e => { setFirstName(e.target.value); setErrors(p => ({ ...p, firstName: "" })); }} />
                    {problem(errors.firstName)}
                  </div>
                  <div className="min-w-0">
                    <label htmlFor="ps-last" className={label}>Last name</label>
                    <input id="ps-last" type="text" value={lastName} placeholder="Last name" className={field()}
                      onChange={e => setLastName(e.target.value)} />
                  </div>
                </div>

                {/* Email — locked */}
                <div>
                  <span className={label}>Email, from your Google account</span>
                  <div className="flex items-center gap-2 min-h-[46px] px-3.5 rounded-[14px] border border-dashed border-gray-300 dark:border-gray-700">
                    <Check size={16} strokeWidth={2.6} className="text-emerald-500 shrink-0" />
                    <span className="text-[13.5px] font-bold text-gray-500 dark:text-gray-400 truncate">{email}</span>
                  </div>
                </div>

                {/* Phone */}
                <div>
                  <label htmlFor="ps-phone" className={label}>Phone number *</label>
                  <input id="ps-phone" type="tel" value={phone} placeholder="+63 9XX XXX XXXX" className={field(errors.phone)}
                    onChange={e => { setPhone(e.target.value); setErrors(p => ({ ...p, phone: "" })); }} />
                  {problem(errors.phone)}
                </div>

                {/* Gender */}
                <div>
                  <span className={label}>Gender *</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {["Male", "Female", "Prefer not to say"].map(g => (
                      <button key={g} type="button" aria-pressed={gender === g}
                        onClick={() => { setGender(g); setErrors(p => ({ ...p, gender: "" })); }}
                        className={`min-h-[40px] rounded-[13px] border text-[13px] font-extrabold transition-colors ${gender === g
                          ? "bg-indigo-600 border-indigo-600 text-white"
                          : "border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300"}`}>
                        {g === "Prefer not to say" ? "Private" : g}
                      </button>
                    ))}
                  </div>
                  {problem(errors.gender)}
                </div>

                {/* Birthdate */}
                <div>
                  <span className={label}>Birthdate *</span>
                  <DatePicker
                    value={birthdate}
                    onChange={v => { setBirthdate(v); setErrors(p => ({ ...p, birthdate: "" })); }}
                    max={today}
                    min="1920-01-01"
                    placeholder="Select your birthdate"
                    error={!!errors.birthdate}
                  />
                  {problem(errors.birthdate)}
                </div>

                {/* Roles */}
                <div>
                  <span className={label}>Your roles *</span>
                  <button type="button" onClick={() => setShowRoles(p => !p)} aria-expanded={showRoles}
                    className={`${field(errors.roles)} flex items-center justify-between gap-2 py-2 text-left`}>
                    <span className={`min-w-0 ${roles.length === 0 ? "text-gray-400" : ""}`}>
                      {roles.length === 0 ? "Select your roles" : roles.join(", ")}
                    </span>
                    <ChevronDown size={16} className={`shrink-0 text-gray-400 transition-transform ${showRoles ? "rotate-180" : ""}`} />
                  </button>
                  {problem(errors.roles)}

                  {showRoles && ROLE_CATEGORIES.map(cat => (
                    <div key={cat.label}>
                      <p className="mt-3 mb-1.5 text-[11.5px] font-extrabold text-gray-500 dark:text-gray-400">{cat.label}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {cat.roles.map(role => (
                          <button key={role} type="button" aria-pressed={roles.includes(role)}
                            onClick={() => { toggleRole(role); setErrors(p => ({ ...p, roles: "" })); }}
                            className={`min-h-[36px] px-3.5 rounded-full border text-[12.5px] font-extrabold transition-colors ${roles.includes(role)
                              ? "bg-indigo-600 border-indigo-600 text-white"
                              : "border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300"}`}>
                            {role}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* ── Footer: always in reach ── */}
            <div className="shrink-0 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-200 dark:border-gray-800">
              {errors.submit && (
                <p role="alert" className="flex items-center justify-center gap-1.5 mb-2 text-xs font-bold text-red-500">
                  <AlertTriangle size={14} /> {errors.submit}
                </p>
              )}
              {!errors.submit && Object.values(errors).some(Boolean) && (
                <p role="alert" className="mb-2 text-center text-xs font-bold text-red-500">Please check the fields marked in red.</p>
              )}
              <button type="button" onClick={handleSubmit} disabled={saving}
                className={`w-full min-h-[50px] rounded-[17px] text-[14.5px] font-extrabold transition-colors ${saving
                  ? "bg-gray-200 dark:bg-gray-700 text-gray-400 cursor-not-allowed"
                  : "bg-indigo-600 hover:bg-indigo-500 text-white"}`}>
                {saving ? "Saving your profile…" : "Set up my profile"}
              </button>
              <p className="mt-2 text-center text-[11px] text-gray-500 dark:text-gray-400">
                This step is required to continue using WorshipFlow.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
