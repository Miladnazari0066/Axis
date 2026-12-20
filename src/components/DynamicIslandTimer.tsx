import {
  Bell,
  BellRing,
  ChevronUp,
  Pause,
  Play,
  RotateCcw,
  Timer,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatTimerClock } from '../utils/format';
import {
  formatDurationLabelFa,
  getTimerModeLabelFa,
  type TimerMode,
} from '../utils/timerEngine';
import type { NotificationStatus } from '../utils/timerNotifications';

interface DynamicIslandTimerProps {
  mode: TimerMode;
  secondsLeft: number;
  totalSeconds: number;
  isRunning: boolean;
  alarmRinging: boolean;
  completedDurationSeconds: number;
  linkedGoalTitle?: string;
  notificationStatus: NotificationStatus;
  showJumpToFocus: boolean;
  onToggleRun: () => void;
  onReset: () => void;
  onDismissAlarm: () => void;
  onRestartAfterAlarm: () => void;
  onOpenFocusTab: () => void;
  onRequestNotificationPermission: () => void;
}

export function DynamicIslandTimer({
  mode,
  secondsLeft,
  totalSeconds,
  isRunning,
  alarmRinging,
  completedDurationSeconds,
  linkedGoalTitle,
  notificationStatus,
  showJumpToFocus,
  onToggleRun,
  onReset,
  onDismissAlarm,
  onRestartAfterAlarm,
  onOpenFocusTab,
  onRequestNotificationPermission,
}: DynamicIslandTimerProps) {
  const [expanded, setExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const isPausedMidSession =
    !isRunning && !alarmRinging && secondsLeft > 0 && secondsLeft < totalSeconds;
  const isVisible = isRunning || alarmRinging || isPausedMidSession;
  const isExpandedView = alarmRinging || expanded;

  useEffect(() => {
    if (!isVisible) {
      setExpanded(false);
    }
  }, [isVisible]);

  // Collapse expanded island when tapping outside (except while alarm is ringing)
  useEffect(() => {
    if (!expanded || alarmRinging) return;
    const handleOutside = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setExpanded(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [expanded, alarmRinging]);

  if (!isVisible) {
    return null;
  }

  const progressRatio =
    totalSeconds > 0 ? Math.min(1, Math.max(0, secondsLeft / totalSeconds)) : 0;

  const accentHex = alarmRinging
    ? '#FB7185'
    : mode === 'focus'
    ? '#A78BFA'
    : mode === 'shortBreak'
    ? '#34D399'
    : '#38BDF8';

  const accentTextClass = alarmRinging
    ? 'text-rose-400'
    : mode === 'focus'
    ? 'text-violet-300'
    : mode === 'shortBreak'
    ? 'text-emerald-300'
    : 'text-sky-300';

  const modeLabel = getTimerModeLabelFa(mode);
  const compactRingR = 8.5;
  const compactRingC = 2 * Math.PI * compactRingR;
  const compactRingOffset = compactRingC * (1 - progressRatio);

  const expandedRingR = 17;
  const expandedRingC = 2 * Math.PI * expandedRingR;
  const expandedRingOffset = expandedRingC * (1 - progressRatio);

  return (
    <div
      ref={containerRef}
      className="fixed top-2.5 sm:top-3 left-1/2 -translate-x-1/2 z-50 pointer-events-none flex justify-center w-full px-3"
    >
      <div
        data-testid="dynamic-island-timer"
        data-state={alarmRinging ? 'alarm' : isExpandedView ? 'expanded' : 'compact'}
        className={`pointer-events-auto relative overflow-hidden bg-[#06070C] text-white select-none axis-dynamic-island-shell ${
          alarmRinging
            ? 'w-[min(356px,calc(100vw-24px))] rounded-[36px] ring-1 ring-rose-400/55 axis-island-alarm-glow axis-island-pop'
            : isExpandedView
            ? 'w-[min(344px,calc(100vw-24px))] rounded-[34px] ring-1 ring-white/15 shadow-[0_22px_50px_rgba(4,6,18,0.52),0_4px_14px_rgba(4,6,18,0.34),inset_0_1px_0.5px_rgba(255,255,255,0.18)] axis-island-morph'
            : 'w-[216px] rounded-full ring-1 ring-white/12 shadow-[0_14px_32px_rgba(4,6,18,0.44),0_2px_8px_rgba(4,6,18,0.28),inset_0_1px_0.5px_rgba(255,255,255,0.16)] axis-island-enter'
        }`}
      >
        {/* Subtle iOS OLED top glass sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-l from-transparent via-white/25 to-transparent"
        />

        {alarmRinging ? (
          /* Alarm Ringing Burst State */
          <div
            role="alertdialog"
            aria-label="پایان زمان تایمر"
            className="p-4 space-y-3.5 axis-island-fade"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full bg-rose-500/20 border border-rose-400/40 flex items-center justify-center shrink-0">
                  <BellRing className="w-5 h-5 text-rose-300 axis-alarm-bell" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-white truncate">
                    زمان تایمر به پایان رسید!
                  </div>
                  <div className="text-[11px] font-medium text-white/70 mt-0.5 truncate">
                    {modeLabel} · {formatDurationLabelFa(completedDurationSeconds || totalSeconds)}
                  </div>
                </div>
              </div>
              <span className="text-xs font-extrabold tabular-nums text-rose-300 shrink-0">
                {formatTimerClock(0)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onDismissAlarm}
                className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-rose-500 hover:bg-rose-400 text-white text-xs font-extrabold whitespace-nowrap"
              >
                <VolumeX className="w-4 h-4 shrink-0" />
                خاموش کردن آلارم
              </button>
              <button
                type="button"
                onClick={onRestartAfterAlarm}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-white/12 hover:bg-white/20 text-white text-xs font-bold whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                شروع مجدد
              </button>
            </div>
          </div>
        ) : !isExpandedView ? (
          /* Compact Dynamic Island Live Activity Pill */
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-expanded={false}
            aria-label="باز کردن کنترل داینامیک آیلند تایمر"
            className="min-h-[40px] px-3.5 py-1.5 flex items-center justify-between gap-3 w-full text-white"
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="relative w-5.5 h-5.5 flex items-center justify-center shrink-0">
                <svg className="w-5.5 h-5.5 -rotate-90" viewBox="0 0 22 22" aria-hidden="true">
                  <circle
                    cx="11"
                    cy="11"
                    r={compactRingR}
                    fill="none"
                    stroke="rgba(255,255,255,0.16)"
                    strokeWidth="2.4"
                  />
                  <circle
                    cx="11"
                    cy="11"
                    r={compactRingR}
                    fill="none"
                    stroke={accentHex}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeDasharray={compactRingC}
                    strokeDashoffset={compactRingOffset}
                    className="transition-[stroke-dashoffset] duration-300 ease-linear"
                  />
                </svg>
                <Timer className="w-2.5 h-2.5 absolute text-white/90" />
              </span>
              <span className="text-[11px] font-bold text-white/75 truncate">
                {isRunning ? modeLabel : 'تایمر متوقف'}
              </span>
            </span>

            <span
              data-testid="dynamic-island-clock"
              className={`text-sm font-extrabold tabular-nums tracking-tight shrink-0 ${accentTextClass}`}
            >
              {formatTimerClock(secondsLeft)}
            </span>
          </button>
        ) : (
          /* Expanded Interactive Dynamic Island Card */
          <div className="p-4 space-y-3.5 axis-island-fade">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative w-11 h-11 flex items-center justify-center shrink-0">
                  <svg className="w-11 h-11 -rotate-90" viewBox="0 0 42 42" aria-hidden="true">
                    <circle
                      cx="21"
                      cy="21"
                      r={expandedRingR}
                      fill="none"
                      stroke="rgba(255,255,255,0.14)"
                      strokeWidth="3.5"
                    />
                    <circle
                      cx="21"
                      cy="21"
                      r={expandedRingR}
                      fill="none"
                      stroke={accentHex}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeDasharray={expandedRingC}
                      strokeDashoffset={expandedRingOffset}
                      className="transition-[stroke-dashoffset] duration-300 ease-linear"
                    />
                  </svg>
                  <Timer className="w-4 h-4 absolute text-white" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-white truncate">{modeLabel}</div>
                  <div className="text-[11px] text-white/65 truncate mt-0.5">
                    {linkedGoalTitle
                      ? linkedGoalTitle
                      : notificationStatus === 'granted'
                      ? 'اعلان پس‌زمینه فعال'
                      : 'تایمر هوشمند AXIS'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  data-testid="dynamic-island-clock-expanded"
                  className={`text-2xl font-extrabold tabular-nums tracking-tight leading-none ${accentTextClass}`}
                >
                  {formatTimerClock(secondsLeft)}
                </span>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  aria-label="جمع کردن داینامیک آیلند"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/75"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Progress Track */}
            <div className="h-1.5 w-full rounded-full bg-white/12 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.round(progressRatio * 100)}%`,
                  backgroundColor: accentHex,
                }}
              />
            </div>

            {/* iOS Dynamic Island Action Row */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleRun}
                className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-extrabold whitespace-nowrap"
                style={{
                  backgroundColor: isRunning
                    ? 'rgba(251, 191, 36, 0.22)'
                    : 'rgba(139, 92, 246, 0.34)',
                  color: isRunning ? '#FDE68A' : '#EDE9FE',
                }}
              >
                {isRunning ? (
                  <>
                    <Pause className="w-3.5 h-3.5 shrink-0" />
                    توقف موقت
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 shrink-0" />
                    ادامه تایمر
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  onReset();
                  setExpanded(false);
                }}
                aria-label="ریست تایمر از داینامیک آیلند"
                className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-full bg-white/12 hover:bg-white/20 text-white"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              {notificationStatus === 'default' && (
                <button
                  type="button"
                  onClick={onRequestNotificationPermission}
                  aria-label="فعال‌سازی نوتیفیکیشن پس‌زمینه"
                  className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300"
                >
                  <Bell className="w-4 h-4" />
                </button>
              )}

              {showJumpToFocus && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenFocusTab();
                    setExpanded(false);
                  }}
                  className="min-h-[42px] px-3 rounded-full bg-white/12 hover:bg-white/20 text-white text-[11px] font-bold whitespace-nowrap"
                >
                  تایمر
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
