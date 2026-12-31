import React, { useState, useEffect, useRef, useCallback } from "react";
import { ref as storageRef, uploadBytesResumable, getDownloadURL } from "firebase/storage";
import { storage } from "./firebase";
import DatePicker from "./DatePicker";
import {
  X, Check, Loader2, AlertTriangle, ChevronDown, Plus, CalendarDays,
} from "lucide-react";

interface ShareInfo {
  id: string;
  createdByName: string;
  serviceType: string;
  scheduledDate: string;
  instructions: string;
}

const SERVICE_TYPES = ["Sunday Service", "Midweek Service", "Prayer Meeting", "Special Service", "Camp / Retreat", "Other"];

const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MB

interface UploadedFile {
  id: string;
  file: File;
  progress: number;   // 0-100
  status: "uploading" | "done" | "error";
  url: string;
  errorMsg?: string;
}

export default function PreachingRequestPage({ shareId }: { shareId: string }) {
  const [shareInfo, setShareInfo] = useState<ShareInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(true);

  // Form fields
  const [preacherName, setPreacherName] = useState("");
  const [title, setTitle] = useState("");
  const [scheduledDate, setScheduledDate] = useState("");
  const [serviceType, setServiceType] = useState("");
  const [notes, setNotes] = useState("");
  const [link, setLink] = useState("");

  // Multi-file upload
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Submission
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [step, setStep] = useState(1);
  // Follow the phone's own light / dark setting
  const [dark, setDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setDark(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Load share info
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/preaching-shares/public/${shareId}`);
        if (res.status === 404) { setLoadError("This link doesn't exist."); return; }
        if (res.status === 410) { setLoadError("This link has been deactivated."); return; }
        if (!res.ok) throw new Error("Failed to load");
        const data: ShareInfo = await res.json();
        setShareInfo(data);
        if (data.scheduledDate) setScheduledDate(data.scheduledDate);
        if (data.serviceType) setServiceType(data.serviceType);
      } catch {
        setLoadError("Unable to load this link. Please try again.");
      } finally {
        setLoadingInfo(false);
      }
    })();
  }, [shareId]);

  // Auto-upload a single File object and track it
  const uploadOneFile = useCallback((f: File): string => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const entry: UploadedFile = { id, file: f, progress: 0, status: "uploading", url: "" };
    setUploadedFiles(prev => [...prev, entry]);

    const path = `preaching_shares/${shareId}/${id}_${f.name}`;
    const sRef = storageRef(storage, path);
    const task = uploadBytesResumable(sRef, f);

    task.on(
      "state_changed",
      snap => {
        const pct = Math.round(snap.bytesTransferred / snap.totalBytes * 100);
        setUploadedFiles(prev => prev.map(u => u.id === id ? { ...u, progress: pct } : u));
      },
      _err => {
        const msg = (_err as any)?.code === "storage/unauthorized"
          ? "Permission denied. Contact the team."
          : (_err as any)?.message ?? "Upload failed";
        setUploadedFiles(prev => prev.map(u => u.id === id ? { ...u, status: "error", errorMsg: msg } : u));
      },
      async () => {
        const url = await getDownloadURL(sRef);
        setUploadedFiles(prev => prev.map(u => u.id === id ? { ...u, status: "done", url, progress: 100 } : u));
      }
    );
    return id;
  }, [shareId]);

  // Handle file picker change — validate size then auto-upload each
  const handleFilesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(e.target.files ?? []) as File[];
    e.target.value = ""; // allow re-picking same file
    for (const f of chosen) {
      if (f.size > MAX_FILE_SIZE) {
        setSubmitError(`"${f.name}" exceeds the 100 MB limit and was skipped.`);
        continue;
      }
      uploadOneFile(f);
    }
  };

  const removeUploadedFile = (id: string) => {
    setUploadedFiles(prev => prev.filter(u => u.id !== id));
  };


  // What is still missing on a step, or null when it is complete
  const missing = (n: number): string | null => {
    if (n === 1) {
      if (!preacherName.trim()) return "Please enter your name.";
      if (!title.trim()) return "Please enter a sermon title.";
    }
    if (n === 2 && !notes.trim() && !link.trim() && !uploadedFiles.some(u => u.status !== "error")) {
      return "Please add notes, a reference link, or upload at least one file.";
    }
    return null;
  };

  const goTo = (n: number) => { setSubmitError(null); setStep(n); window.scrollTo(0, 0); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step < 3) {
      const problem = missing(step);
      if (problem) setSubmitError(problem); else goTo(step + 1);
      return;
    }
    const problem = missing(1) || missing(2);
    if (problem) { setSubmitError(problem); return; }
    const stillUploading = uploadedFiles.some(u => u.status === "uploading");
    if (stillUploading) { setSubmitError("Please wait for all files to finish uploading."); return; }
    const doneFiles = uploadedFiles.filter(u => u.status === "done");
    if (!notes.trim() && !link.trim() && doneFiles.length === 0) {
      setSubmitError("Please add notes, a reference link, or upload at least one file."); return;
    }
    setSubmitError(null);
    setSubmitting(true);
    // Send first file in legacy fields + all files as array
    const firstFile = doneFiles[0];
    try {
      const res = await fetch(`/api/preaching-shares/public/${shareId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preacherName: preacherName.trim(),
          title: title.trim(),
          scheduledDate,
          serviceType,
          notes: notes.trim(),
          link: link.trim(),
          fileUrl: firstFile?.url ?? "",
          fileName: firstFile?.file.name ?? "",
          fileType: firstFile?.file.type ?? "",
          files: doneFiles.map(u => ({ url: u.url, name: u.file.name, type: u.file.type })),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Submission failed");
      }
      setSubmitted(true);
    } catch (err: any) {
      setSubmitError(err.message || "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const page = (children: React.ReactNode) => (
    <div className={dark ? "dark" : ""} style={{ colorScheme: dark ? "dark" : "light" }}>
      <div className="min-h-screen flex justify-center px-4 py-6 bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-white">
        <div className="w-full max-w-lg">{children}</div>
      </div>
    </div>
  );

  if (loadingInfo) {
    return page(
      <div className="flex flex-col items-center gap-3 pt-32 text-sm text-gray-500 dark:text-gray-400">
        <Loader2 size={32} className="animate-spin text-indigo-500" /> Loading…
      </div>
    );
  }

  if (loadError) {
    return page(
      <div className="text-center pt-24">
        <AlertTriangle size={36} className="mx-auto mb-3 text-amber-500" />
        <h1 className="text-[22px] font-extrabold mb-2">Link unavailable</h1>
        <p className="text-sm text-gray-600 dark:text-gray-300">{loadError}</p>
        <p className="text-sm mt-1 text-gray-500 dark:text-gray-400">Ask the person who sent it for a new one.</p>
      </div>
    );
  }

  if (submitted) {
    return page(
      <div className="text-center pt-24">
        <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-emerald-600 text-white flex items-center justify-center"><Check size={30} /></div>
        <h1 className="text-[22px] font-extrabold mb-2">Sermon sent</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">The design team has it. You can close this page.</p>
      </div>
    );
  }

  const card = "rounded-2xl p-4 space-y-3.5 bg-white dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/60";
  const label = "block text-[13px] font-bold";
  const input = "mt-1.5 block w-full min-w-0 min-h-[46px] rounded-xl px-3.5 text-base font-normal bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none focus:ring-2 focus:ring-indigo-500";
  const uploading = uploadedFiles.some(u => u.status === "uploading");
  const fileCount = uploadedFiles.filter(u => u.status === "done").length;
  const dateText = scheduledDate
    ? new Date(scheduledDate + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })
    : "";

  return page(
    <>
      <h1 className="text-[22px] font-extrabold">Send your sermon</h1>
      <p className="text-[13px] mb-3.5 text-gray-500 dark:text-gray-400">
        {shareInfo?.createdByName ? `Shared by ${shareInfo.createdByName} · ` : ""}WorshipFlow
      </p>
      {shareInfo?.instructions && (
        <p className="rounded-2xl px-3.5 py-2.5 mb-3.5 text-[13px] whitespace-pre-wrap break-words bg-amber-100 dark:bg-amber-900/30 text-amber-900 dark:text-amber-100">
          {shareInfo.instructions}
        </p>
      )}

      <ol className="grid grid-cols-3 gap-1.5 mb-3.5">
        {["About you", "Your sermon", "Check and send"].map((name, i) => (
          <li key={name} aria-current={step === i + 1 ? "step" : undefined}
            className={`border-t-4 pt-1.5 text-xs font-bold ${step > i ? "border-indigo-600" : "border-gray-200 dark:border-gray-700 text-gray-400 dark:text-gray-500"}`}>
            {name}
          </li>
        ))}
      </ol>

      <form onSubmit={handleSubmit} noValidate className="space-y-3">
        {step === 1 && (
          <div className={card}>
            <label className={label}>Your name
              <input className={input} placeholder="Enter your name" autoComplete="name" value={preacherName} onChange={e => setPreacherName(e.target.value)} />
            </label>
            <label className={label}>Sermon title or topic
              <input className={input} placeholder="e.g. Walking in Faith" value={title} onChange={e => setTitle(e.target.value)} />
            </label>
            <div className={label}>Service date
              <DatePicker value={scheduledDate} onChange={setScheduledDate} ariaLabel="Service date" icon={<CalendarDays size={16} />} className="mt-1.5 font-normal" />
            </div>
            <label className={label}>Service type
              <span className="relative block">
                <select className={`${input} appearance-none pr-11`} value={serviceType} onChange={e => setServiceType(e.target.value)}>
                  <option value="">Select…</option>
                  {SERVICE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
                <ChevronDown size={18} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-gray-400" />
              </span>
            </label>
          </div>
        )}

        {step === 2 && (
          <div className={card}>
            <p className="text-[13px] text-gray-500 dark:text-gray-400">Add at least one: a file, notes or a link.</p>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.doc,.docx,.zip,.jpg,.jpeg,.png,.gif,.webp,image/*,application/zip,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
              onChange={handleFilesChange}
            />
            <div className="space-y-2">
              {uploadedFiles.map(u => (
                <div key={u.id} className="rounded-xl px-3 py-2 bg-gray-100 dark:bg-gray-700/60">
                  <div className="flex items-center gap-2">
                    {u.status === "uploading" && <Loader2 size={14} className="shrink-0 animate-spin text-indigo-500" />}
                    {u.status === "done" && <Check size={14} className="shrink-0 text-emerald-500" />}
                    {u.status === "error" && <AlertTriangle size={14} className="shrink-0 text-red-500" />}
                    <span className="flex-1 min-w-0 truncate text-[13px]">{u.file.name}</span>
                    <span className="shrink-0 text-[11px] text-gray-500 dark:text-gray-400">{(u.file.size / 1024 / 1024).toFixed(1)} MB</span>
                    {u.status !== "uploading" && (
                      <button type="button" onClick={() => removeUploadedFile(u.id)} aria-label={`Remove ${u.file.name}`} className="shrink-0 w-8 h-8 flex items-center justify-center text-gray-500 dark:text-gray-400">
                        <X size={16} />
                      </button>
                    )}
                  </div>
                  {u.status === "uploading" && (
                    <div className="mt-1.5">
                      <div className="h-1 rounded-full overflow-hidden bg-gray-200 dark:bg-gray-600">
                        <div className="h-full bg-indigo-600 transition-[width]" style={{ width: `${u.progress}%` }} />
                      </div>
                      <p className="text-[11px] mt-1 text-gray-500 dark:text-gray-400">Uploading… {u.progress}%</p>
                    </div>
                  )}
                  {u.status === "error" && <p className="text-xs mt-1 text-red-600 dark:text-red-400">{u.errorMsg}</p>}
                </div>
              ))}
              <button type="button" onClick={() => fileInputRef.current?.click()}
                className="w-full min-h-[64px] rounded-2xl border border-dashed border-gray-300 dark:border-gray-600 px-3 py-2 text-sm font-bold">
                <span className="flex items-center justify-center gap-1.5"><Plus size={15} /> {uploadedFiles.length > 0 ? "Add more files" : "Add a photo or file"}</span>
                <span className="block text-xs font-normal text-gray-500 dark:text-gray-400">PDF, Word, ZIP or image, up to 100 MB each</span>
              </button>
            </div>
            <label className={label}>Sermon notes or outline
              <textarea className={`${input} min-h-[130px] py-2.5 leading-relaxed resize-y`} placeholder="Paste your outline, key points or scriptures" value={notes} onChange={e => setNotes(e.target.value)} />
            </label>
            <label className={label}>Reference link <span className="font-normal text-gray-500 dark:text-gray-400">(optional)</span>
              <input type="url" className={input} placeholder="https://docs.google.com/…" value={link} onChange={e => setLink(e.target.value)} />
            </label>
          </div>
        )}

        {step === 3 && (
          <div className={`${card} !space-y-1.5 break-words`}>
            <h2 className="text-base font-bold">{title}</h2>
            <p className="text-[13px] text-gray-500 dark:text-gray-400">{[preacherName, serviceType, dateText].filter(Boolean).join(" · ")}</p>
            <p className="text-[13px]">
              {[fileCount > 0 && `${fileCount} file${fileCount !== 1 ? "s" : ""}`, notes.trim() && "notes", link.trim() && "a link"].filter(Boolean).join(", ") || "Nothing attached yet"}
            </p>
            {notes.trim() && <p className="text-[13px] line-clamp-4 whitespace-pre-wrap text-gray-600 dark:text-gray-300">{notes}</p>}
            {uploading && <p className="text-[13px] text-indigo-600 dark:text-indigo-300">Files are still uploading…</p>}
            {uploadedFiles.some(u => u.status === "error") && (
              <p className="text-[13px] text-red-600 dark:text-red-400">A file did not upload. Go back to check it.</p>
            )}
          </div>
        )}

        {submitError && (
          <p role="alert" className="flex items-start gap-2 text-[13px] font-bold text-red-600 dark:text-red-400">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" /> {submitError}
          </p>
        )}

        <div className="flex gap-2">
          {step > 1 && (
            <button type="button" onClick={() => goTo(step - 1)} disabled={submitting} className="min-h-[48px] rounded-2xl px-5 font-bold bg-gray-200 dark:bg-gray-700/60">Back</button>
          )}
          <button type="submit" disabled={submitting || (step === 3 && uploading)}
            className="flex-1 min-h-[48px] rounded-2xl font-bold text-white bg-indigo-600 hover:bg-indigo-700 flex items-center justify-center gap-2 disabled:opacity-60">
            {submitting && <Loader2 size={17} className="animate-spin" />}
            {step < 3 ? "Next" : submitting ? "Sending…" : "Send to design team"}
          </button>
        </div>
      </form>

      <p className="text-center text-xs mt-4 text-gray-500 dark:text-gray-400">Your sermon goes only to the design team.</p>
    </>
  );
}
