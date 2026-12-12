import {
  Check,
  CheckCircle2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { FocusSession, Goal, GoalHorizon, TimerSettings } from '../types/finance';
import { computeGoalProgress, computeTodayFocusMinutes } from '../utils/calculations';
import {
  formatJalaliDate,
  formatTimerClock,
  parseNumericInput,
  toPersianDigits,
} from '../utils/format';
import { Modal } from './ui/Modal';

export type TimerMode = 'focus' | 'shortBreak' | 'longBreak';

interface FocusGoalsViewProps {
  goals: Goal[];
  focusSessions: FocusSession[];
  timerSettings: TimerSettings;
  timerMode: TimerMode;
  secondsLeft: number;
  isRunning: boolean;
  linkedGoalId: string;
  onSelectTimerMode: (mode: TimerMode) => void;
  onToggleRun: () => void;
  onResetTimer: () => void;
  onCompleteFocusEarly: () => void;
  onChangeLinkedGoal: (goalId: string) => void;
  onUpdateTimerSettings: (settings: TimerSettings) => void;
  onAddGoal: (goal: Omit<Goal, 'id'>) => void;
  onDeleteGoal: (goalId: string) => void;
  onToggleMilestone: (goalId: string, milestoneId: string) => void;
  onAddMilestone: (goalId: string, title: string) => void;
  onDeleteMilestone: (goalId: string, milestoneId: string) => void;
}

export function FocusGoalsView({
  goals,
  focusSessions,
  timerSettings,
  timerMode,
  secondsLeft,
  isRunning,
  linkedGoalId,
  onSelectTimerMode,
  onToggleRun,
  onResetTimer,
  onCompleteFocusEarly,
  onChangeLinkedGoal,
  onUpdateTimerSettings,
  onAddGoal,
  onDeleteGoal,
  onToggleMilestone,
  onAddMilestone,
  onDeleteMilestone,
}: FocusGoalsViewProps) {
  const [horizonFilter, setHorizonFilter] = useState<'all' | GoalHorizon>('all');
  const [showTimerConfig, setShowTimerConfig] = useState(false);
  const [focusInput, setFocusInput] = useState(String(timerSettings.focusMinutes));
  const [shortBreakInput, setShortBreakInput] = useState(String(timerSettings.shortBreakMinutes));
  const [longBreakInput, setLongBreakInput] = useState(String(timerSettings.longBreakMinutes));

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

  const totalModeSeconds =
    (timerMode === 'focus'
      ? timerSettings.focusMinutes
      : timerMode === 'shortBreak'
      ? timerSettings.shortBreakMinutes
      : timerSettings.longBreakMinutes) * 60;

  const remainingRatio =
    totalModeSeconds > 0 ? Math.min(1, Math.max(0, secondsLeft / totalModeSeconds)) : 0;

  const ringRadius = 92;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - remainingRatio);

  const ringColor =
    timerMode === 'focus' ? '#7C5CFA' : timerMode === 'shortBreak' ? '#22C55E' : '#38BDF8';

  const handleSaveTimerSettings = (e: FormEvent) => {
    e.preventDefault();
    const f = Math.min(120, Math.max(1, Math.round(parseNumericInput(focusInput) || 25)));
    const sb = Math.min(60, Math.max(1, Math.round(parseNumericInput(shortBreakInput) || 5)));
    const lb = Math.min(60, Math.max(1, Math.round(parseNumericInput(longBreakInput) || 15)));
    setFocusInput(String(f));
    setShortBreakInput(String(sb));
    setLongBreakInput(String(lb));
    onUpdateTimerSettings({
      focusMinutes: f,
      shortBreakMinutes: sb,
      longBreakMinutes: lb,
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
      <section aria-label="تایمر تمرکز پومودورو" className="xl:col-span-5 clay-card p-6 space-y-6">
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
              setFocusInput(String(timerSettings.focusMinutes));
              setShortBreakInput(String(timerSettings.shortBreakMinutes));
              setLongBreakInput(String(timerSettings.longBreakMinutes));
              setShowTimerConfig((prev) => !prev);
            }}
            aria-label="شخصی‌سازی زمان تایمر"
            aria-expanded={showTimerConfig}
            className="p-2.5 rounded-xl clay-row text-slate-600 dark:text-slate-200 hover:text-violet-600"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* Optional Duration Customization Drawer */}
        {showTimerConfig && (
          <form onSubmit={handleSaveTimerSettings} className="clay-row p-4 space-y-3">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
              شخصی‌سازی زمان‌ها (دقیقه)
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="cfg-focus" className="block text-[11px] text-slate-500 mb-1">
                  تمرکز
                </label>
                <input
                  id="cfg-focus"
                  type="text"
                  inputMode="numeric"
                  value={focusInput}
                  onChange={(e) => setFocusInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 clay-inset text-sm font-bold tabular-nums text-center text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="cfg-short" className="block text-[11px] text-slate-500 mb-1">
                  استراحت کوتاه
                </label>
                <input
                  id="cfg-short"
                  type="text"
                  inputMode="numeric"
                  value={shortBreakInput}
                  onChange={(e) => setShortBreakInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 clay-inset text-sm font-bold tabular-nums text-center text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="cfg-long" className="block text-[11px] text-slate-500 mb-1">
                  استراحت بلند
                </label>
                <input
                  id="cfg-long"
                  type="text"
                  inputMode="numeric"
                  value={longBreakInput}
                  onChange={(e) => setLongBreakInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 clay-inset text-sm font-bold tabular-nums text-center text-slate-900 dark:text-white"
                />
              </div>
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
        <div className="flex flex-col items-center justify-center py-2">
          <div className="relative w-58 h-58 flex items-center justify-center rounded-full clay-inset p-2">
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
                className="transition-[stroke-dashoffset] duration-500 ease-linear"
              />
            </svg>
            <div className="absolute inset-8 rounded-full clay-card flex flex-col items-center justify-center">
              <span
                data-testid="pomodoro-clock"
                className="text-4xl font-extrabold tabular-nums tracking-tight text-slate-900 dark:text-white"
              >
                {formatTimerClock(secondsLeft)}
              </span>
              <span className="mt-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                {timerMode === 'focus'
                  ? isRunning
                    ? 'در حال تمرکز عمیق'
                    : 'آماده شروع تمرکز'
                  : 'زمان استراحت'}
              </span>
            </div>
          </div>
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
                شروع تمرکز
              </>
            )}
          </button>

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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                تاریخ هدف (اختیاری)
              </label>
              <input
                id="goal-date"
                type="date"
                value={goalTargetDate}
                onChange={(e) => setGoalTargetDate(e.target.value)}
                className="w-full px-3.5 py-2.5 clay-inset text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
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
