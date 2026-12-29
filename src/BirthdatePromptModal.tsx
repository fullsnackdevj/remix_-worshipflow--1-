import PopupCard, { popupTitle, popupText, popupPrimary } from "./PopupCard";
import { Check } from "lucide-react";
import React, { useState } from "react";
import DatePicker from "./DatePicker";

interface BirthdatePromptModalProps {
  memberName: string;
  memberId: string;
  onSuccess: (birthdate: string) => void;
}

function formatBirthdateDisplay(ymd: string): string {
  if (!ymd) return "";
  const [y, m, d] = ymd.split("-").map(Number);
  const months = ["January","February","March","April","May","June",
                  "July","August","September","October","November","December"];
  return `${months[m-1]} ${d}, ${y}`;
}

export default function BirthdatePromptModal({ memberName, memberId, onSuccess }: BirthdatePromptModalProps) {
  const [birthdate, setBirthdate] = useState("");
  const [error, setError]     = useState("");
  const [saving, setSaving]   = useState(false);
  const [done, setDone]       = useState(false);

  const today = new Date();
  const todayYMD = today.toISOString().split("T")[0];

  const validate = (ymd: string): string | null => {
    if (!ymd) return "Please select your birthdate.";
    const [y, m, d]  = ymd.split("-").map(Number);
    const birthDate  = new Date(y, m - 1, d);
    if (isNaN(birthDate.getTime())) return "Invalid date. Please try again.";
    if (ymd > todayYMD)             return "Birthdate cannot be in the future.";
    if (y < 1920)                   return "Please enter a valid birthdate (after 1920).";
    // Must be at least 13 years old
    const minAge = new Date(today.getFullYear() - 13, today.getMonth(), today.getDate());
    if (birthDate > minAge)         return "You must be at least 13 years old to be registered.";
    return null;
  };

  const handleSubmit = async () => {
    const err = validate(birthdate);
    if (err) { setError(err); return; }
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/members/${memberId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ birthdate }),
      });
      if (!res.ok) throw new Error("Failed to save");
      setDone(true);
      // Give user a moment to see the success message, then close
      setTimeout(() => onSuccess(birthdate), 2200);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const firstName = memberName.split(" ")[0];

  return done ? (
    <PopupCard label="Birthday saved" z="z-[500]">
      <span className="mx-auto mb-3 w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
        <Check size={26} strokeWidth={2.6} />
      </span>
      <h2 className={popupTitle}>Thank you, {firstName}!</h2>
      <p className={popupText} role="status">
        Your birthday <span className="font-bold text-indigo-600 dark:text-indigo-400">{formatBirthdateDisplay(birthdate)}</span> has been saved.
      </p>
    </PopupCard>
  ) : (
    <PopupCard
      label="Add your birthdate"
      z="z-[500]"
      footer={
        <button type="button" onClick={handleSubmit} disabled={saving || !birthdate} className={popupPrimary}>
          {saving ? "Saving…" : "Save my birthday"}
        </button>
      }
    >
      <h2 className={popupTitle}>One quick update, {firstName}!</h2>
      <p className={popupText}>Please enter your birthdate so we can celebrate with you.</p>
      <div className="mt-4 text-left">
        <DatePicker
          value={birthdate}
          onChange={v => { setBirthdate(v); setError(""); }}
          max={todayYMD}
          min="1920-01-01"
          placeholder="Select your birthdate"
          error={!!error}
        />
        {error && <p role="alert" className="mt-1.5 text-xs font-bold text-red-500">{error}</p>}
      </div>
      <p className="mt-3 text-[11.5px] leading-relaxed text-gray-500 dark:text-gray-400">
        Only used to celebrate your birthday in the team. Kept private and visible only to administrators. This step is required.
      </p>
    </PopupCard>
  );
}
