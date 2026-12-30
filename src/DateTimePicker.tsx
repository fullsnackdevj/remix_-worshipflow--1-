import React, { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, ChevronDown, X, CalendarDays } from "lucide-react";
import { nextSlot } from "./broadcastSchedule";

interface DateTimePickerProps {
  /** "YYYY-MM-DDTHH:mm" (datetime-local format) or "" */
  value: string;
  onChange: (val: string) => void;
  min?: string;   // "YYYY-MM-DDTHH:mm"
  placeholder?: string;
  label?: string;
  icon?: React.ReactNode;
}

const MONTHS = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];
const DAY_LABELS = ["S","M","T","W","T","F","S"];

function parseVal(s: string) {
  if (!s) return null;
  // Accept both "YYYY-MM-DDTHH:mm" and "YYYY-MM-DD HH:mm"
  const [datePart, timePart] = s.split(/[T ]/);
  if (!datePart || !timePart) return null;
  const [y, m, d] = datePart.split("-").map(Number);
  const [hh, mm]  = timePart.split(":").map(Number);
  if (isNaN(y) || isNaN(m) || isNaN(d) || isNaN(hh) || isNaN(mm)) return null;
  return { y, m, d, hh, mm };
}

function toYMD(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
}

function formatDisplay(s: string) {
  const p = parseVal(s);
  if (!p) return "";
  const h12  = p.hh % 12 || 12;
  const ampm = p.hh >= 12 ? "PM" : "AM";
  const mm   = String(p.mm).padStart(2, "0");
  return `${MONTHS[p.m - 1].slice(0, 3)} ${p.d}, ${p.y} at ${h12}:${mm} ${ampm}`;
}

export default function DateTimePicker({
  value, onChange, min,
  placeholder = "Select date & time",
  label,
  icon,
}: DateTimePickerProps) {
  const now    = new Date();
  const today  = toYMD(now.getFullYear(), now.getMonth() + 1, now.getDate());

  const [open, setOpen]         = useState(false);
  const [yearMode, setYearMode] = useState(false);
  const [tab, setTab]           = useState<"date" | "time">("date");

  const parsed = parseVal(value);
  const [viewYear,  setViewYear]  = useState(parsed?.y  ?? now.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed?.m  ?? now.getMonth() + 1);
  const [selDate,   setSelDate]   = useState(parsed ? toYMD(parsed.y, parsed.m, parsed.d) : "");
  // time state in 24h
  const [selHour,   setSelHour]   = useState(parsed?.hh ?? now.getHours());
  const [selMin,    setSelMin]    = useState(parsed?.mm ?? 0);

  const hourRef = useRef<HTMLDivElement>(null);
  const minRef  = useRef<HTMLDivElement>(null);

  // Sync inbound value → local state
  useEffect(() => {
    const p = parseVal(value);
    if (p) {
      setSelDate(toYMD(p.y, p.m, p.d));
      setSelHour(p.hh);
      setSelMin(p.mm);
      setViewYear(p.y);
      setViewMonth(p.m);
    } else {
      setSelDate("");
    }
  }, [value]);

  // Bring the chosen hour and minute into view when the Time tab opens
  useEffect(() => {
    if (!open || tab !== "time") return;
    [hourRef.current, minRef.current].forEach(list => {
      const chosen = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (list && chosen) list.scrollTop = chosen.offsetTop - list.clientHeight / 2 + chosen.clientHeight / 2;
    });
  }, [open, tab]);

  const emit = useCallback((date: string, hh: number, mm: number) => {
    if (!date) return;
    let next = `${date}T${String(hh).padStart(2,"0")}:${String(mm).padStart(2,"0")}`;
    // Never hand back a time before the earliest one allowed
    if (min && next < min) {
      next = min;
      const p = parseVal(min)!;
      setSelDate(toYMD(p.y, p.m, p.d)); setSelHour(p.hh); setSelMin(p.mm);
    }
    onChange(next);
  }, [onChange, min]);

  const handleOpen = () => {
    const p = parseVal(value);
    if (p) { setViewYear(p.y); setViewMonth(p.m); }
    else {
      setViewYear(now.getFullYear()); setViewMonth(now.getMonth() + 1);
      // Start from the next 5-minute mark, not the top of the hour that already passed
      const soon = parseVal(nextSlot(Date.now()))!;
      setSelHour(soon.hh); setSelMin(soon.mm);
    }
    setYearMode(false);
    setTab("date");
    setOpen(true);
  };

  const close = () => { setOpen(false); setYearMode(false); };

  const prevMonth = () => setViewMonth(m => { if (m === 1) { setViewYear(y => y - 1); return 12; } return m - 1; });
  const nextMonth = () => setViewMonth(m => { if (m === 12) { setViewYear(y => y + 1); return 1; } return m + 1; });

  const firstDow    = new Date(viewYear, viewMonth - 1, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();

  const selectDay = (day: number) => {
    const d = toYMD(viewYear, viewMonth, day);
    setSelDate(d);
    emit(d, selHour, selMin);
    // keep open so user can adjust time
  };

  // Detect date disabled by min
  const isDayDisabled = (day: number) => {
    if (!min) return false;
    const ymd = toYMD(viewYear, viewMonth, day);
    return ymd < min.slice(0, 10);
  };

  // hour picker (0–23), shown as 12h
  const HOURS_24 = Array.from({ length: 24 }, (_, i) => i);
  const MINS     = Array.from({ length: 12 }, (_, i) => i * 5); // 0,5,10,...55

  const setHour24 = (h: number) => { setSelHour(h); emit(selDate, h, selMin); };
  const setMin5   = (m: number) => { setSelMin(m);  emit(selDate, selHour, m); };

  const fmt12 = (h: number) => { const h12 = h % 12 || 12; return String(h12).padStart(2,"0"); };
  const picked = parseVal(value);
  const tooEarly = (h: number, m: number) => !!min && !!selDate
    && `${selDate}T${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}` < min;

  // Year range: current year ± 10
  const maxYear  = now.getFullYear() + 5;
  const minYear  = now.getFullYear() - 1;
  const yearRange: number[] = [];
  for (let y = maxYear; y >= minYear; y--) yearRange.push(y);

  const iconBtn = "w-10 h-10 shrink-0 flex items-center justify-center rounded-xl text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800";
  const tabCls = (on: boolean) => `flex-1 min-h-[46px] rounded-xl text-[11.5px] font-bold transition-colors ${on ? "bg-indigo-600 text-white" : "text-gray-500 dark:text-gray-400"}`;
  const timeList = "relative h-[258px] overflow-y-auto no-scrollbar rounded-2xl p-1 bg-gray-100 dark:bg-gray-800";
  const timeItem = (on: boolean) => `block w-full min-h-[36px] disabled:opacity-30 disabled:cursor-not-allowed rounded-[10px] text-[13px] font-extrabold ${on ? "bg-indigo-600 text-white" : "text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700"}`;

  return (
    <div>
      {label && (
        <label className="block mb-1.5 text-xs font-extrabold text-gray-500 dark:text-gray-400">{label}</label>
      )}

      {/* ── Trigger ── */}
      <div className={`flex items-center rounded-2xl border bg-white dark:bg-gray-900 transition-shadow ${open ? "border-indigo-500 ring-2 ring-indigo-500/20" : "border-gray-300 dark:border-gray-600"}`}>
        <button type="button" onClick={handleOpen} aria-haspopup="dialog" aria-expanded={open}
          className="flex-1 min-w-0 min-h-[48px] flex items-center gap-2.5 pl-3 text-left">
          <span className="shrink-0 text-gray-500 dark:text-gray-400">{icon ?? <CalendarDays size={17} />}</span>
          <span className={`flex-1 truncate text-[13.5px] ${value ? "font-extrabold text-gray-900 dark:text-white" : "font-bold text-gray-500 dark:text-gray-400"}`}>
            {formatDisplay(value) || placeholder}
          </span>
          {!value && <ChevronDown size={16} className="mr-3 shrink-0 text-gray-400" />}
        </button>
        {value && (
          <button type="button" aria-label={`Clear ${label ?? "date and time"}`}
            onClick={() => { onChange(""); setSelDate(""); }}
            className="w-11 h-11 shrink-0 flex items-center justify-center text-gray-400 hover:text-red-500">
            <X size={16} />
          </button>
        )}
      </div>

      {/* ── Sheet on phones, centred on wider screens ── */}
      {open && createPortal(
        <div className="fixed inset-0 z-[600] flex items-end sm:items-center justify-center bg-black/60 sm:p-4"
          onClick={e => { e.stopPropagation(); if (e.target === e.currentTarget) close(); }}>
          <div role="dialog" aria-label={label ?? placeholder}
            className="w-full sm:max-w-[370px] max-h-[94dvh] overflow-y-auto no-scrollbar rounded-t-3xl sm:rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-2xl pb-[env(safe-area-inset-bottom)]">

            <div className="flex gap-1 mx-3.5 mt-3.5 p-1 rounded-2xl bg-gray-100 dark:bg-gray-800">
              <button type="button" aria-pressed={tab === "date"} onClick={() => { setTab("date"); setYearMode(false); }} className={tabCls(tab === "date")}>
                Date<span className="block text-sm font-extrabold">{picked ? `${MONTHS[picked.m - 1].slice(0, 3)} ${picked.d}` : "Pick a day"}</span>
              </button>
              <button type="button" aria-pressed={tab === "time"} onClick={() => { setTab("time"); setYearMode(false); }} className={tabCls(tab === "time")}>
                Time<span className="block text-sm font-extrabold">{selHour % 12 || 12}:{String(selMin).padStart(2,"0")} {selHour >= 12 ? "PM" : "AM"}</span>
              </button>
            </div>

            <div className="min-h-[304px] pt-2">
              {tab === "date" ? (
                <>
                  <div className="flex items-center gap-1 px-2.5">
                    {!yearMode && <button type="button" aria-label="Previous month" onClick={prevMonth} className={iconBtn}><ChevronLeft size={18} /></button>}
                    <button type="button" onClick={() => setYearMode(y => !y)} aria-expanded={yearMode}
                      className="flex-1 min-h-[40px] flex items-center justify-center gap-1.5 rounded-xl text-[15px] font-extrabold text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-gray-800">
                      {MONTHS[viewMonth - 1]} {viewYear}
                      <ChevronDown size={14} className={`transition-transform ${yearMode ? "rotate-180" : ""}`} />
                    </button>
                    {!yearMode && <button type="button" aria-label="Next month" onClick={nextMonth} className={iconBtn}><ChevronRight size={18} /></button>}
                  </div>

                  {yearMode ? (
                    <div className="grid grid-cols-4 gap-1.5 px-3.5 py-2">
                      {yearRange.map(y => (
                        <button key={y} type="button" onClick={() => { setViewYear(y); setYearMode(false); }}
                          className={`min-h-[40px] rounded-xl text-[13px] font-extrabold ${y === viewYear ? "bg-indigo-600 text-white" : "bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200"}`}>
                          {y}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="px-2.5">
                      <div className="grid grid-cols-7">
                        {DAY_LABELS.map((d, i) => <div key={i} className="py-1 text-center text-[11.5px] font-extrabold text-gray-400 dark:text-gray-500">{d}</div>)}
                      </div>
                      <div className="grid grid-cols-7 gap-0.5">
                        {Array.from({ length: firstDow }).map((_, i) => <div key={`e${i}`} />)}
                        {Array.from({ length: daysInMonth }).map((_, i) => {
                          const day = i + 1;
                          const ymd = toYMD(viewYear, viewMonth, day);
                          const isSel = ymd === selDate;
                          return (
                            <button key={day} type="button" disabled={isDayDisabled(day)} onClick={() => selectDay(day)}
                              aria-label={`${MONTHS[viewMonth - 1]} ${day}`} aria-pressed={isSel}
                              className={`h-[38px] rounded-full text-[13.5px] disabled:opacity-30 disabled:cursor-not-allowed ${
                                isSel ? "bg-indigo-600 text-white font-extrabold"
                                  : `font-bold text-gray-800 dark:text-gray-200 enabled:hover:bg-gray-100 dark:enabled:hover:bg-gray-800 ${ymd === today ? "ring-[1.5px] ring-inset ring-indigo-500" : ""}`
                              }`}>
                              {day}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2 px-3.5 pt-1">
                  <div ref={hourRef} aria-label="Hour" className={timeList}>
                    {HOURS_24.map(h => (
                      <button key={h} type="button" aria-pressed={h === selHour} disabled={tooEarly(h, 55)} onClick={() => setHour24(h)} className={timeItem(h === selHour)}>
                        {fmt12(h)} {h >= 12 ? "PM" : "AM"}
                      </button>
                    ))}
                  </div>
                  <div ref={minRef} aria-label="Minute" className={timeList}>
                    {MINS.map(m => (
                      <button key={m} type="button" aria-pressed={m === selMin} disabled={tooEarly(selHour, m)} onClick={() => setMin5(m)} className={timeItem(m === selMin)}>
                        :{String(m).padStart(2,"0")}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2 px-3.5 pt-3 pb-3.5">
              <button type="button" onClick={() => { onChange(""); setSelDate(""); close(); }}
                className="w-24 min-h-[46px] rounded-2xl text-sm font-extrabold bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200">
                Clear
              </button>
              <button type="button" disabled={!selDate}
                onClick={() => { if (selDate) { emit(selDate, selHour, selMin); close(); } }}
                className="flex-1 min-h-[46px] rounded-2xl text-sm font-extrabold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 disabled:cursor-not-allowed">
                Confirm
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
