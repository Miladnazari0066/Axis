import {
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCircle2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Target,
  Trash2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { FocusSession, Goal, GoalHorizon } from '../types/finance';
import { computeGoalProgress, computeTodayFocusMinutes } from '../utils/calculations';
import {
  formatJalaliDate,
  formatTimerClock,
  parseNumericInput,
  toPersianDigits,
} from '../utils/format';
import {
  QUICK_TIMER_PRESETS,
  formatDurationLabelFa,
  splitDurationSeconds,
  toTotalSeconds,
  type ModeDurationsSeconds,
  type TimerMode,
} from '../utils/timerEngine';
import type { NotificationStatus } from '../utils/timerNotifications';
import { JalaliDatePicker } from './ui/JalaliDatePicker';
import { Modal } from './ui/Modal';

export type { TimerMode };

interface FocusGoalsViewProps {
  goals: Goal[];
  focusSessions: FocusSession[];
  modeDurations: ModeDurationsSeconds;
  timerMode: TimerMode;
  totalDurationSeconds: number;
  secondsLeft: number;
  isRunning: boolean;
  alarmRinging: boolean;
  notificationStatus: NotificationStatus;
  linkedGoalId: string;
  onSelectTimerMode: (mode: TimerMode) => void;
  onSetCustomDuration: (totalSeconds: number) => void;
  onToggleRun: () => void;
  onResetTimer: () => void;
  onDismissAlarm: () => void;
  onRequestNotificationPermission: () => void;
  onCompleteFocusEarly: () => void;
  onChangeLinkedGoal: (goalId: string) => void;
  onUpdateModeDurations: (next: ModeDurationsSeconds) => void;
  onAddGoal: (goal: Omit<Goal, 'id'>) => void;
  onDeleteGoal: (goalId: string) => void;
  onToggleMilestone: (goalId: string, milestoneId: string) => void;
  onAddMilestone: (goalId: string, title: string) => void;
  onDeleteMilestone: (goalId: string, milestoneId: string) => void;
}

export function FocusGoalsView({
  goals,
  focusSessions,
  modeDurations,
  timerMode,
  totalDurationSeconds,
  secondsLeft,
  isRunning,
  alarmRinging,
  notificationStatus,
  linkedGoalId,
  onSelectTimerMode,
  onSetCustomDuration,
  onToggleRun,
  onResetTimer,
  onDismissAlarm,
  onRequestNotificationPermission,
  onCompleteFocusEarly,
  onChangeLinkedGoal,
  onUpdateModeDurations,
  onAddGoal,
  onDeleteGoal,
  onToggleMilestone,
  onAddMilestone,
  onDeleteMilestone,
}: FocusGoalsViewProps) {
  const [horizonFilter, setHorizonFilter] = useState<'all' | GoalHorizon>('all');
  const [showTimerConfig, setShowTimerConfig] = useState(false);

  // Inline custom minutes & seconds inputs for the active timer
  const initialSplit = splitDurationSeconds(totalDurationSeconds);
  const [customMinutesInput, setCustomMinutesInput] = useState(String(initialSplit.minutes));
  const [customSecondsInput, setCustomSecondsInput] = useState(String(initialSplit.seconds));

  // Drawer inputs for all 3 mode defaults (minutes + seconds)
  const [focusMinInput, setFocusMinInput] = useState(String(splitDurationSeconds(modeDurations.focus).minutes));
  const [focusSecInput, setFocusSecInput] = useState(String(splitDurationSeconds(modeDurations.focus).seconds));
  const [shortMinInput, setShortMinInput] = useState(String(splitDurationSeconds(modeDurations.shortBreak).minutes));
  const [shortSecInput, setShortSecInput] = useState(String(splitDurationSeconds(modeDurations.shortBreak).seconds));
  const [longMinInput, setLongMinInput] = useState(String(splitDurationSeconds(modeDurations.longBreak).minutes));
  const [longSecInput, setLongSecInput] = useState(String(splitDurationSeconds(modeDurations.longBreak).seconds));

  // Sync inline inputs whenever mode or external totalDurationSeconds changes
  useEffect(() => {
    const parts = splitDurationSeconds(totalDurationSeconds);
    setCustomMinutesInput(String(parts.minutes));
    setCustomSecondsInput(String(parts.seconds));
  }, [totalDurationSeconds, timerMode]);

  // New goal modal
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalHorizon, setGoalHorizon] = useState<GoalHorizon>('short');
  const [goalTargetDate, setGoalTargetDate] = useState('');
  const [initialMilestonesText, setInitialMilestonesText] = useState('');
  const [goalError, setGoalError] = useState('');

  // Inline quick milestone drafts per goal
  const [milestoneDrafts, setMilestoneDrafts] = useState<Record<string, string>>({});

  const todayStats = computeTodayFocusMinutes(focusSessions);

  const remainingRatio =
    totalDurationSeconds > 0 ? Math.min(1, Math.max(0, secondsLeft / totalDurationSeconds)) : 0;

  const ringRadius = 92;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - remainingRatio);

  const ringColor = alarmRinging
    ? '#F43F5E'
    : timerMode === 'focus'
    ? '#7C5CFA'
    : timerMode === 'shortBreak'
    ? '#22C55E'
    : '#38BDF8';

  const applyInlineCustomTime = (rawMin: string, rawSec: string) => {
    const parsedMin = parseNumericInput(rawMin);
    const parsedSec = parseNumericInput(rawSec);
    const safeMin = Number.isFinite(parsedMin) ? Math.max(0, Math.min(180, Math.floor(parsedMin))) : 0;
    const safeSec = Number.isFinite(parsedSec) ? Math.max(0, Math.min(59, Math.floor(parsedSec))) : 0;
    const nextTotal = toTotalSeconds(safeMin, safeSec);
    const normalized = splitDurationSeconds(nextTotal);
    setCustomMinutesInput(String(normalized.minutes));
    setCustomSecondsInput(String(normalized.seconds));
    onSetCustomDuration(nextTotal);
  };

  const handleApplyInlineForm = (e: FormEvent) => {
    e.preventDefault();
    applyInlineCustomTime(customMinutesInput, customSecondsInput);
  };

  const handleStepMinutes = (delta: number) => {
    const current = splitDurationSeconds(totalDurationSeconds);
    const nextMin = Math.max(0, Math.min(180, current.minutes + delta));
    const nextTotal = toTotalSeconds(nextMin, current.seconds);
    onSetCustomDuration(nextTotal);
  };

  const handleStepSeconds = (delta: number) => {
    const current = splitDurationSeconds(totalDurationSeconds);
    let nextSec = current.seconds + delta;
    let nextMin = current.minutes;
    if (nextSec >= 60) {
      nextSec -= 60;
      nextMin = Math.min(180, nextMin + 1);
    } else if (nextSec < 0) {
      if (nextMin > 0) {
        nextMin -= 1;
        nextSec += 60;
      } else {
        nextSec = 1;
      }
    }
    const nextTotal = toTotalSeconds(nextMin, nextSec);
    onSetCustomDuration(nextTotal);
  };

  const handleSaveTimerSettings = (e: FormEvent) => {
    e.preventDefault();
    const parsePart = (raw: string, max: number) => {
      const n = parseNumericInput(raw);
      return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.floor(n))) : 0;
    };
    const nextFocus = toTotalSeconds(parsePart(focusMinInput, 180), parsePart(focusSecInput, 59));
    const nextShort = toTotalSeconds(parsePart(shortMinInput, 60), parsePart(shortSecInput, 59));
    const nextLong = toTotalSeconds(parsePart(longMinInput, 60), parsePart(longSecInput, 59));

    onUpdateModeDurations({
      focus: nextFocus,
      shortBreak: nextShort,
      longBreak: nextLong,
    });
    setShowTimerConfig(false);
  };

  const handleCreateGoal = (e: FormEvent) => {
    e.preventDefault();
    const clean = goalTitle.trim();
    if (!clean) {
      setGoalError('لطفاً عنوان هدف را وارد کنید.');
      return;
    }

    const lines = initialMilestonesText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const milestones = lines.map((line, idx) => ({
      id: `ms-${Date.now()}-${idx}`,
      title: line,
      completed: false,
    }));

    onAddGoal({
      title: clean,
      horizon: goalHorizon,
      targetDate: goalTargetDate || undefined,
      milestones,
    });

    setGoalTitle('');
    setGoalHorizon('short');
    setGoalTargetDate('');
    setInitialMilestonesText('');
    setGoalError('');
    setGoalModalOpen(false);
  };

  const handleAddInlineMilestone = (goalId: string) => {
    const draft = (milestoneDrafts[goalId] ?? '').trim();
    if (!draft) return;
    onAddMilestone(goalId, draft);
    setMilestoneDrafts((prev) => ({ ...prev, [goalId]: '' }));
  };

  const filteredGoals = goals.filter((g) => horizonFilter === 'all' || g.horizon === horizonFilter);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Pomodoro Focus Timer Card */}
      <section aria-label="تایمر تمرکز پومودورو" className="xl:col-span-5 clay-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              تایمر تمرکز (پومودورو)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              امروز: {toPersianDigits(todayStats.minutes)} دقیقه ·{' '}
              {toPersianDigits(todayStats.sessionCount)} جلسه
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const f = splitDurationSeconds(modeDurations.focus);
              const sb = splitDurationSeconds(modeDurations.shortBreak);
              const lb = splitDurationSeconds(modeDurations.longBreak);
              setFocusMinInput(String(f.minutes));
              setFocusSecInput(String(f.seconds));
              setShortMinInput(String(sb.minutes));
              setShortSecInput(String(sb.seconds));
              setLongMinInput(String(lb.minutes));
              setLongSecInput(String(lb.seconds));
              setShowTimerConfig((prev) => !prev);
            }}
            aria-label="شخصی‌سازی زمان تایمر"
            aria-expanded={showTimerConfig}
            className="p-2.5 rounded-xl clay-row text-slate-600 dark:text-slate-200 hover:text-violet-600"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* Optional Duration Customization Drawer (Minutes & Seconds for all 3 modes) */}
        {showTimerConfig && (
          <form onSubmit={handleSaveTimerSettings} className="clay-row p-4 space-y-3">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
              ذخیره زمان پیش‌فرض حالت‌ها (دقیقه : ثانیه)
            </div>
            <div className="space-y-2.5">
              {[
                {
                  label: 'تمرکز',
                  minId: 'cfg-focus-min',
                  secId: 'cfg-focus-sec',
                  minVal: focusMinInput,
                  secVal: focusSecInput,
                  setMin: setFocusMinInput,
                  setSec: setFocusSecInput,
                },
                {
                  label: 'استراحت کوتاه',
                  minId: 'cfg-short-min',
                  secId: 'cfg-short-sec',
                  minVal: shortMinInput,
                  secVal: shortSecInput,
                  setMin: setShortMinInput,
                  setSec: setShortSecInput,
                },
                {
                  label: 'استراحت بلند',
                  minId: 'cfg-long-min',
                  secId: 'cfg-long-sec',
                  minVal: longMinInput,
                  secVal: longSecInput,
                  setMin: setLongMinInput,
                  setSec: setLongSecInput,
                },
              ].map((row) => (
                <div key={row.minId} className="grid grid-cols-12 items-center gap-2">
                  <span className="col-span-4 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {row.label}
                  </span>
                  <div className="col-span-4">
                    <input
                      id={row.minId}
                      type="text"
                      inputMode="numeric"
                      aria-label={`دقیقه ${row.label}`}
                      value={row.minVal}
                      onChange={(e) => row.setMin(e.target.value)}
                      placeholder="دقیقه"
                      className="w-full px-2 py-1.5 clay-inset text-xs font-bold tabular-nums text-center text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="col-span-4">
                    <input
                      id={row.secId}
                      type="text"
                      inputMode="numeric"
                      aria-label={`ثانیه ${row.label}`}
                      value={row.secVal}
                      onChange={(e) => row.setSec(e.target.value)}
                      placeholder="ثانیه"
                      className="w-full px-2 py-1.5 clay-inset text-xs font-bold tabular-nums text-center text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTimerConfig(false)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                بستن
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-xl clay-btn-violet text-xs font-bold"
              >
                ذخیره زمان‌ها
              </button>
            </div>
          </form>
        )}

        {/* Mode Selector */}
        <div
          role="group"
          aria-label="حالت تایمر"
          className="grid grid-cols-3 gap-1 p-1 clay-inset"
        >
          {(
            [
              { id: 'focus', label: 'تمرکز' },
              { id: 'shortBreak', label: 'استراحت کوتاه' },
              { id: 'longBreak', label: 'استراحت بلند' },
            ] as const
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => onSelectTimerMode(mode.id)}
              className={`py-2 rounded-xl text-xs font-bold whitespace-nowrap ${
                timerMode === mode.id
                  ? 'clay-btn-violet text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        {/* Sculpted Clay Circular Timer Ring */}
        <div className="flex flex-col items-center justify-center py-1">
          <div className="relative w-48 h-48 flex items-center justify-center rounded-full clay-inset p-2">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 212 212" aria-hidden="true">
              <circle
                cx="106"
                cy="106"
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth="12"
                className="text-slate-200/70 dark:text-slate-800/80"
              />
              <circle
                cx="106"
                cy="106"
                r={ringRadius}
                fill="none"
                stroke={ringColor}
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="transition-[stroke-dashoffset] duration-300 ease-linear"
              />
            </svg>
            <div className="absolute inset-6 rounded-full clay-card flex flex-col items-center justify-center">
              <span
                data-testid="pomodoro-clock"
                className="text-3xl sm:text-4xl font-extrabold tabular-nums tracking-tight text-slate-900 dark:text-white"
              >
                {formatTimerClock(secondsLeft)}
              </span>
              <span className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {alarmRinging
                  ? 'زمان به پایان رسید!'
                  : timerMode === 'focus'
                  ? isRunning
                    ? 'در حال تمرکز عمیق'
                    : 'آماده شروع تمرکز'
                  : isRunning
                  ? 'در حال استراحت'
                  : 'زمان استراحت'}
              </span>
            </div>
          </div>
        </div>

        {/* Custom Minutes & Seconds Inline Control */}
        <form
          onSubmit={handleApplyInlineForm}
          aria-label="تنظیم دلخواه دقیقه و ثانیه تایمر"
          className="clay-inset p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                تنظیم دلخواه دقیقه و ثانیه
              </span>
              <span className="mr-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                ({formatDurationLabelFa(totalDurationSeconds)})
              </span>
            </div>
            <button
              type="submit"
              disabled={isRunning}
              className="px-3 py-1 rounded-xl clay-btn-emerald text-[11px] font-bold whitespace-nowrap shrink-0 disabled:opacity-45"
            >
              اعمال زمان
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {/* Minutes Stepper & Input */}
            <div className="clay-row p-2 flex flex-col gap-1">
              <label
                htmlFor="custom-timer-minutes"
                className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 text-center"
              >
                دقیقه
              </label>
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => handleStepMinutes(-1)}
                  aria-label="کاهش دقیقه"
                  className="w-8 h-8 rounded-xl clay-inset flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-40 shrink-0"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <input
                  id="custom-timer-minutes"
                  type="text"
                  inputMode="numeric"
                  disabled={isRunning}
                  value={customMinutesInput}
                  onChange={(e) => setCustomMinutesInput(e.target.value)}
                  onBlur={() => applyInlineCustomTime(customMinutesInput, customSecondsInput)}
                  className="w-full min-w-0 bg-transparent text-center text-base font-extrabold tabular-nums text-slate-900 dark:text-white focus:outline-none disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => handleStepMinutes(1)}
                  aria-label="افزایش دقیقه"
                  className="w-8 h-8 rounded-xl clay-inset flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-40 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Seconds Stepper & Input */}
            <div className="clay-row p-2 flex flex-col gap-1">
              <label
                htmlFor="custom-timer-seconds"
                className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 text-center"
              >
                ثانیه
              </label>
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => handleStepSeconds(-5)}
                  aria-label="کاهش ثانیه"
                  className="w-8 h-8 rounded-xl clay-inset flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-40 shrink-0"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <input
                  id="custom-timer-seconds"
                  type="text"
                  inputMode="numeric"
                  disabled={isRunning}
                  value={customSecondsInput}
                  onChange={(e) => setCustomSecondsInput(e.target.value)}
                  onBlur={() => applyInlineCustomTime(customMinutesInput, customSecondsInput)}
                  className="w-full min-w-0 bg-transparent text-center text-base font-extrabold tabular-nums text-slate-900 dark:text-white focus:outline-none disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => handleStepSeconds(5)}
                  aria-label="افزایش ثانیه"
                  className="w-8 h-8 rounded-xl clay-inset flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-40 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Balanced 3x2 Quick Presets Grid */}
          <div className="grid grid-cols-3 gap-1.5">
            {QUICK_TIMER_PRESETS.map((preset) => {
              const isSelected = totalDurationSeconds === preset.seconds;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isRunning}
                  aria-pressed={isSelected}
                  onClick={() => onSetCustomDuration(preset.seconds)}
                  className={`py-1.5 px-2 rounded-xl text-[11px] font-bold whitespace-nowrap disabled:opacity-50 ${
                    isSelected
                      ? 'clay-btn-violet text-white'
                      : 'clay-row text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </form>

        {/* Background Notification & Alarm Status Row */}
        <div className="clay-row px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                notificationStatus === 'granted'
                  ? 'clay-tile-mint text-emerald-600 dark:text-emerald-300'
                  : notificationStatus === 'denied'
                  ? 'clay-tile-rose text-rose-600 dark:text-rose-300'
                  : 'clay-tile-lavender text-violet-600 dark:text-violet-300'
              }`}
            >
              {notificationStatus === 'granted' ? (
                <BellRing className="w-4 h-4" />
              ) : notificationStatus === 'denied' ? (
                <BellOff className="w-4 h-4" />
              ) : (
                <Bell className="w-4 h-4" />
              )}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                اعلان پس‌زمینه و آلارم پایان
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {notificationStatus === 'granted'
                  ? 'فعال — هنگام بستن اپ هم نوتیفیکیشن ارسال می‌شود'
                  : notificationStatus === 'denied'
                  ? 'مجوز اعلان مرورگر بسته است (آلارم صوتی فعال)'
                  : notificationStatus === 'unsupported'
                  ? 'داینامیک آیلند و آلارم صوتی فعال است'
                  : 'برای نمایش نوتیفیکیشن هنگام بستن اپ فعال کنید'}
              </div>
            </div>
          </div>

          {notificationStatus === 'default' && (
            <button
              type="button"
              onClick={onRequestNotificationPermission}
              className="px-3 py-1.5 rounded-xl clay-btn-violet text-[11px] font-bold whitespace-nowrap shrink-0"
            >
              فعال‌سازی
            </button>
          )}
        </div>

        {/* Linked Goal Selector */}
        <div>
          <label
            htmlFor="timer-linked-goal"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
          >
            اتصال تایمر به هدف
          </label>
          <select
            id="timer-linked-goal"
            value={linkedGoalId}
            onChange={(e) => onChangeLinkedGoal(e.target.value)}
            className="w-full px-3.5 py-2.5 clay-inset text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-violet-500/40"
          >
            <option value="">کار روزانه عمومی (بدون هدف خاص)</option>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>
        </div>

        {/* Timer Action Controls */}
        <div className="flex items-center justify-center gap-3">
          {alarmRinging ? (
            <button
              type="button"
              onClick={onDismissAlarm}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl clay-btn-rose text-sm font-bold"
            >
              <VolumeX className="w-4 h-4" />
              خاموش کردن آلارم
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleRun}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl clay-btn-violet text-sm font-bold"
            >
              {isRunning ? (
                <>
                  <Pause className="w-4 h-4" />
                  توقف موقت
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  {secondsLeft < totalDurationSeconds && secondsLeft > 0
                    ? 'ادامه تایمر'
                    : timerMode === 'focus'
                    ? 'شروع تمرکز'
                    : 'شروع استراحت'}
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onResetTimer}
            aria-label="ریست تایمر"
            className="p-3.5 rounded-2xl clay-row text-slate-600 dark:text-slate-200"
          >
            <RotateCcw className="w-4.5 h-4.5" />
          </button>
        </div>

        {timerMode === 'focus' && (
          <div className="pt-3 border-t border-slate-200/70 dark:border-slate-700/40 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              مجموع تمرکز امروز:{' '}
              <strong className="text-slate-900 dark:text-white tabular-nums">
                {toPersianDigits(todayStats.minutes)} دقیقه
              </strong>
            </span>
            <button
              type="button"
              onClick={onCompleteFocusEarly}
              className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-400 hover:underline font-bold whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              ثبت جلسه تمرکز
            </button>
          </div>
        )}
      </section>

      {/* Goals & Milestones Section */}
      <section aria-label="اهداف و زیرکارها" className="xl:col-span-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="فیلتر افق اهداف"
            className="inline-flex p-1 clay-inset"
          >
            {(
              [
                { id: 'all', label: 'همه اهداف' },
                { id: 'short', label: 'کوتاه‌مدت' },
                { id: 'long', label: 'بلندمدت' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setHorizonFilter(tab.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap ${
                  horizonFilter === tab.id
                    ? 'clay-btn-violet text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setGoalError('');
              setGoalModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl clay-btn-emerald text-xs sm:text-sm font-bold whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            تعریف هدف جدید
          </button>
        </div>

        {filteredGoals.length === 0 ? (
          <div className="clay-card p-12 text-center">
            <Target className="w-10 h-10 text-slate-400 mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
              هدفی در این بخش ثبت نشده است.
            </p>
            <button
              type="button"
              onClick={() => setGoalModalOpen(true)}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl clay-btn-emerald text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              ساخت اولین هدف
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredGoals.map((goal) => {
              const progress = computeGoalProgress(goal);
              const draft = milestoneDrafts[goal.id] ?? '';

              return (
                <article key={goal.id} className="clay-card p-5 space-y-4">
                  {/* Goal Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl clay-tile-lavender text-violet-600 dark:text-violet-300 flex items-center justify-center shrink-0">
                        <Target className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                          {goal.title}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-violet-600 dark:text-violet-400">
                            {goal.horizon === 'short' ? 'هدف کوتاه‌مدت' : 'هدف بلندمدت'}
                          </span>
                          {goal.targetDate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>سررسید: {formatJalaliDate(goal.targetDate)}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {toPersianDigits(progress.completed)} از {toPersianDigits(progress.total)}{' '}
                            زیرکار
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        data-testid={`goal-progress-${goal.id}`}
                        className="text-sm font-extrabold tabular-nums text-violet-600 dark:text-violet-400"
                      >
                        {toPersianDigits(progress.percentage)}٪
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteGoal(goal.id)}
                        aria-label={`حذف هدف ${goal.title}`}
                        className="p-2 rounded-xl clay-inset text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Clay Progress Bar */}
                  <div className="h-3 w-full clay-inset p-0.5 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-l from-violet-500 to-indigo-500 transition-all duration-300"
                      style={{ width: `${progress.percentage}%` }}
                    />
                  </div>

                  {/* Checklist Milestones (Lessons-style clay rows) */}
                  <div className="space-y-2.5">
                    {goal.milestones.map((ms) => (
                      <div
                        key={ms.id}
                        className="clay-row px-3.5 py-2.5 flex items-center justify-between gap-2"
                      >
                        <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer select-none">
                          <span className="relative flex items-center justify-center shrink-0">
                            <input
                              type="checkbox"
                              checked={ms.completed}
                              onChange={() => onToggleMilestone(goal.id, ms.id)}
                              className="peer sr-only"
                            />
                            <span className="w-6 h-6 rounded-full clay-inset peer-checked:bg-emerald-500 peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-violet-500/40 flex items-center justify-center transition-all">
                              {ms.completed && <Check className="w-3.5 h-3.5 text-white" />}
                            </span>
                          </span>
                          <span
                            className={`text-sm font-medium transition-colors ${
                              ms.completed
                                ? 'line-through text-slate-500 dark:text-slate-400'
                                : 'text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            {ms.title}
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => onDeleteMilestone(goal.id, ms.id)}
                          aria-label={`حذف زیرکار ${ms.title}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Inline Quick Add Milestone */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleAddInlineMilestone(goal.id);
                    }}
                    className="flex items-center gap-2 pt-1"
                  >
                    <input
                      type="text"
                      value={draft}
                      onChange={(e) =>
                        setMilestoneDrafts((prev) => ({ ...prev, [goal.id]: e.target.value }))
                      }
                      placeholder="افزودن زیرکار جدید..."
                      aria-label={`افزودن زیرکار جدید برای ${goal.title}`}
                      className="flex-1 px-3.5 py-2.5 clay-inset text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/40"
                    />
                    <button
                      type="submit"
                      aria-label={`ثبت زیرکار برای ${goal.title}`}
                      className="px-4 py-2.5 rounded-2xl clay-btn-violet text-xs font-bold whitespace-nowrap shrink-0"
                    >
                      افزودن
                    </button>
                  </form>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Add New Goal Modal */}
      <Modal
        open={goalModalOpen}
        onClose={() => setGoalModalOpen(false)}
        title="تعریف هدف جدید"
        description="هدف کوتاه‌مدت یا بلندمدت خود را همراه با زیرکارها ثبت کنید."
      >
        <form onSubmit={handleCreateGoal} className="space-y-4">
          <div>
            <label
              htmlFor="goal-title"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              عنوان هدف
            </label>
            <input
              id="goal-title"
              type="text"
              value={goalTitle}
              onChange={(e) => {
                setGoalTitle(e.target.value);
                if (goalError) setGoalError('');
              }}
              placeholder="مثلاً راه‌اندازی کسب‌وکار جانبی"
              className="w-full px-3.5 py-2.5 clay-inset text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
          </div>

          <div className="space-y-4">
            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                افق زمانی
              </span>
              <div className="grid grid-cols-2 gap-1.5 p-1 clay-inset">
                <button
                  type="button"
                  onClick={() => setGoalHorizon('short')}
                  className={`py-2 rounded-xl text-xs font-bold ${
                    goalHorizon === 'short'
                      ? 'clay-btn-violet text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  کوتاه‌مدت
                </button>
                <button
                  type="button"
                  onClick={() => setGoalHorizon('long')}
                  className={`py-2 rounded-xl text-xs font-bold ${
                    goalHorizon === 'long'
                      ? 'clay-btn-violet text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  بلندمدت
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="goal-date"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                تاریخ هدف شمسی (اختیاری)
              </label>
              <JalaliDatePicker
                id="goal-date"
                value={goalTargetDate}
                onChange={setGoalTargetDate}
                allowEmpty
                placeholder="انتخاب تاریخ شمسی (اختیاری)"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="goal-milestones"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              زیرکارها (هر خط یک زیرکار)
            </label>
            <textarea
              id="goal-milestones"
              rows={4}
              value={initialMilestonesText}
              onChange={(e) => setInitialMilestonesText(e.target.value)}
              placeholder={'تحقیق بازار و رقبا\nطراحی نسخه اولیه\nانتشار و دریافت بازخورد'}
              className="w-full px-3.5 py-2.5 clay-inset text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
          </div>

          {goalError && (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {goalError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setGoalModalOpen(false)}
              className="px-4 py-2.5 rounded-2xl clay-row text-slate-700 dark:text-slate-200 text-sm font-semibold"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-2xl clay-btn-violet text-sm font-bold"
            >
              ذخیره هدف
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
