import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatJalaliDate, toPersianDigits } from '../../utils/format';
import {
  getJalaliMonthLength,
  getJalaliMonthStartWeekday,
  getJalaliParts,
  isoToJalali,
  JALALI_MONTH_NAMES,
  JALALI_WEEKDAY_SHORT,
  jalaliToIso,
} from '../../utils/jalali';

interface JalaliDatePickerProps {
  id?: string;
  value: string;
  onChange: (isoDate: string) => void;
  allowEmpty?: boolean;
  placeholder?: string;
}

export function JalaliDatePicker({
  id,
  value,
  onChange,
  allowEmpty = false,
  placeholder = 'انتخاب تاریخ شمسی',
}: JalaliDatePickerProps) {
  const todayJalali = getJalaliParts(new Date());
  const selectedJalali = value ? isoToJalali(value) : null;

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(selectedJalali?.year ?? todayJalali.year);
  const [viewMonth, setViewMonth] = useState<number>(selectedJalali?.month ?? todayJalali.month);
  const calendarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const target = (value ? isoToJalali(value) : null) ?? getJalaliParts(new Date());
    setViewYear(target.year);
    setViewMonth(target.month);
    const id = window.requestAnimationFrame(() => {
      calendarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return () => window.cancelAnimationFrame(id);
  }, [open, value]);

  const monthLength = getJalaliMonthLength(viewYear, viewMonth);
  const startWeekday = getJalaliMonthStartWeekday(viewYear, viewMonth);

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (day: number) => {
    onChange(jalaliToIso(viewYear, viewMonth, day));
    setOpen(false);
  };

  const handleSelectToday = () => {
    const t = getJalaliParts(new Date());
    setViewYear(t.year);
    setViewMonth(t.month);
    onChange(jalaliToIso(t.year, t.month, t.day));
    setOpen(false);
  };

  const leadingBlanks = Array.from({ length: startWeekday }, (_, idx) => idx);
  const days = Array.from({ length: monthLength }, (_, idx) => idx + 1);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <button
          id={id}
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-label={value ? `تاریخ انتخاب‌شده: ${formatJalaliDate(value)}` : placeholder}
          className="flex-1 flex items-center justify-between gap-2 px-3.5 py-2.5 clay-inset text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
        >
          <span className={value ? 'tabular-nums' : 'text-slate-400 font-normal'}>
            {value ? formatJalaliDate(value) : placeholder}
          </span>
          <Calendar className="w-4 h-4 text-violet-500 shrink-0" aria-hidden="true" />
        </button>

        {allowEmpty && value && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="پاک کردن تاریخ"
            className="p-2.5 rounded-xl clay-row text-slate-500 hover:text-rose-600 dark:text-slate-300 dark:hover:text-rose-400 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {open && (
        <div
          ref={calendarRef}
          role="region"
          aria-label="تقویم شمسی"
          className="clay-row p-3.5 space-y-3"
        >
          {/* Month / Year Header */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="ماه قبل"
              className="p-1.5 rounded-xl clay-inset text-slate-600 dark:text-slate-300 hover:text-violet-600 dark:hover:text-violet-300"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2">
              <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                {JALALI_MONTH_NAMES[viewMonth - 1]} {toPersianDigits(viewYear)}
              </span>
              <button
                type="button"
                onClick={handleSelectToday}
                className="px-2 py-0.5 rounded-lg clay-tile-lavender text-[11px] font-bold text-violet-700 dark:text-violet-200"
              >
                امروز
              </button>
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="ماه بعد"
              className="p-1.5 rounded-xl clay-inset text-slate-600 dark:text-slate-300 hover:text-violet-600 dark:hover:text-violet-300"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday Labels */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {JALALI_WEEKDAY_SHORT.map((label) => (
              <span
                key={label}
                className="text-[11px] font-bold text-slate-400 dark:text-slate-500 py-1"
              >
                {label}
              </span>
            ))}
          </div>

          {/* Days Grid */}
          <div className="grid grid-cols-7 gap-1">
            {leadingBlanks.map((blank) => (
              <span key={`blank-${blank}`} aria-hidden="true" />
            ))}
            {days.map((day) => {
              const isSelected =
                selectedJalali?.year === viewYear &&
                selectedJalali?.month === viewMonth &&
                selectedJalali?.day === day;
              const isToday =
                todayJalali.year === viewYear &&
                todayJalali.month === viewMonth &&
                todayJalali.day === day;

              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => handleSelectDay(day)}
                  className={`h-8 rounded-xl text-xs font-bold tabular-nums flex items-center justify-center ${
                    isSelected
                      ? 'clay-btn-violet text-white'
                      : isToday
                        ? 'clay-tile-lavender text-violet-700 dark:text-violet-200 ring-1 ring-violet-400/50'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-violet-500/10'
                  }`}
                >
                  {toPersianDigits(day)}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
