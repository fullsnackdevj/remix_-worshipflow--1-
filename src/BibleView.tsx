import React, { useRef, useState, useEffect, useCallback, memo } from "react";
import {
  Bookmark, ChevronDown, X, Plus, Check, Loader2, RefreshCw, CheckCircle2, Trash2, ChevronLeft, ChevronRight, Copy, PlusCircle, Edit3, ScrollText, Info, Search, CalendarDays,
} from "lucide-react";

// ── SoapForm ─────────────────────────────────────────────────────────────
// Isolated memoized component so keystrokes only re-render this subtree,
// NOT the entire BibleView (verse list, selectors, etc).
interface SoapFormValues { title: string; scriptureRef: string; scripture: string; observation: string; application: string; prayer: string; }
interface SoapFormProps {
  initialValues: SoapFormValues;
  editingId: string | null;
  saving: boolean;
  onSave: (values: SoapFormValues) => void;
  onCancel: () => void;
}
const SoapForm = memo(function SoapForm({ initialValues, editingId, saving, onSave, onCancel }: SoapFormProps) {
  const [f, setF] = useState<SoapFormValues>(initialValues);
  // Sync when parent resets (new form opened or edit started)
  useEffect(() => { setF(initialValues); }, [initialValues]);

  const set = (k: keyof SoapFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF(prev => ({ ...prev, [k]: e.target.value }));

  const canSave = f.title.trim() || f.scripture.trim() || f.observation.trim();

  const fieldCls = "w-full rounded-xl px-3 py-2.5 text-base outline-none border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:border-indigo-500";

  const parts = [
    ["scripture", "S", "Scripture", "Write out the verse word-for-word", '"For God so loved the world that he gave his one and only Son..." (write the verse out yourself)', "bg-indigo-500/20 text-indigo-500"],
    ["observation", "O", "Observation", "What is happening? Who is the audience?", "What did you notice? What is the context of this passage?", "bg-orange-500/20 text-orange-500"],
    ["application", "A", "Application", "How does this change my behavior today?", "What specific action or change will you make today based on this truth?", "bg-emerald-500/20 text-emerald-500"],
    ["prayer", "P", "Prayer", "Ask God to help you live it out", "Lord, help me to... (write your personal prayer here)", "bg-pink-500/20 text-pink-500"],
  ] as const;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex-1 overflow-y-auto px-3 pb-4"
        style={{ scrollbarWidth: "thin", scrollbarColor: "var(--wf-reader-border) transparent" }}>
        <input value={f.title} onChange={set("title")} aria-label="Devotion title"
          placeholder="Devotion title (e.g. Walking in Faith)"
          className={`${fieldCls} font-semibold`} />
        {parts.map(([key, letter, label, help, placeholder, color]) => (
          <div key={key} className="mt-4">
            <div className="flex items-center gap-2.5 mb-2">
              <span className={`shrink-0 w-7 h-7 rounded-lg flex items-center justify-center text-[13px] font-black ${color}`}>{letter}</span>
              <div className="min-w-0">
                <p className="text-sm font-bold" style={{ color: "var(--wf-reader-text-1)" }}>{label}</p>
                <p className="text-xs" style={{ color: "var(--wf-reader-text-3)" }}>{help}</p>
              </div>
            </div>
            {key === "scripture" && (
              <input value={f.scriptureRef} onChange={set("scriptureRef")} aria-label="Reference"
                placeholder="Reference (e.g. John 3:16)" className={`${fieldCls} mb-1.5`} />
            )}
            <textarea value={f[key]} onChange={set(key)} aria-label={label} placeholder={placeholder}
              rows={4} className={`${fieldCls} resize-y leading-relaxed`} />
          </div>
        ))}
      </div>

      {/* Actions stay at the bottom */}
      {!canSave && (
        <p className="shrink-0 px-3 pt-2 text-xs text-center" style={{ color: "var(--wf-reader-text-3)" }}>Add a title, scripture or observation to save.</p>
      )}
      <div className="shrink-0 flex gap-2 px-3 py-2.5" style={{ borderTop: "1px solid var(--wf-reader-surface-hi)" }}>
        <button onClick={onCancel}
          className="flex-1 min-h-[44px] rounded-xl text-sm font-bold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200">
          Cancel
        </button>
        <button onClick={() => onSave(f)}
          disabled={saving || !canSave}
          className="flex-1 flex items-center justify-center gap-2 min-h-[44px] rounded-xl text-sm font-bold bg-indigo-600 text-white disabled:opacity-40">
          {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
          {editingId ? "Update" : "Save Devotion"}
        </button>
      </div>
    </div>
  );
});

import {
  doc, setDoc, onSnapshot,
  collection, addDoc, deleteDoc, updateDoc, query, orderBy,
} from "firebase/firestore";
import { db } from "./firebase";
import { PARTS, PLAN_NAME, PlanCalendar, PlanDay, PlanReading, ReminderSwitch, dayName, doneKey, firstUnread, planToday, useReadingPlan } from "./ReadingPlan";
import { PLAN } from "./readingPlanData";

interface BibleVerse    { verse: number; text: string; }
interface CollectedVerse { ref: string; text: string; translation: string; savedAt: string; }
interface DevotionNote  {
  id: string;
  title: string;
  // SOAP fields
  scripture: string;    // S — verse written out word-for-word
  scriptureRef: string; // reference badge (e.g. "John 3:16")
  observation: string;  // O — what is happening in the text
  application: string;  // A — how it changes my behavior today
  prayer: string;       // P — short prayer
  // legacy fallback
  body?: string;
  createdAt: string;
}

const BIBLE_BOOKS = [
  { name: "Genesis", chapters: 50 }, { name: "Exodus", chapters: 40 },
  { name: "Leviticus", chapters: 27 }, { name: "Numbers", chapters: 36 },
  { name: "Deuteronomy", chapters: 34 }, { name: "Joshua", chapters: 24 },
  { name: "Judges", chapters: 21 }, { name: "Ruth", chapters: 4 },
  { name: "1 Samuel", chapters: 31 }, { name: "2 Samuel", chapters: 24 },
  { name: "1 Kings", chapters: 22 }, { name: "2 Kings", chapters: 25 },
  { name: "1 Chronicles", chapters: 29 }, { name: "2 Chronicles", chapters: 36 },
  { name: "Ezra", chapters: 10 }, { name: "Nehemiah", chapters: 13 },
  { name: "Esther", chapters: 10 }, { name: "Job", chapters: 42 },
  { name: "Psalms", chapters: 150 }, { name: "Proverbs", chapters: 31 },
  { name: "Ecclesiastes", chapters: 12 }, { name: "Song of Solomon", chapters: 8 },
  { name: "Isaiah", chapters: 66 }, { name: "Jeremiah", chapters: 52 },
  { name: "Lamentations", chapters: 5 }, { name: "Ezekiel", chapters: 48 },
  { name: "Daniel", chapters: 12 }, { name: "Hosea", chapters: 14 },
  { name: "Joel", chapters: 3 }, { name: "Amos", chapters: 9 },
  { name: "Obadiah", chapters: 1 }, { name: "Jonah", chapters: 4 },
  { name: "Micah", chapters: 7 }, { name: "Nahum", chapters: 3 },
  { name: "Habakkuk", chapters: 3 }, { name: "Zephaniah", chapters: 3 },
  { name: "Haggai", chapters: 2 }, { name: "Zechariah", chapters: 14 },
  { name: "Malachi", chapters: 4 },
  { name: "Matthew", chapters: 28 }, { name: "Mark", chapters: 16 },
  { name: "Luke", chapters: 24 }, { name: "John", chapters: 21 },
  { name: "Acts", chapters: 28 }, { name: "Romans", chapters: 16 },
  { name: "1 Corinthians", chapters: 16 }, { name: "2 Corinthians", chapters: 13 },
  { name: "Galatians", chapters: 6 }, { name: "Ephesians", chapters: 6 },
  { name: "Philippians", chapters: 4 }, { name: "Colossians", chapters: 4 },
  { name: "1 Thessalonians", chapters: 5 }, { name: "2 Thessalonians", chapters: 3 },
  { name: "1 Timothy", chapters: 6 }, { name: "2 Timothy", chapters: 4 },
  { name: "Titus", chapters: 3 }, { name: "Philemon", chapters: 1 },
  { name: "Hebrews", chapters: 13 }, { name: "James", chapters: 5 },
  { name: "1 Peter", chapters: 5 }, { name: "2 Peter", chapters: 3 },
  { name: "1 John", chapters: 5 }, { name: "2 John", chapters: 1 },
  { name: "3 John", chapters: 1 }, { name: "Jude", chapters: 1 },
  { name: "Revelation", chapters: 22 },
];

const TRANSLATIONS = [
  { label: "NIV",  slug: "NIV",    api: "bgw", full: "New International Version" },
  { label: "NLT",  slug: "NLT",    api: "bgw", full: "New Living Translation" },
  { label: "ESV",  slug: "ESV",    api: "bgw", full: "English Standard Version" },
  { label: "ERV",  slug: "ERV",    api: "bgw", full: "Easy-to-Read Version" },
  { label: "AMP",  slug: "AMP",    api: "bgw", full: "Amplified Bible" },
  { label: "MBB",  slug: "MBBTAG", api: "bgw", full: "Magandang Balita Biblia" },
];

const MBB_BOOK_NAMES = [
  "Genesis","Exodo","Levitico","Mga Bilang","Deuteronomio",
  "Josue","Mga Hukom","Ruth","1 Samuel","2 Samuel",
  "1 Hari","2 Hari","1 Cronica","2 Cronica","Ezra",
  "Nehemias","Ester","Job","Mga Awit","Mga Kawikaan",
  "Mangangaral","Awit ng mga Awit","Isaias","Jeremias","Panaghoy",
  "Ezekiel","Daniel","Hosea","Joel","Amos",
  "Obadias","Jonas","Micas","Nahum","Habakuk",
  "Sofonias","Hageo","Zacarias","Malaquias",
  "Mateo","Marcos","Lucas","Juan","Mga Gawa",
  "Mga Romano","1 Corinto","2 Corinto","Galacia","Efeso",
  "Filipos","Colosas","1 Tesalonica","2 Tesalonica",
  "1 Timoteo","2 Timoteo","Tito","Filemon",
  "Mga Hebreo","Santiago","1 Pedro","2 Pedro",
  "1 Juan","2 Juan","3 Juan","Judas","Apocalipsis",
];

const cleanText = (raw: string) =>
  raw.replace(/\s+/g, " ").replace(/\s*Footnotes\b.*/i, "").replace(/\s*\bNext\s*$/i, "").replace(/\s*\bPrevious\s*$/i, "").trim();

const HEAD_BTN = "shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center gap-2 px-3 rounded-xl text-sm font-semibold transition-colors";
const HEAD_IDLE = "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700";
const RESULT_GROUP = "rounded-2xl bg-white dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/60";
const RESULT_BTN = "bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200";
const PICK_LABEL = "text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5";
const PICK_BTN = "min-h-[42px] rounded-lg text-sm font-semibold";
const PICK_ON = "bg-indigo-600 text-white";
const PICK_OFF = "bg-gray-100 dark:bg-gray-700/60 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700";

// ─────────────────────────────────────────────────────────────────────────────
export default function BibleView({ userId = "guest", onEnableNotifications }: { userId?: string; onEnableNotifications?: () => Promise<void> }) {

  // ── Reader ───────────────────────────────────────────────────────────────
  const [translation, setTranslation] = useState(TRANSLATIONS[0]);
  const [bookIdx, setBookIdx]   = useState(42);
  const [chapter, setChapter]   = useState(3);
  const [verses, setVerses]     = useState<BibleVerse[]>([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState<string | null>(null);
  const [verseNum, setVerseNum] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [addedSet, setAddedSet] = useState<Set<string>>(new Set());
  const [copiedRef, setCopiedRef] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [openNotes, setOpenNotes]   = useState<Set<string> | null>(null); // null: only the newest devotion is open
  const [openSaved, setOpenSaved]   = useState<Set<string> | null>(null); // null: only the newest book is open
  const [showSearch, setShowSearch] = useState(false);
  const [selVerse, setSelVerse]     = useState<number | null>(null);

  // ── Global search ────────────────────────────────────────────────────────
  const [globalResults, setGlobalResults] = useState<{ reference: string; text: string }[]>([]);
  const [globalTotal, setGlobalTotal]     = useState(0);
  const [globalPage, setGlobalPage]       = useState(1);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalError, setGlobalError]     = useState<string | null>(null);
  const [globalMode, setGlobalMode]       = useState(false);
  const [lastGlobalQuery, setLastGlobalQuery] = useState("");
  const [openAccordions, setOpenAccordions] = useState<Set<string>>(new Set());

  // ── Panel: null | "verses" | "devotions" ─────────────────────────────────
  const [activePanel, setActivePanel]   = useState<"verses" | "devotions" | "plan" | null>(null);

  // ── Reading plan ─────────────────────────────────────────────────────────
  const plan = useReadingPlan(userId);
  const [planPick, setPlanPick] = useState<PlanDay>(() => planToday() ?? { month: 0, day: 0 });
  const [planRead, setPlanRead] = useState<PlanReading | null>(null); // the reading opened from the plan
  const headingRef = useRef<HTMLDivElement>(null);
  const [panelMenu, setPanelMenu] = useState(false); // the phone panel dropdown
  const [started, setStarted] = useState(false); // false until we know which chapter to open first
  const [isMobile, setIsMobile]         = useState(() => typeof window !== "undefined" && window.innerWidth < 640);

  // ── My Verses ────────────────────────────────────────────────────────────
  // ── Bible Info modal ──────────────────────────────────────────────────────
  const INFO_KEY = "wf_bible_info_seen";
  const [infoSeen, setInfoSeen]     = useState(() => !!localStorage.getItem(INFO_KEY));
  const [showInfo, setShowInfo]     = useState(false);
  const openInfo = () => {
    setShowInfo(true);
    if (!infoSeen) { localStorage.setItem(INFO_KEY, "1"); setInfoSeen(true); }
  };

  // Escape closes the book and chapter picker, and the note
  useEffect(() => {
    if (!showPicker && !showInfo) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") { setShowPicker(false); setShowInfo(false); } };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [showPicker, showInfo]);

  const [myVerses, setMyVerses]                 = useState<CollectedVerse[]>([]);
  const [versesLoading, setVersesLoading]       = useState(true);

  // ── My Devotions ─────────────────────────────────────────────────────────
  const [devotions, setDevotions]               = useState<DevotionNote[]>([]);
  const [devotionsLoading, setDevotionsLoading] = useState(true);
  const [showNewForm, setShowNewForm]           = useState(false);
  const [editingId, setEditingId]               = useState<string | null>(null);
  // soapInitial drives the SoapForm child; NOT updated on keystroke
  const blankForm = { title: "", scriptureRef: "", scripture: "", observation: "", application: "", prayer: "" };
  const [soapInitial, setSoapInitial] = useState(blankForm);
  const [savingDevotion, setSavingDevotion]     = useState(false);

  const book = BIBLE_BOOKS[bookIdx];
  const chapterCount = Array.from({ length: book.chapters }, (_, i) => i + 1);
  const displayBookName = translation.slug === "MBBTAG" ? MBB_BOOK_NAMES[bookIdx] : book.name;

  // ── Mobile resize ────────────────────────────────────────────────────────
  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);

  // ── Firestore: My Verses ──────────────────────────────────────────────────
  useEffect(() => {
    if (!userId || userId === "guest") { setVersesLoading(false); return; }
    let unsub: (() => void) | null = null;
    try {
      unsub = onSnapshot(
        doc(db, "users", userId, "bibleCollection", "verses"),
        (snap) => {
          try { const d = snap.data(); setMyVerses(Array.isArray(d?.items) ? d.items : []); } catch { setMyVerses([]); }
          setVersesLoading(false);
        },
        () => setVersesLoading(false)
      );
    } catch { setVersesLoading(false); }
    return () => { try { unsub?.(); } catch { /* noop */ } };
  }, [userId]);

  const persistVerses = useCallback(async (items: CollectedVerse[]) => {
    if (!userId || userId === "guest") return;
    try { await setDoc(doc(db, "users", userId, "bibleCollection", "verses"), { items }); } catch { /* noop */ }
  }, [userId]);

  // ── Firestore: My Devotions ───────────────────────────────────────────────
  useEffect(() => {
    if (!userId || userId === "guest") { setDevotionsLoading(false); return; }
    let unsub: (() => void) | null = null;
    try {
      unsub = onSnapshot(
        query(collection(db, "users", userId, "bibleDevotions"), orderBy("createdAt", "desc")),
        (snap) => {
          try { setDevotions(snap.docs.map(d => ({ id: d.id, ...d.data() } as DevotionNote))); } catch { setDevotions([]); }
          setDevotionsLoading(false);
        },
        () => setDevotionsLoading(false)
      );
    } catch { setDevotionsLoading(false); }
    return () => { try { unsub?.(); } catch { /* noop */ } };
  }, [userId]);

  // ── Devotion CRUD (SOAP) ──────────────────────────────────────────────
  const saveDevotion = async (values: { title: string; scriptureRef: string; scripture: string; observation: string; application: string; prayer: string }) => {
    const hasContent = values.title.trim() || values.scripture.trim() || values.observation.trim();
    if (!hasContent || !userId || userId === "guest") return;
    setSavingDevotion(true);
    const now = new Date().toISOString();
    const payload = { title: values.title, scriptureRef: values.scriptureRef, scripture: values.scripture, observation: values.observation, application: values.application, prayer: values.prayer };
    try {
      if (editingId) {
        await updateDoc(doc(db, "users", userId, "bibleDevotions", editingId), { ...payload, updatedAt: now });
      } else {
        await addDoc(collection(db, "users", userId, "bibleDevotions"), { ...payload, createdAt: now });
      }
      setSoapInitial(blankForm);
      setShowNewForm(false); setEditingId(null);
    } catch (err) {
      console.error("[BibleView] saveDevotion failed:", err);
      alert("Failed to save devotion. Please check your connection and try again.");
    }
    setSavingDevotion(false);
  };

  const startEdit = (note: DevotionNote) => {
    setEditingId(note.id);
    setSoapInitial({ title: note.title, scriptureRef: note.scriptureRef ?? "", scripture: (note as any).scripture ?? (note as any).body ?? "", observation: (note as any).observation ?? "", application: (note as any).application ?? "", prayer: (note as any).prayer ?? "" });
    setShowNewForm(true);
  };

  const deleteDevotion = async (id: string) => {
    if (!userId || userId === "guest") return;
    try { await deleteDoc(doc(db, "users", userId, "bibleDevotions", id)); } catch { /* noop */ }
  };

  // ── My Verses helpers ─────────────────────────────────────────────────────
  // Key is ref + translation slug so NIV/ESV saves are independent
  const handleCollect = (ref: string, text: string) => {
    const key = `${ref}||${translation.slug}`;
    setMyVerses(prev => {
      if (prev.find(v => v.ref === ref && v.translation === translation.label)) return prev;
      const updated = [{ ref, text, translation: translation.label, savedAt: new Date().toISOString() }, ...prev];
      persistVerses(updated);
      return updated;
    });
    setAddedSet(prev => new Set(prev).add(key));
    setTimeout(() => setAddedSet(prev => { const n = new Set(prev); n.delete(key); return n; }), 1500);
  };

  const removeVerse = (ref: string, translationLabel: string) => {
    setMyVerses(prev => { const u = prev.filter(v => !(v.ref === ref && v.translation === translationLabel)); persistVerses(u); return u; });
  };

  const handleCopy = (ref: string, text: string, tLabel: string) => {
    navigator.clipboard.writeText(`"${text}" — ${ref} (${tLabel})`);
    setCopiedRef(ref);
    setTimeout(() => setCopiedRef(null), 1800);
  };

  // ── Fetch chapter ─────────────────────────────────────────────────────────
  const fetchChapter = useCallback(async () => {
    setLoading(true); setError(null); setVerses([]); setVerseNum(""); setSearchQuery("");
    setGlobalMode(false); setGlobalResults([]); setGlobalTotal(0);
    try {
      const res = await fetch(`/api/bible/gateway?book=${encodeURIComponent(book.name)}&chapter=${chapter}&version=${translation.slug}`);
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      const parsed: BibleVerse[] = (data.verses ?? []).map((v: any) => ({ verse: v.verse, text: cleanText(v.text ?? "") }));
      setVerses(parsed.filter(v => v.text.length > 0).sort((a, b) => a.verse - b.verse));
    } catch { setError("Could not load chapter. Check your connection."); }
    setLoading(false);
  }, [translation, bookIdx, chapter, book.name]);

  useEffect(() => { if (started) fetchChapter(); }, [fetchChapter, started]);

  // Open on the first reading of the plan that is not ticked yet, or today's when a reminder was tapped
  useEffect(() => {
    if (started || !plan.loaded) return;
    const today = planToday();
    let asked: string | null = null;
    try { asked = sessionStorage.getItem("wf_open_today_reading"); sessionStorage.removeItem("wf_open_today_reading"); } catch { /* private mode */ }
    const part: 0 | 1 = asked === "1" ? 1 : 0;
    const next = !plan.signedIn || !today ? null
      : asked !== null ? { ...today, part, reading: PLAN[today.month][today.day][part] }
      : firstUnread(plan.done);
    const i = next ? BIBLE_BOOKS.findIndex(b => b.name === next.reading.book) : -1;
    // leave it alone if the person has already chosen something to read
    if (next && i >= 0 && bookIdx === 42 && chapter === 3) { setPlanRead(next); setBookIdx(i); setChapter(next.reading.from); }
    setStarted(true);
  }, [started, plan.loaded, plan.signedIn, plan.done, bookIdx, chapter]);

  // ── Global search ─────────────────────────────────────────────────────────
  const doGlobalSearch = useCallback(async (q: string, page = 1) => {
    if (q.trim().length < 2) return;
    setGlobalLoading(true); setGlobalError(null); setGlobalMode(true);
    setLastGlobalQuery(q.trim()); setGlobalPage(page);
    try {
      const res = await fetch(`/api/bible/search?q=${encodeURIComponent(q.trim())}&version=${translation.slug}&page=${page}`);
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setGlobalResults(data.results ?? []); setGlobalTotal(data.total ?? 0);
    } catch { setGlobalError("Search failed."); setGlobalResults([]); }
    setGlobalLoading(false);
  }, [translation.slug]);

  useEffect(() => { setSelVerse(null); }, [translation, bookIdx, chapter]);

  // Going somewhere else ends the plan reading
  useEffect(() => {
    setPlanRead(p => p && p.reading.book === book.name && chapter >= p.reading.from && chapter <= p.reading.to ? p : null);
  }, [book.name, chapter]);

  const showHeading = () => requestAnimationFrame(() => headingRef.current?.scrollIntoView({ block: "start" }));
  const openReading = (r: PlanReading) => {
    const i = BIBLE_BOOKS.findIndex(b => b.name === r.reading.book);
    if (i < 0) return;
    setPlanRead(r); setBookIdx(i); setChapter(r.reading.from);
    setVerseNum(""); setSearchQuery(""); setShowSearch(false); setGlobalMode(false);
    if (isMobile) setActivePanel(null);
    showHeading();
  };


  const handleSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    const q = searchQuery.trim();
    if (!q) return;
    const refMatch = q.match(/^([1-3]?\s*[a-zA-Z]+(?:\s+[a-zA-Z]+)?)\s+(\d+)(?::(\d+))?$/i);
    if (refMatch) {
      const bName = refMatch[1].trim().toLowerCase();
      const chNum = parseInt(refMatch[2]);
      const vNum  = refMatch[3] ?? "";
      const found = BIBLE_BOOKS.findIndex((b, i) =>
        b.name.toLowerCase().startsWith(bName) || MBB_BOOK_NAMES[i].toLowerCase().startsWith(bName)
      );
      if (found >= 0) {
        setBookIdx(found); setChapter(Math.min(chNum, BIBLE_BOOKS[found].chapters));
        setVerseNum(vNum); setSearchQuery(""); setGlobalMode(false); return;
      }
    }
    doGlobalSearch(q, 1);
  };

  const clearGlobalSearch = () => {
    setGlobalMode(false); setGlobalResults([]); setGlobalTotal(0);
    setSearchQuery(""); setLastGlobalQuery(""); setOpenAccordions(new Set());
  };

  const prevChapter = () => {
    if (chapter > 1) { setChapter(c => c - 1); return; }
    if (bookIdx > 0) { const p = bookIdx - 1; setBookIdx(p); setChapter(BIBLE_BOOKS[p].chapters); }
  };
  const nextChapter = () => {
    if (chapter < book.chapters) { setChapter(c => c + 1); return; }
    if (bookIdx < BIBLE_BOOKS.length - 1) { setBookIdx(b => b + 1); setChapter(1); }
  };

  const q   = searchQuery.toLowerCase().trim();
  const num = parseInt(verseNum);
  const part = planRead && planRead.reading.book === book.name && chapter >= planRead.reading.from && chapter <= planRead.reading.to ? planRead : null;
  const range = !verseNum ? part?.reading.verses : undefined; // some plan readings are only part of a chapter
  const allItems    = verses.filter(v => (!verseNum || v.verse === num) && (!range || (v.verse >= range[0] && v.verse <= range[1]))).map(v => ({ verse: v.verse, text: v.text, ref: `${book.name} ${chapter}:${v.verse}` }));
  const displayItems = q ? allItems.filter(item => item.text.toLowerCase().includes(q)) : allItems;


  // ── PANEL CONTENT ─────────────────────────────────────────────────────────
  const PanelContent = () => (
    <div className="flex flex-col h-full overflow-hidden" style={{ background: "var(--wf-reader-bg)" }}>

      {/* Desktop: the header buttons switch panels, so only a title here. Mobile covers the header, so it gets a dropdown */}
      {isMobile ? ((() => {
        const panels = [["plan", PLAN_NAME, 0], ["verses", "My Verses", myVerses.length], ["devotions", "Devotions", devotions.length]] as const;
        const name = ([, label, count]: typeof panels[number]) => `${label}${count > 0 ? ` (${count})` : ""}`;
        const current = panels.find(p => p[0] === activePanel) ?? panels[0];
        return (
          <div className="shrink-0 relative p-3">
            <button onClick={() => setPanelMenu(o => !o)} aria-haspopup="menu" aria-expanded={panelMenu}
              className="w-full flex items-center gap-2 px-4 min-h-[48px] rounded-xl text-sm font-bold text-left bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white">
              <span className="flex-1 min-w-0 truncate">{name(current)}</span>
              <ChevronDown size={18} className={`shrink-0 text-gray-400 transition-transform ${panelMenu ? "rotate-180" : ""}`} />
            </button>
            {panelMenu && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setPanelMenu(false)} />
                <div role="menu" className="absolute left-3 right-3 top-full -mt-1 z-20 p-1 rounded-xl shadow-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700">
                  {panels.map(p => (
                    <button key={p[0]} role="menuitemradio" aria-checked={p[0] === current[0]} onClick={() => { setActivePanel(p[0]); setPanelMenu(false); setShowNewForm(false); }}
                      className={`w-full flex items-center gap-2 px-3 min-h-[46px] rounded-lg text-sm font-semibold text-left ${p[0] === current[0] ? "bg-indigo-600 text-white" : "text-gray-700 dark:text-gray-200"}`}>
                      <span className="flex-1 min-w-0 truncate">{name(p)}</span>
                      {p[0] === current[0] && <Check size={16} className="shrink-0" />}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        );
      })()
      ) : (
        <div className="shrink-0 flex items-center gap-2 p-3">
          <p className="flex-1 min-w-0 truncate text-base font-bold text-gray-900 dark:text-white">
            {activePanel === "plan" ? PLAN_NAME : activePanel === "verses" ? "My Verses" : "Devotions"}
          </p>
          <button onClick={() => { setActivePanel(null); setShowNewForm(false); }} aria-label="Close panel" className={`${HEAD_BTN} ${HEAD_IDLE}`}>
            <X size={18} />
          </button>
        </div>
      )}

      {/* ── READING PLAN ── */}
      {activePanel === "plan" && (
        <div className="flex-1 overflow-y-auto no-scrollbar px-3 pb-4">
          <PlanCalendar picked={planPick} onPick={setPlanPick} done={plan.done} setRead={plan.setRead} onOpen={openReading}
            reminder={plan.signedIn && <ReminderSwitch userId={userId} onEnableNotifications={onEnableNotifications} className={`${RESULT_GROUP} p-3.5`} />} />
        </div>
      )}

      {/* ── MY VERSES ── */}
      {activePanel === "verses" && (() => {
        // Grouped by book; books are ordered by the most recently saved verse
        const byBook = new Map<string, CollectedVerse[]>();
        myVerses.forEach(v => {
          const name = v.ref.replace(/\s+\d+:\d+$/, "");
          byBook.set(name, [...(byBook.get(name) ?? []), v]);
        });
        const open = openSaved ?? new Set([...byBook.keys()].slice(0, 1));
        const toggle = (name: string) => {
          const n = new Set(open); n.has(name) ? n.delete(name) : n.add(name); setOpenSaved(n);
        };
        return (
          <>
            <div className="flex-1 overflow-y-auto px-3 pb-4 space-y-2"
              style={{ scrollbarWidth: "thin", scrollbarColor: "var(--wf-reader-border) transparent" }}>
              {versesLoading ? (
                <div className="flex flex-col items-center py-16">
                  <Loader2 size={20} className="animate-spin text-indigo-500" />
                  <p className="text-xs mt-3" style={{ color: "var(--wf-reader-text-3)" }}>Loading your verses…</p>
                </div>
              ) : myVerses.length === 0 ? (
                <div className="py-16 px-4 text-center">
                  <p className="text-sm font-bold" style={{ color: "var(--wf-reader-text-1)" }}>No saved verses yet</p>
                  <p className="text-sm mt-2" style={{ color: "var(--wf-reader-text-3)" }}>Tap a verse while reading, then Save.</p>
                </div>
              ) : [...byBook].map(([name, items]) => (
                <div key={name} className={`${RESULT_GROUP} overflow-hidden`}>
                  <button onClick={() => toggle(name)} aria-expanded={open.has(name)} className="w-full flex items-center gap-2.5 px-4 min-h-[52px] text-left">
                    <span className="flex-1 min-w-0 truncate text-sm font-bold text-gray-900 dark:text-white">{name}</span>
                    <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">{items.length} saved</span>
                    <ChevronDown size={16} className={`shrink-0 text-gray-400 transition-transform ${open.has(name) ? "rotate-180" : ""}`} />
                  </button>
                  {open.has(name) && items.map(v => (
                    <div key={`${v.ref}||${v.translation}`} data-saved className="p-4 border-t border-gray-200 dark:border-gray-700/60">
                      <p className="text-xs font-bold text-indigo-500 dark:text-indigo-300">{v.ref} · {v.translation}</p>
                      <p className="mt-1.5 text-lg leading-relaxed text-gray-900 dark:text-gray-100" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>{v.text}</p>
                      <div className="flex flex-wrap gap-2 mt-3">
                        <button onClick={() => handleCopy(v.ref, v.text, v.translation)}
                          className={`flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-sm font-semibold ${RESULT_BTN}`}>
                          {copiedRef === v.ref ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />} {copiedRef === v.ref ? "Copied" : "Copy"}
                        </button>
                        <button onClick={() => removeVerse(v.ref, v.translation)}
                          className="flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-sm font-semibold bg-gray-100 dark:bg-gray-700/60 text-red-500">
                          <X size={15} /> Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
            {myVerses.length > 0 && (
              <div className="shrink-0 px-3 py-2.5" style={{ borderTop: "1px solid var(--wf-reader-surface-hi)" }}>
                <button onClick={() => { setMyVerses([]); persistVerses([]); }}
                  className="w-full min-h-[44px] rounded-xl text-sm font-semibold text-red-500 bg-red-500/10 hover:bg-red-500/15">
                  Clear All Saved Verses
                </button>
              </div>
            )}
          </>
        );
      })()}

      {/* ── MY DEVOTIONS ── */}
      {activePanel === "devotions" && (
        <>
          {showNewForm ? (
            <SoapForm
              initialValues={soapInitial}
              editingId={editingId}
              saving={savingDevotion}
              onSave={saveDevotion}
              onCancel={() => { setShowNewForm(false); setEditingId(null); setSoapInitial(blankForm); }}
            />
          ) : (
            <>
              <div className="shrink-0 px-3 pb-2.5">
                <button
                  onClick={() => { setEditingId(null); setSoapInitial({ ...blankForm, scriptureRef: `${displayBookName} ${chapter}` }); setShowNewForm(true); }}
                  className="w-full flex items-center justify-center gap-2 min-h-[44px] rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white">
                  <Plus size={16} /> New SOAP Devotion
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-3 pb-4 space-y-2"
                style={{ scrollbarWidth: "thin", scrollbarColor: "var(--wf-reader-border) transparent" }}>
                {devotionsLoading ? (
                  <div className="flex flex-col items-center py-16">
                    <Loader2 size={20} className="animate-spin text-indigo-500" />
                    <p className="text-xs mt-3" style={{ color: "var(--wf-reader-text-3)" }}>Loading devotions…</p>
                  </div>
                ) : devotions.length === 0 ? (
                  <div className="py-16 px-4 text-center">
                    <p className="text-sm font-bold" style={{ color: "var(--wf-reader-text-1)" }}>No devotions yet</p>
                    <p className="text-sm mt-2" style={{ color: "var(--wf-reader-text-3)" }}>Tap New SOAP Devotion to write your first one.</p>
                  </div>
                ) : devotions.map(note => {
                  const open = openNotes ?? new Set(devotions.slice(0, 1).map(d => d.id));
                  const isOpen = open.has(note.id);
                  const toggle = () => {
                    const n = new Set(open); isOpen ? n.delete(note.id) : n.add(note.id); setOpenNotes(n);
                  };
                  const parts = ([
                    ["S", "Scripture", note.scripture || note.body, "bg-indigo-500/20 text-indigo-500"],
                    ["O", "Observation", note.observation, "bg-orange-500/20 text-orange-500"],
                    ["A", "Application", note.application, "bg-emerald-500/20 text-emerald-500"],
                    ["P", "Prayer", note.prayer, "bg-pink-500/20 text-pink-500"],
                  ] as const).filter(part => !!part[2]);
                  return (
                    <div key={note.id} data-note className={`${RESULT_GROUP} overflow-hidden`}>
                      <button onClick={toggle} aria-expanded={isOpen} className="w-full flex items-center gap-2.5 px-4 py-3 text-left">
                        <span className="flex-1 min-w-0">
                          <span className="block truncate text-base font-bold text-gray-900 dark:text-white">{note.title || note.scriptureRef || "Devotion"}</span>
                          <span className="flex flex-wrap gap-x-2 text-xs">
                            {note.scriptureRef && <span className="font-bold text-indigo-500 dark:text-indigo-300">{note.scriptureRef}</span>}
                            <span className="text-gray-500 dark:text-gray-400">
                              {new Date(note.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                            </span>
                          </span>
                        </span>
                        <ChevronDown size={16} className={`shrink-0 text-gray-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-4 pt-3 space-y-3 border-t border-gray-200 dark:border-gray-700/60">
                          {parts.map(([letter, label, text, color]) => (
                            <div key={letter} className="flex gap-2.5">
                              <span title={label} aria-label={label} className={`shrink-0 w-5 h-5 mt-0.5 rounded-md flex items-center justify-center text-[11px] font-black ${color}`}>{letter}</span>
                              <p className="min-w-0 text-sm leading-relaxed whitespace-pre-wrap break-words text-gray-800 dark:text-gray-200">{text}</p>
                            </div>
                          ))}
                          <div className="flex flex-wrap gap-2 pt-1">
                            <button onClick={() => startEdit(note)}
                              className={`flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-sm font-semibold ${RESULT_BTN}`}>
                              <Edit3 size={15} /> Edit
                            </button>
                            <button onClick={() => deleteDevotion(note.id)}
                              className="flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-sm font-semibold bg-gray-100 dark:bg-gray-700/60 text-red-500">
                              <Trash2 size={15} /> Delete
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );

  // ── MAIN RENDER ───────────────────────────────────────────────────────────
  // On mobile: show EITHER reader OR panel (never both — no blur, no overlay)
  // On desktop: show reader + side panel together
  const showReader = !isMobile || activePanel === null;
  const showPanel  = activePanel !== null;

  return (
    <div className="flex h-full" style={{ background: "var(--wf-reader-bg)", fontFamily: "Inter, sans-serif" }}>

      {/* ── INFO NOTE: bottom sheet on phones, centred on larger screens ── */}
      {showInfo && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/70" onClick={() => setShowInfo(false)}>
          <div role="dialog" aria-modal="true" aria-label="A Quick Note" onClick={e => e.stopPropagation()}
            className="relative w-full sm:max-w-xl max-h-[85dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl p-6 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700">
            <button onClick={() => setShowInfo(false)} aria-label="Close"
              className="absolute top-3 right-3 w-10 h-10 flex items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-300">
              <X size={18} />
            </button>
            <h2 className="pr-12 text-xl font-bold text-gray-900 dark:text-white">A Quick Note</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">From the WorshipFlow team</p>
            <div className="mt-4 space-y-3.5 text-[15px] leading-relaxed text-gray-800 dark:text-gray-200">
              <p>
                Hello! I hope this helps with your spiritual growth. This module isn't intended to make you lazy or stop you from journaling and carrying your Bible. At the end of the day, <strong className="text-indigo-600 dark:text-indigo-300">these are just tools</strong> — we shouldn't become too dependent on them.
              </p>
              <p>
                It's for a case-to-case basis — so you can read anywhere, with different translations and devotionals for those times you've forgotten your notebook.
              </p>
              <p className="p-3.5 rounded-xl font-bold bg-emerald-500/15">
                The most important thing is that we remain <span className="text-indigo-600 dark:text-indigo-300">attentive to the Holy Spirit's leading</span> in our lives.
              </p>
              <p>That's all, thanks! 🙏</p>
            </div>
            <button onClick={() => setShowInfo(false)}
              className="w-full mt-5 min-h-[46px] rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white">
              Got it — keep it real 🙏
            </button>
          </div>
        </div>
      )}

      {/* ── READER ── */}
      {showReader && (
        <div className="flex flex-col flex-1 min-w-0 h-full overflow-hidden">

          {/* Header */}
          <div className="shrink-0 flex items-center gap-2 px-4 sm:px-6 py-2.5" style={{ borderBottom: "1px solid var(--wf-reader-surface-hi)" }}>
            <div className="flex-1 min-w-0">
              <p className="text-lg font-bold leading-tight" style={{ color: "var(--wf-reader-text-1)" }}>Bible</p>
              <p className="text-xs font-semibold truncate" style={{ color: "var(--wf-reader-text-3)" }}>
                {started ? `${displayBookName} ${chapter} · ${translation.label}` : " "}
              </p>
            </div>
            <button onClick={openInfo} title="About this module" aria-label="About this module" className={`relative ${HEAD_BTN} ${HEAD_IDLE}`}>
              <Info size={18} />
              {!infoSeen && <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-indigo-500 animate-ping" />}
            </button>
            {([...(plan.signedIn ? [["plan", PLAN_NAME, CalendarDays, 0] as const] : []), ["verses", "My Verses", Bookmark, myVerses.length] as const, ["devotions", "Devotions", ScrollText, devotions.length] as const]).map(([key, label, Icon, count]) => (
              <button key={key} onClick={() => setActivePanel(p => p === key ? null : key)} aria-label={label} aria-pressed={activePanel === key}
                className={`relative ${HEAD_BTN} ${activePanel === key ? "bg-indigo-600 text-white" : HEAD_IDLE}`}>
                <Icon size={18} />
                <span className="hidden lg:inline">{label}</span>
                {count > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center text-[10px] font-bold bg-indigo-600 text-white">{count}</span>
                )}
              </button>
            ))}
          </div>

          {/* Search: opened from the bar below */}
          {(showSearch || searchQuery || globalMode) && (
            <div className="shrink-0 px-4 sm:px-6 pt-3 w-full max-w-2xl mx-auto">
              <div className="relative flex items-center">
                <Search size={16} className="absolute left-3.5 pointer-events-none text-gray-400" />
                <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)} onKeyDown={handleSearchKey} autoFocus
                  placeholder="Search this chapter, Enter for all books" aria-label="Search"
                  className="w-full min-h-[44px] pl-10 pr-10 text-base sm:text-sm rounded-xl outline-none border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:border-indigo-500" />
                {searchQuery && <button onClick={() => setSearchQuery("")} aria-label="Clear text" className="absolute right-1 w-9 h-9 flex items-center justify-center text-gray-400"><X size={16} /></button>}
              </div>
              {searchQuery && !globalMode && (
                <p className="mt-1.5 text-xs text-center text-gray-500 dark:text-gray-400">Press Enter to search all 66 books</p>
              )}
              {globalMode && (
                <div className="flex items-center gap-2 mt-2">
                  <p className="flex-1 min-w-0 text-sm" style={{ color: "var(--wf-reader-text-2)" }}>
                    <span className="font-bold">{globalLoading ? "Searching" : globalError ? "Search" : `${globalTotal.toLocaleString()} ${globalTotal === 1 ? "match" : "matches"}`}</span> for "{lastGlobalQuery}" in {translation.label}
                  </p>
                  <button onClick={clearGlobalSearch} className="flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl text-sm font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200"><X size={14} /> Clear</button>
                </div>
              )}
            </div>
          )}

          {/* Verse list */}
          <div className="flex-1 overflow-y-auto pb-20" style={{ scrollbarWidth: "thin", scrollbarColor: "var(--wf-reader-border) transparent" }}>
            {globalMode ? (
              <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-2">
                {globalLoading && (
                  <div className="py-2 space-y-2">
                    {[1,2,3,4].map(i => (
                      <div key={i} className={`${RESULT_GROUP} p-4 space-y-2 animate-pulse`}>
                        <div className="h-3 w-1/3 rounded bg-gray-200 dark:bg-gray-700" />
                        <div className="h-3 w-4/5 rounded bg-gray-200 dark:bg-gray-700" />
                      </div>
                    ))}
                  </div>
                )}
                {globalError && !globalLoading && (
                  <div className="flex flex-col items-center py-10">
                    <p className="text-sm font-semibold mb-3 text-red-500">Search failed</p>
                    <button onClick={() => doGlobalSearch(lastGlobalQuery, globalPage)}
                      className="flex items-center gap-1.5 px-4 min-h-[40px] rounded-xl text-sm font-semibold bg-indigo-600 text-white">
                      <RefreshCw size={14} /> Try again
                    </button>
                  </div>
                )}
                {!globalLoading && !globalError && globalResults.length === 0 && (
                  <p className="py-12 text-center text-sm font-semibold" style={{ color: "var(--wf-reader-text-3)" }}>No results found</p>
                )}
                {!globalLoading && (() => {
                  const byBook: Record<string, { reference: string; text: string }[]> = {};
                  globalResults.forEach(r => {
                    const m = r.reference.match(/^(.+?)\s+\d+:\d+$/);
                    const bk = m ? m[1].trim() : r.reference;
                    if (!byBook[bk]) byBook[bk] = [];
                    byBook[bk].push(r);
                  });
                  const hlReg = lastGlobalQuery.trim().length > 1
                    ? new RegExp(`(${lastGlobalQuery.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi') : null;
                  return Object.entries(byBook).map(([bookName, results]) => {
                    const isOpen = openAccordions.has(bookName);
                    const toggle = () => setOpenAccordions(prev => {
                      const n = new Set(prev); isOpen ? n.delete(bookName) : n.add(bookName); return n;
                    });
                    return (
                      <div key={bookName} className={`${RESULT_GROUP} mb-2 overflow-hidden`}>
                        <button onClick={toggle} aria-expanded={isOpen} className="w-full flex items-center gap-2.5 px-4 min-h-[52px] text-left">
                          <span className="flex-1 min-w-0 truncate text-sm font-bold text-gray-900 dark:text-white">{bookName}</span>
                          <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">{results.length} {results.length === 1 ? "match" : "matches"}</span>
                          <ChevronDown size={16} className={`shrink-0 text-gray-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                        </button>
                        {isOpen && results.map((result, idx) => {
                          const ref = result.reference || "";
                          const isAdded = addedSet.has(`${ref}||${translation.slug}`) || myVerses.some(c => c.ref === ref && c.translation === translation.label);
                          const hlText = hlReg
                            ? result.text.replace(hlReg, '<mark style="background:rgba(var(--wf-c1),0.3);color:inherit;border-radius:3px;padding:0 2px">$1</mark>')
                            : result.text;
                          return (
                            <div key={`${ref}-${idx}`} className={`p-4 border-t border-gray-200 dark:border-gray-700/60 ${isAdded ? "bg-emerald-500/10" : ""}`}>
                              <p className="text-lg sm:text-[19px] leading-relaxed text-gray-900 dark:text-gray-100" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
                                dangerouslySetInnerHTML={{ __html: hlText }} />
                              <div className="flex items-center flex-wrap gap-2 mt-3">
                                <span className="flex-1 min-w-0 text-xs font-bold text-indigo-500 dark:text-indigo-300">{ref}</span>
                                <button onClick={() => handleCollect(ref, result.text)}
                                  className={`flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-sm font-semibold ${isAdded ? "bg-emerald-600 text-white" : RESULT_BTN}`}>
                                  {isAdded ? <Check size={15} /> : <PlusCircle size={15} />} {isAdded ? "Saved" : "Save"}
                                </button>
                                <button onClick={() => handleCopy(ref, result.text, translation.label)}
                                  className={`flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-sm font-semibold ${RESULT_BTN}`}>
                                  {copiedRef === ref ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />} {copiedRef === ref ? "Copied" : "Copy"}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  });
                })()}
                {!globalLoading && globalResults.length > 0 && (
                  <div className="flex items-center justify-between gap-2 py-4">
                    <button disabled={globalPage <= 1} onClick={() => doGlobalSearch(lastGlobalQuery, globalPage - 1)}
                      className={`flex items-center gap-1 px-3.5 min-h-[40px] rounded-xl text-sm font-semibold disabled:opacity-30 ${RESULT_BTN}`}>
                      <ChevronLeft size={16} /> Prev
                    </button>
                    <span className="text-xs text-center" style={{ color: "var(--wf-reader-text-3)" }}>Page {globalPage}, 25 per page</span>
                    <button disabled={globalPage * 25 >= globalTotal} onClick={() => doGlobalSearch(lastGlobalQuery, globalPage + 1)}
                      className={`flex items-center gap-1 px-3.5 min-h-[40px] rounded-xl text-sm font-semibold disabled:opacity-30 ${RESULT_BTN}`}>
                      Next <ChevronRight size={16} />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="max-w-[660px] mx-auto px-5 sm:px-6 pt-5">
                <div ref={headingRef} className={`scroll-mt-3 ${started ? "" : "invisible"}`}>
                  {part && (
                    <p className="mb-1 text-sm font-semibold text-indigo-600 dark:text-indigo-300">
                      {PARTS[part.part]} reading, {dayName(part)}: {part.reading.label}
                    </p>
                  )}
                  <h2 className="text-3xl font-bold" style={{ color: "var(--wf-reader-text-1)" }}>{displayBookName} {chapter}{range ? `:${range[0]}–${range[1]}` : ""}</h2>
                </div>
                {!loading && verses.length > 0 && (
                  <p className="mt-1 mb-4 text-xs font-medium" style={{ color: "var(--wf-reader-text-3)" }}>
                    {q ? `${displayItems.length} of ` : ""}{allItems.length} verses · tap a verse to save or copy
                  </p>
                )}
                {loading && (
                  <div className="py-4 space-y-4">
                    {[1,2,3,4,5].map(i => (
                      <div key={i} className="space-y-2 animate-pulse">
                        <div className="rounded h-3.5 w-full" style={{ background: "var(--wf-reader-surface-hi)" }} />
                        <div className="rounded h-3.5 w-4/5" style={{ background: "var(--wf-reader-surface-hi)" }} />
                      </div>
                    ))}
                  </div>
                )}
                {error && !loading && (
                  <div className="flex flex-col items-center py-10">
                    <p className="text-sm font-semibold mb-1 text-red-500">Failed to load</p>
                    <p className="text-xs mb-3 text-center" style={{ color: "var(--wf-reader-text-3)" }}>{error}</p>
                    <button onClick={fetchChapter} className="flex items-center gap-1.5 px-4 min-h-[40px] rounded-xl text-sm font-semibold bg-indigo-600 text-white">
                      <RefreshCw size={14} /> Try again
                    </button>
                  </div>
                )}
                {!loading && !error && q && displayItems.length === 0 && verses.length > 0 && (
                  <p className="py-10 text-center text-sm font-semibold" style={{ color: "var(--wf-reader-text-3)" }}>No verses match</p>
                )}
                {displayItems.map(item => {
                  const verseKey = `${item.ref}||${translation.slug}`;
                  const isAdded = addedSet.has(verseKey) || myVerses.some(c => c.ref === item.ref && c.translation === translation.label);
                  const isSel = selVerse === item.verse;
                  const highlighted = q
                    ? item.text.replace(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'),
                        '<mark style="background:rgba(var(--wf-c1),0.3);color:inherit;border-radius:3px;padding:0 2px">$1</mark>')
                    : null;
                  return (
                    <div key={item.ref} data-verse
                      className={`-mx-2 px-2 rounded-xl ${isSel ? "bg-indigo-500/15" : isAdded ? "bg-emerald-500/10" : "hover:bg-gray-500/10"}`}>
                      <div role="button" tabIndex={0} aria-expanded={isSel}
                        onClick={() => setSelVerse(isSel ? null : item.verse)}
                        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelVerse(isSel ? null : item.verse); } }}
                        className="py-2 cursor-pointer text-[19px] sm:text-[21px] leading-[1.8]"
                        style={{ fontFamily: "Georgia, 'Times New Roman', serif", color: "var(--wf-reader-text-1)" }}>
                        <sup className="mr-1.5 text-xs font-bold text-indigo-500" style={{ fontFamily: "Inter, sans-serif" }}>{item.verse}</sup>
                        {isAdded && <Check size={14} className="inline mr-1.5 text-emerald-500" aria-label="Saved" />}
                        {highlighted ? <span dangerouslySetInnerHTML={{ __html: highlighted }} /> : item.text}
                      </div>
                      {isSel && (
                        <div className="flex items-center flex-wrap gap-2 pb-3">
                          <span className="flex-1 min-w-0 text-xs font-semibold text-gray-500 dark:text-gray-400">{item.ref} · {translation.label}</span>
                          <button onClick={() => handleCollect(item.ref, item.text)}
                            className={`flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-sm font-semibold ${isAdded ? "bg-emerald-600 text-white" : "bg-indigo-600 text-white"}`}>
                            {isAdded ? <Check size={15} /> : <PlusCircle size={15} />} {isAdded ? "Saved" : "Save"}
                          </button>
                          <button onClick={() => handleCopy(item.ref, item.text, translation.label)}
                            className="flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl text-sm font-semibold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200">
                            {copiedRef === item.ref ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />} {copiedRef === item.ref ? "Copied" : "Copy"}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
                {range && !loading && !error && verses.length > 0 && (
                  <button onClick={() => setPlanRead(null)} className="mt-4 text-sm font-semibold text-indigo-500">Show the whole chapter</button>
                )}
                {part && !loading && !error && verses.length > 0 && (chapter < part.reading.to ? (
                  <button onClick={() => { setChapter(chapter + 1); showHeading(); }}
                    className="mt-5 w-full min-h-[48px] rounded-xl flex items-center justify-center gap-2 text-sm font-bold bg-indigo-600 text-white">
                    Next: {displayBookName} {chapter + 1} <ChevronRight size={16} />
                  </button>
                ) : (
                  <button onClick={() => plan.setRead(doneKey(part), !plan.done[doneKey(part)])} aria-pressed={!!plan.done[doneKey(part)]}
                    className={`mt-5 w-full min-h-[48px] rounded-xl flex items-center justify-center gap-2 text-sm font-bold text-white ${plan.done[doneKey(part)] ? "bg-emerald-600" : "bg-indigo-600"}`}>
                    <Check size={16} /> {plan.done[doneKey(part)] ? `${PARTS[part.part]} reading done` : `Mark ${PARTS[part.part].toLowerCase()} reading done`}
                  </button>
                ))}
                {!loading && !error && verseNum && verses.length > 0 && (
                  <button onClick={() => setVerseNum("")} className="mt-4 text-sm font-semibold text-indigo-500">Show the whole chapter</button>
                )}
              </div>
            )}
          </div>

          {/* Bottom bar: previous, where to read, search, next */}
          <div className="shrink-0 flex items-center gap-2 px-3 sm:px-6 py-2.5" style={{ borderTop: "1px solid var(--wf-reader-surface-hi)", background: "var(--wf-reader-surface-f)" }}>
            <button onClick={prevChapter} disabled={globalMode || (bookIdx === 0 && chapter === 1)} aria-label="Previous chapter" className={`${HEAD_BTN} ${HEAD_IDLE} disabled:opacity-30`}>
              <ChevronLeft size={20} />
            </button>
            <div className="flex-1 min-w-0 flex justify-center">
              <button onClick={() => setShowPicker(true)} aria-haspopup="dialog"
                className="max-w-full flex items-center gap-2 px-4 min-h-[44px] rounded-full text-sm font-bold bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white">
                <span className="truncate">{displayBookName} {chapter}{verseNum ? `:${verseNum}` : ""} · {translation.label}</span>
                <ChevronDown size={16} className="shrink-0" />
              </button>
            </div>
            <button onClick={() => { if (showSearch || searchQuery || globalMode) { setShowSearch(false); clearGlobalSearch(); } else setShowSearch(true); }}
              aria-label="Search" aria-pressed={showSearch || !!searchQuery || globalMode}
              className={`${HEAD_BTN} ${showSearch || searchQuery || globalMode ? "bg-indigo-600 text-white" : HEAD_IDLE}`}>
              <Search size={18} />
            </button>
            <button onClick={nextChapter} disabled={globalMode || (bookIdx === BIBLE_BOOKS.length - 1 && chapter === book.chapters)} aria-label="Next chapter" className={`${HEAD_BTN} ${HEAD_IDLE} disabled:opacity-30`}>
              <ChevronRight size={20} />
            </button>
          </div>
        </div>
      )}

      {/* ── BOOK / CHAPTER PICKER ── */}
      {showPicker && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60" onClick={() => setShowPicker(false)}>
          <div role="dialog" aria-modal="true" aria-label="Go to" onClick={e => e.stopPropagation()}
            className="w-full sm:max-w-xl max-h-[85dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700">
            <div className="shrink-0 flex items-center justify-between pl-4 pr-2 py-2 border-b border-gray-200 dark:border-gray-700">
              <p className="text-base font-bold text-gray-900 dark:text-white">Go to</p>
              <button onClick={() => setShowPicker(false)} aria-label="Close" className="w-11 h-11 flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"><X size={18} /></button>
            </div>
            <div className="min-h-0 overflow-y-auto p-4 space-y-4">
              <div>
                <p className={PICK_LABEL}>Translation</p>
                <div className="flex gap-1 p-1 rounded-xl bg-gray-100 dark:bg-gray-900">
                  {TRANSLATIONS.map(t => (
                    <button key={t.slug} onClick={() => setTranslation(t)} title={t.full} aria-pressed={translation.slug === t.slug}
                      className={`flex-1 min-h-[40px] rounded-lg text-xs font-bold ${translation.slug === t.slug ? "bg-indigo-600 text-white" : "text-gray-500 dark:text-gray-400"}`}>{t.label}</button>
                  ))}
                </div>
              </div>
              <div>
                <p className={PICK_LABEL}>Book</p>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-[216px] overflow-y-auto">
                  {BIBLE_BOOKS.map((b, i) => (
                    <button key={b.name} aria-pressed={bookIdx === i}
                      ref={bookIdx === i ? el => { const box = el?.parentElement; if (el && box) box.scrollTop = el.offsetTop - box.offsetTop - 44; } : undefined}
                      onClick={() => { setBookIdx(i); setChapter(1); setVerseNum(""); setSearchQuery(""); }}
                      className={`${PICK_BTN} px-1 text-xs leading-tight ${bookIdx === i ? PICK_ON : PICK_OFF}`}>
                      {translation.slug === "MBBTAG" ? MBB_BOOK_NAMES[i] : b.name}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className={PICK_LABEL}>Chapter</p>
                <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5">
                  {chapterCount.map(c => (
                    <button key={c} onClick={() => { setChapter(c); setVerseNum(""); setSearchQuery(""); }} aria-pressed={chapter === c}
                      className={`${PICK_BTN} ${chapter === c ? PICK_ON : PICK_OFF}`}>{c}</button>
                  ))}
                </div>
              </div>
              <div>
                <p className={PICK_LABEL}>Verse</p>
                {loading ? <Loader2 size={18} className="animate-spin text-indigo-500" /> : (
                  <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5">
                    <button onClick={() => { setVerseNum(""); setShowPicker(false); }} aria-pressed={!verseNum} className={`${PICK_BTN} ${!verseNum ? PICK_ON : PICK_OFF}`}>All</button>
                    {verses.map(v => (
                      <button key={v.verse} onClick={() => { setVerseNum(String(v.verse)); setSearchQuery(""); setShowPicker(false); }} aria-pressed={verseNum === String(v.verse)}
                        className={`${PICK_BTN} ${verseNum === String(v.verse) ? PICK_ON : PICK_OFF}`}>{v.verse}</button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── PANEL ── */}
      {showPanel && (
        <div className="flex flex-col overflow-hidden"
          style={isMobile ? {
            // Mobile: full screen — completely replaces the reader, no blur, no overlay
            position: "fixed", inset: 0, zIndex: 50,
            background: "var(--wf-reader-bg)",
          } : {
            // Desktop: side panel
            width: "clamp(280px,34%,380px)",
            flexShrink: 0,
            borderLeft: "1px solid var(--wf-reader-border)",
            background: "var(--wf-reader-surface-f)",
          }}>
          {/* Mobile: Clean header with back button */}
          {isMobile && (
            <div className="shrink-0 flex items-center justify-between px-4 py-4"
              style={{ borderBottom: "1px solid var(--wf-reader-border-s)" }}>
              <button
                onClick={() => { setActivePanel(null); setShowNewForm(false); setPanelMenu(false); }}
                className="flex items-center gap-2 font-semibold transition-all active:scale-95"
                style={{ fontSize: 16, color: "var(--wf-reader-text-2)" }}>
                <ChevronLeft size={20} />
                Back to Reader
              </button>
            </div>
          )}
          {PanelContent()}
        </div>
      )}
    </div>
  );
}
