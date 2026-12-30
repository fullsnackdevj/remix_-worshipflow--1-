import React, { useState, useEffect, useCallback } from "react";
import { Send, Check } from "lucide-react";
import { popupPrimary, popupSecondary } from "./PopupCard";

import { db } from "./firebase";
import { doc, getDoc, setDoc, updateDoc, arrayUnion, arrayRemove, onSnapshot } from "firebase/firestore";
import { Member } from "./types";
import { inChurch } from "./church";

// ── Role theme config ─────────────────────────────────────────────────────────
interface RoleTheme {
  label: string;
  pillBg: string;
  pillText: string;
  message: string;
  verse: string;
  verseRef: string;
}

const ROLE_THEMES: Record<string, RoleTheme> = {
  admin: {
    label: "Admin",
    pillBg: "bg-amber-500/20", pillText: "text-amber-700 dark:text-amber-300",
    message: "Your leadership and heart for ministry keep this team running strong. We are so grateful for everything you do!",
    verse: "\"And whatever you do, whether in word or deed, do it all in the name of the Lord Jesus.\"",
    verseRef: "— Colossians 3:17 (NIV)",
  },
  leader: {
    label: "Worship Leader",
    pillBg: "bg-indigo-500/20", pillText: "text-indigo-700 dark:text-indigo-300",
    message: "Your voice carries the presence of God into our worship every single week. Leading us is your calling!",
    verse: "\"Shout for joy to the LORD, all the earth. Worship the LORD with gladness; come before him with joyful songs.\"",
    verseRef: "— Psalm 100:1–2 (NIV)",
  },
  planning_lead: {
    label: "Planning Lead",
    pillBg: "bg-rose-500/20", pillText: "text-rose-700 dark:text-rose-300",
    message: "Behind every great service is a great plan — and that's you! The team is blessed to have your gifts.",
    verse: "\"Commit to the LORD whatever you do, and he will establish your plans.\"",
    verseRef: "— Proverbs 16:3 (NIV)",
  },
  musician: {
    label: "Musician",
    pillBg: "bg-purple-500/20", pillText: "text-purple-700 dark:text-purple-300",
    message: "Your musical gift is a blessing to our whole team and congregation. Keep playing for the glory of God!",
    verse: "\"Praise him with the sounding of the trumpet, praise him with the harp and lyre.\"",
    verseRef: "— Psalm 150:3 (NIV)",
  },
  audio_tech: {
    label: "Audio / Tech",
    pillBg: "bg-teal-500/20", pillText: "text-teal-700 dark:text-teal-300",
    message: "The ministry wouldn't sound right without you. Your faithful work behind the scenes makes everything possible!",
    verse: "\"Whatever you do, work at it with all your heart, as working for the Lord, not for human masters.\"",
    verseRef: "— Colossians 3:23 (NIV)",
  },
  qa_specialist: {
    label: "QA Specialist",
    pillBg: "bg-fuchsia-500/20", pillText: "text-fuchsia-700 dark:text-fuchsia-300",
    message: "Your attention to detail ensures everything runs smoothly. The whole team benefits from your dedication!",
    verse: "\"The wisdom of the prudent is to give thought to their ways.\"",
    verseRef: "— Proverbs 14:8 (NIV)",
  },
  member: {
    label: "Member",
    pillBg: "bg-indigo-500/20", pillText: "text-indigo-700 dark:text-indigo-300",
    message: "We are so blessed to do ministry alongside you. Your presence and heart make our team complete!",
    verse: "\"For I know the plans I have for you, declares the LORD, plans to prosper you and not to harm you, plans to give you hope and a future.\"",
    verseRef: "— Jeremiah 29:11 (NIV)",
  },
};

// ── Map member.roles[] → theme key (priority order) ──────────────────────────
function resolveThemeKey(memberRoles: string[], accessRole?: string): string {
  const all = [...(memberRoles ?? [])].map(r => r.toLowerCase());

  // Access-level admin always wins
  if (all.includes("admin") || accessRole === "admin") return "admin";

  // Vocal leadership
  if (all.some(r => r.includes("worship leader") || r === "leader") || accessRole === "leader") return "leader";

  // Planning
  if (all.some(r => r.includes("planning")) || accessRole === "planning_lead") return "planning_lead";

  // Tech / Production roles from constants.ts
  const techRoles = ["audio", "tech", "obs", "live stream", "presentation", "lighting", "camera", "stream"];
  if (all.some(r => techRoles.some(t => r.includes(t))) || accessRole === "audio_tech") return "audio_tech";

  // QA
  if (all.some(r => r.includes("qa")) || accessRole === "qa_specialist") return "qa_specialist";

  // All instrumental/vocal musician roles from constants.ts
  const musicRoles = ["drummer", "bassist", "guitar", "keys", "pianist", "vocalist", "singer", "backup", "choir", "musician", "violin", "saxophone", "trumpet", "keyboard"];
  if (all.some(r => musicRoles.some(m => r.includes(m))) || accessRole === "musician") return "musician";

  return "member";
}

// ── Avatar — supports both http URLs and base64 data:image ───────────────────
function Avatar({ photo, name, className }: { photo?: string | null; name: string; className: string }) {
  const [err, setErr] = useState(false);
  const initials = (name || "?").split(" ").map(w => w[0]).join("").slice(0, 2).toUpperCase();
  // Accept both http(s) URLs and base64 data URLs
  const isValidPhoto = !!photo && !err && (photo.startsWith("http") || photo.startsWith("data:image"));
  return isValidPhoto
    ? <img src={photo!} alt={name} className={`rounded-full object-cover shrink-0 ${className}`} onError={() => setErr(true)} />
    : <span className={`rounded-full shrink-0 flex items-center justify-center font-extrabold text-white bg-gradient-to-br from-cyan-500 to-indigo-600 ${className}`}>{initials}</span>;
}

// ── Props ─────────────────────────────────────────────────────────────────────
interface Wish { userId: string; name: string; photo: string; message: string; sentAt: string; }

interface BirthdayCardProps {
  key?: React.Key;
  member: Member;
  currentUserId: string;
  currentUserName: string;
  currentUserEmail?: string;
  currentUserPhoto?: string;
  celebrantRole?: string;
  /** Called after a greeting is successfully sent, with the celebrant's member ID */
  onGreetingSent?: (memberId: string) => void;
}

const REACTION_EMOJIS = [] as const;


// ── Main component ────────────────────────────────────────────────────────────
export default function BirthdayCard({
  member, currentUserId, currentUserName, currentUserEmail, currentUserPhoto, celebrantRole, onGreetingSent,
}: BirthdayCardProps) {

  const theme = ROLE_THEMES[resolveThemeKey(member.roles ?? [], celebrantRole)] ?? ROLE_THEMES.member;
  const firstName = member.firstName ?? member.name.split(" ")[0];


  // Is the currently logged-in user the birthday person?
  const isSelf = !!currentUserEmail && !!member.email &&
    currentUserEmail.trim().toLowerCase() === member.email.trim().toLowerCase();

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }); // YYYY-MM-DD
  const docId = `${member.id}_${today}`;
  const reactDocRef = doc(db, inChurch("birthday_reactions"), docId);

  const MAX_WISHES = 1; // max wishes one user can send per celebrant per day

  const [reactions, setReactions] = useState<Record<string, string[]>>({});
  const [wishes, setWishes]       = useState<Wish[]>([]);
  const [wishers, setWishers]     = useState<string[]>([]);
  const [loadingReact, setLoadingReact] = useState(false);
  const [showWishBox, setShowWishBox] = useState(false);
  const [wishText, setWishText]   = useState("");
  const [sending, setSending]     = useState(false);
  const [sent, setSent]           = useState(false);
  // Guards the button until Firestore confirms whether this user already sent
  const [reactionsLoaded, setReactionsLoaded] = useState(false);

  // Live-sync reactions + wishes via real-time listener
  useEffect(() => {
    setReactionsLoaded(false); // reset when celebrant changes
    const unsub = onSnapshot(reactDocRef, (snap) => {
      setReactionsLoaded(true); // Firestore responded — we know the real state
      if (!snap.exists()) return;
      const data = snap.data();
      setReactions(data.reactions ?? {});
      const w: string[] = data.wishers ?? [];
      setWishers(w);
      setWishes(data.wishes ?? []);
    }, () => {
      setReactionsLoaded(true); // also unblock on error so user isn't stuck
    });
    return () => unsub();
  }, [docId]);

  // Derived — how many times this user has already sent a wish today
  const myWishCount = wishes.filter(w => w.userId === currentUserId).length;
  const hasReachedLimit = myWishCount >= MAX_WISHES;
  const wishesLeft = MAX_WISHES - myWishCount;

  // ── Self-healing sync: Firestore is the source of truth ──────────────────
  // The localStorage "already greeted" key might be missing if:
  //   • The user sent before this fix was deployed
  //   • localStorage was cleared
  //   • The API call failed but the wish was partially saved
  // Solution: the moment Firestore confirms this user already sent today,
  // call onGreetingSent immediately — this writes the key AND closes the modal.
  const healedRef = React.useRef(false);
  useEffect(() => {
    if (!isSelf && reactionsLoaded && hasReachedLimit && !healedRef.current) {
      healedRef.current = true;
      onGreetingSent?.(member.id);
    }
  }, [reactionsLoaded, hasReachedLimit, isSelf]);



  // Toggle emoji reaction (Firestore)
  const handleReact = useCallback(async (emoji: string) => {
    if (loadingReact) return;
    setLoadingReact(true);
    const current = reactions[emoji] ?? [];
    const hasReacted = current.includes(currentUserId);
    setReactions(prev => ({
      ...prev,
      [emoji]: hasReacted
        ? prev[emoji].filter(id => id !== currentUserId)
        : [...(prev[emoji] ?? []), currentUserId],
    }));
    try {
      const snap = await getDoc(reactDocRef);
      if (!snap.exists()) {
        await setDoc(reactDocRef, { memberId: member.id, date: today, reactions: { [emoji]: [currentUserId] }, wishers: [], wishes: [] });
      } else {
        await updateDoc(reactDocRef, {
          [`reactions.${emoji}`]: hasReacted ? arrayRemove(currentUserId) : arrayUnion(currentUserId),
        });
      }
    } catch {
      setReactions(prev => ({ ...prev, [emoji]: current }));
    } finally {
      setLoadingReact(false);
    }
  }, [reactions, currentUserId, loadingReact]);

  // Open the wish text box
  const handleWishClick = () => {
    if (hasReachedLimit) return;
    setShowWishBox(true);
  };

  // Submit wish message → /api/birthday-wish (writes Firestore + fires notification)
  const handleSendWish = async () => {
    if (sending || hasReachedLimit) return;
    setSending(true);
    const message = wishText.trim() || "Happy Birthday! 🎉";
    // ── Optimistic UI update ───────────────────────────────────────────────
    setSent(true);
    setShowWishBox(false);
    setWishText("");
    const newWish: Wish = {
      userId: currentUserId,
      name: currentUserName,
      photo: currentUserPhoto?.startsWith("http") ? currentUserPhoto : "",
      message,
      sentAt: new Date().toISOString(),
    };
    setWishes(prev => [...prev, newWish]);
    setWishers(prev => prev.includes(currentUserId) ? prev : [...prev, currentUserId]);

    // ── Notify parent IMMEDIATELY (before the API call) ────────────────────
    // This ensures the localStorage "already greeted" key is written RIGHT NOW,
    // so no matter how fast the user navigates away, the modal will never pop again.
    onGreetingSent?.(member.id);

    try {
      await fetch("/api/birthday-wish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memberId: member.id,
          memberName: member.name,
          date: today,
          senderUserId: currentUserId,
          senderName: currentUserName,
          senderPhoto: currentUserPhoto?.startsWith("http") ? currentUserPhoto : "",
          message,
        }),
      });
    } catch {
      // Revert optimistic UI on failure
      setSent(false);
      setWishes(prev => prev.filter((w, i) => !(w.userId === currentUserId && i === prev.length - 1)));
    } finally {
      setSending(false);
      setTimeout(() => setSent(false), 2000);
    }
  };

  return (
    // overflow-clip (not hidden) lets the button area stay in view while the card scrolls
    <div className="w-full shrink-0 flex flex-col overflow-clip rounded-[26px] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl">
      {/* Same picture top as the other popups, with the celebrant in its centre */}
      <div className="shrink-0 h-[112px] sm:h-[128px] bg-[#030108] bg-cover" style={{ backgroundImage: "url(/signin-bg.webp)", backgroundPosition: "center 55%" }} />

      <div className="flex flex-col items-center gap-3 px-[18px] pb-4 text-center">
        <Avatar photo={member.photo} name={member.name} className="relative -mt-[46px] w-[92px] h-[92px] text-[28px] border-4 border-white dark:border-gray-900" />

        <div>
          <h2 className="text-[22px] font-extrabold leading-tight text-balance break-words text-gray-900 dark:text-white">
            {isSelf ? `It's your birthday, ${firstName}!` : `Happy birthday, ${firstName}!`}
          </h2>
          <span className={`mt-1.5 inline-block px-3 py-1 rounded-full text-[11.5px] font-extrabold ${theme.pillBg} ${theme.pillText}`}>{theme.label}</span>
        </div>

        {!isSelf && <p className="text-[13.5px] font-semibold leading-relaxed text-gray-500 dark:text-gray-400">{theme.message}</p>}

        <div className="w-full rounded-2xl bg-gray-100 dark:bg-gray-800 px-3.5 py-3 text-left">
          <p className="text-[12.5px] leading-relaxed text-gray-800 dark:text-gray-200">{theme.verse}</p>
          <p className="mt-1.5 text-[11.5px] font-extrabold text-gray-500 dark:text-gray-400">{theme.verseRef.replace("— ", "")}</p>
        </div>

        {/* ── Birthday person: the greetings from the team ── */}
        {isSelf && wishes.length > 0 && (
          <div className="w-full text-left">
            <div className="flex justify-between gap-2 mb-2 text-[13px] font-extrabold text-gray-900 dark:text-white">
              <p>Greetings from your team</p>
              <span className="text-gray-500 dark:text-gray-400">{wishes.length}</span>
            </div>
            <div className="space-y-2 max-h-52 overflow-y-auto no-scrollbar">
              {wishes.map((w, i) => (
                <div key={i} className="flex items-start gap-2.5">
                  <Avatar photo={w.photo} name={w.name} className="w-[34px] h-[34px] text-[11px]" />
                  <div className="flex-1 min-w-0 rounded-2xl bg-gray-100 dark:bg-gray-800 px-3 py-2">
                    <p className="text-[12.5px] font-extrabold text-gray-900 dark:text-white">{w.name}</p>
                    <p className="mt-0.5 text-[13px] leading-snug break-words text-gray-700 dark:text-gray-300">{w.message || "Happy Birthday! 🎉"}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {isSelf && wishes.length === 0 && (
          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">No greetings yet. Your teammates will show up here.</p>
        )}
      </div>

      {/* ── Teammate: button area, held until Firestore confirms ── */}
      {!isSelf && (
        <div className="sticky bottom-0 px-4 pt-3 pb-4 border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900">
          {!reactionsLoaded ? (
            <div className="h-12 rounded-2xl bg-gray-100 dark:bg-gray-800 animate-pulse" />
          ) : hasReachedLimit ? (
            <div className="text-center">
              <div className="min-h-[48px] flex items-center justify-center gap-2 rounded-2xl text-sm font-extrabold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                <Check size={17} />Greeting sent
              </div>
              {wishers.length > 0 && (
                <p className="mt-1.5 text-xs font-bold text-gray-500 dark:text-gray-400">
                  {wishers.length} teammate{wishers.length !== 1 ? "s" : ""} sent greetings
                </p>
              )}
            </div>
          ) : showWishBox ? (
            <div className="space-y-2">
              <textarea
                autoFocus
                rows={3}
                value={wishText}
                onChange={e => setWishText(e.target.value)}
                maxLength={200}
                aria-label="Your birthday message"
                placeholder={`Write a message for ${firstName}... (optional)`}
                className="block w-full px-3 py-2.5 rounded-2xl text-sm resize-none bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white placeholder-gray-500 focus:outline-none focus:border-indigo-500"
              />
              <div className="flex gap-2">
                <button onClick={() => setShowWishBox(false)} className={popupSecondary}>Cancel</button>
                <button onClick={handleSendWish} disabled={sending} className={popupPrimary}>
                  {sending ? "Sending..." : <><Send size={16} />Send</>}
                </button>
              </div>
            </div>
          ) : (
            <button onClick={handleWishClick} className={popupPrimary}>Send birthday greetings</button>
          )}
        </div>
      )}
    </div>
  );
}
