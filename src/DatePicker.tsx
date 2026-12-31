import React, { useState, useRef, useEffect, useCallback, useLayoutEffect } from "react";
import { ChevronLeft, ChevronRight, ChevronDown, X, CalendarDays, Cake } from "lucide-react";

interface DatePickerProps {
  value: string;
  onChange: (val: string) => void;
  max?: string;
  min?: string;
  placeholder?: string;
  error?: boolean;
  icon?: React.ReactNode;
  dropdownAlign?: "left" | "right";
  variant?: "default" | "inline"; // inline = compact dark pill for canvas use
  className?: string;
  ariaLabel?: string;
}

const MONTHS = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];
const DAY_LABELS = ["Su","Mo","Tu","We","Th","Fr","Sa"];
const NAV = "w-9 h-9 shrink-0 flex items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300";

function parseYMD(s: string) {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  return { y, m, d };
}

function toYMD(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function formatDisplay(ymd: string) {
  const p = parseYMD(ymd);
  if (!p) return "";
  return `${MONTHS[p.m - 1]} ${p.d}, ${p.y}`;
}

export default function DatePicker({
  value, onChange, max, min,
  placeholder = "Select date",
  error = false,
  icon,
  dropdownAlign = "left",
  variant = "default",
  className = "",
  ariaLabel,
}: DatePickerProps) {
  const today = new Date();
  const todayYMD = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }); // YYYY-MM-DD in PH timezone

  const [open, setOpen] = useState(false);
  // Which list is open over the days, if any
  const [list, setList] = useState<"" | "month" | "year">("");

  const parsed = parseYMD(value);
  const [viewYear, setViewYear]   = useState(parsed?.y ?? today.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed?.m ?? today.getMonth() + 1);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const fn = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false); setList("");
      }
    };
    document.addEventListener("mousedown", fn);
    return () => document.removeEventListener("mousedown", fn);
  }, [open]);

  const handleOpen = () => {
    const p = parseYMD(value);
    if (p) { setViewYear(p.y); setViewMonth(p.m); }
    else { setViewYear(today.getFullYear()); setViewMonth(today.getMonth() + 1); }
    setList("");
    setOpen(o => !o);
  };

  // Recompute dropdown position whenever it opens
  useLayoutEffect(() => {
    if (!open) return;
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < 390 && spaceAbove > spaceBelow;
    setDropdownStyle({
      position: "fixed",
      zIndex: 9999,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 328)),
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + 8 }
        : { top: rect.bottom + 8 }),
      width: Math.min(320, window.innerWidth - 16),
      // Never runs off the screen: scrolls inside itself on short screens
      maxHeight: (openUpward ? spaceAbove : spaceBelow) - 16,
    });
  }, [open]);

  const prevMonth = useCallback(() =>
    setViewMonth(m => { if (m === 1) { setViewYear(y => y - 1); return 12; } return m - 1; }), []);
  const nextMonth = useCallback(() =>
    setViewMonth(m => { if (m === 12) { setViewYear(y => y + 1); return 1; } return m + 1; }), []);

  const firstDow   = new Date(viewYear, viewMonth - 1, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();

  const selectDay = (day: number) => {
    onChange(toYMD(viewYear, viewMonth, day));
    setOpen(false); setList("");
  };

  const isDayDisabled = (day: number) => {
    const ymd = toYMD(viewYear, viewMonth, day);
    if (max && ymd > max) return true;
    if (min && ymd < min) return true;
    return false;
  };

  // Year list: newest first; dates with no upper limit can reach a few years ahead
  const maxYear = max ? parseInt(max.slice(0, 4)) : today.getFullYear() + 5;
  const minYear = min ? parseInt(min.slice(0, 4)) : maxYear - 100;
  const yearRange: number[] = [];
  for (let y = maxYear; y >= minYear; y--) yearRange.push(y);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* ── Trigger ── */}
      {variant === "inline" ? (
        // Compact dark pill — for canvas/dark-bg contexts — full-width to match adjacent fields
        <button
          type="button"
          onClick={handleOpen}
          className="w-full flex items-center justify-between gap-2 transition-all active:scale-[0.99]"
          style={{
            height: 40,
            boxSizing: "border-box",
            padding: "0 12px",
            borderRadius: 8,
            fontSize: 14,
            fontWeight: 600,
            background: open ? "rgba(245,158,11,0.15)" : value ? "rgba(245,158,11,0.08)" : "rgba(255,255,255,0.06)",
            border: `1px solid ${open ? "rgba(245,158,11,0.35)" : value ? "rgba(245,158,11,0.2)" : "rgba(255,255,255,0.1)"}`,
            color: value ? "rgba(251,191,36,0.95)" : "rgba(255,255,255,0.35)",
          }}
        >
          <div className="flex items-center gap-2">
            <CalendarDays size={14} style={{ color: value ? "rgba(245,158,11,0.7)" : "rgba(255,255,255,0.25)" }} />
            <span>{value ? formatDisplay(value) : placeholder}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {value && (
              <span role="button" onClick={e => { e.stopPropagation(); onChange(""); }}
                style={{ color: "rgba(245,158,11,0.4)" }}
                className="hover:text-red-400 transition-colors cursor-pointer">
                <X size={13} />
              </span>
            )}
            <ChevronDown size={14} style={{ opacity: 0.4 }} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
          </div>
        </button>
      ) : (
        // Standard form-style trigger
        <button
          ref={triggerRef}
          type="button"
          onClick={handleOpen}
          aria-label={ariaLabel}
          aria-expanded={open}
          className={[
            "w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-left text-sm font-medium transition-all",
            "bg-white dark:bg-gray-800",
            error
              ? "border-red-400 ring-2 ring-red-200 dark:ring-red-900/40"
              : open
                ? "border-indigo-500 ring-2 ring-indigo-500/20 dark:ring-indigo-500/20"
                : "border-gray-300 dark:border-gray-600 hover:border-indigo-400 dark:hover:border-indigo-500",
          ].join(" ")}
        >
          <span className="shrink-0 text-gray-400 dark:text-gray-500 text-base leading-none">
            {icon ?? <Cake size={16} />}
          </span>
          <span className={`flex-1 ${value ? "text-gray-900 dark:text-gray-100" : "text-gray-400 dark:text-gray-500"}`}>
            {formatDisplay(value) || placeholder}
          </span>
          <span className="flex items-center gap-1">
            {value && (
              <span
                role="button"
                onClick={e => { e.stopPropagation(); onChange(""); }}
                className="p-0.5 text-gray-300 dark:text-gray-600 hover:text-red-400 transition-colors rounded cursor-pointer"
              >
                <X size={13} />
              </span>
            )}
            <ChevronDown size={15} className={`text-gray-400 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
          </span>
        </button>
      )}

      {/* ── Dropdown (fixed-position, never clipped by overflow:hidden) ── */}
      {open && (
        <div
          style={dropdownStyle}
          className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-2xl overflow-y-auto overscroll-contain"
        >

          {/* ── Header: arrows, then month and year lists ── */}
          <div className="flex items-center gap-1.5 p-3 pb-2">
            <button type="button" onClick={prevMonth} aria-label="Previous month" className={NAV}><ChevronLeft size={16} /></button>
            <div className="flex-1 flex justify-center gap-1.5">
              {(["month", "year"] as const).map(kind => (
                <button key={kind} type="button" onClick={() => setList(l => l === kind ? "" : kind)} aria-expanded={list === kind}
                  className="min-h-[36px] flex items-center gap-1 px-3 rounded-xl text-sm font-bold bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white">
                  {kind === "month" ? MONTHS[viewMonth - 1] : viewYear}
                  <ChevronDown size={13} className={`text-gray-400 ${list === kind ? "rotate-180" : ""}`} />
                </button>
              ))}
            </div>
            <button type="button" onClick={nextMonth} aria-label="Next month" className={NAV}><ChevronRight size={16} /></button>
          </div>

          {list && (
            <div className="px-3 pb-3 grid grid-cols-3 gap-1.5 max-h-60 overflow-y-auto">
              {(list === "month" ? MONTHS.map((m, i) => ({ value: i + 1, label: m.slice(0, 3) })) : yearRange.map(y => ({ value: y, label: String(y) }))).map(o => {
                const on = o.value === (list === "month" ? viewMonth : viewYear);
                return (
                  <button key={o.value} type="button" onClick={() => { (list === "month" ? setViewMonth : setViewYear)(o.value); setList(""); }}
                    className={`min-h-[38px] rounded-xl text-[13px] font-bold ${on ? "bg-indigo-600 text-white" : "bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200"}`}>
                    {o.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* ── Calendar grid ── */}
          {!list && (
            <div className="px-3 pb-3">
              {/* Day-of-week row */}
              <div className="grid grid-cols-7 mb-1">
                {DAY_LABELS.map(d => (
                  <div key={d} className="text-center py-1 text-[11px] font-bold text-gray-400 dark:text-gray-500">
                    {d}
                  </div>
                ))}
              </div>

              {/* Day cells */}
              <div className="grid grid-cols-7 gap-y-1">
                {Array.from({ length: firstDow }).map((_, i) => <div key={`e${i}`} />)}

                {Array.from({ length: daysInMonth }).map((_, i) => {
                  const day  = i + 1;
                  const ymd  = toYMD(viewYear, viewMonth, day);
                  const isSel     = ymd === value;
                  const isToday   = ymd === todayYMD;
                  const disabled  = isDayDisabled(day);

                  return (
                    <button
                      key={day}
                      type="button"
                      disabled={disabled}
                      onClick={() => selectDay(day)}
                      className={[
                        "relative flex items-center justify-center h-9 w-9 mx-auto rounded-full text-[13px] font-bold transition-colors",
                        isSel
                          ? "bg-indigo-600 text-white"
                          : isToday
                            ? "text-indigo-600 dark:text-indigo-400 font-bold bg-indigo-50 dark:bg-indigo-900/30"
                            : disabled
                              ? "text-gray-300 dark:text-gray-700 cursor-not-allowed"
                              : "text-gray-700 dark:text-gray-300 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-600 dark:hover:text-indigo-400",
                      ].join(" ")}
                    >
                      {day}
                      {isToday && !isSel && (
                        <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-indigo-500" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Footer */}
              <div className="flex items-center justify-between mt-3 pt-3 border-t border-gray-100 dark:border-gray-800">
                <button
                  type="button"
                  onClick={() => { onChange(""); setOpen(false); }}
                  className="text-xs font-semibold text-gray-400 dark:text-gray-600 hover:text-red-400 dark:hover:text-red-400 transition-colors"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewYear(today.getFullYear());
                    setViewMonth(today.getMonth() + 1);
                    if (!max || todayYMD <= max) { onChange(todayYMD); setOpen(false); }
                  }}
                  className="text-xs font-semibold text-indigo-500 dark:text-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors"
                >
                  Today
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
