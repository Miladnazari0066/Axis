import type { TimerSettings } from '../types/finance';
import { toPersianDigits } from './format';

export type TimerMode = 'focus' | 'shortBreak' | 'longBreak';

export interface ModeDurationsSeconds {
  focus: number;
  shortBreak: number;
  longBreak: number;
}

export interface PersistedTimerRuntime {
  mode: TimerMode;
  totalSeconds: number;
  remainingSeconds: number;
  isRunning: boolean;
  endsAtMs: number | null;
  linkedGoalId: string;
}

export interface ReconciledTimerState {
  mode: TimerMode;
  totalSeconds: number;
  remainingSeconds: number;
  isRunning: boolean;
  endsAtMs: number | null;
  linkedGoalId: string;
  completedWhileClosed: boolean;
  completedDurationSeconds: number;
}

export const TIMER_DURATIONS_STORAGE_KEY = 'axis_timer_durations_v1';
export const TIMER_RUNTIME_STORAGE_KEY = 'axis_timer_runtime_v1';

export const MIN_TIMER_SECONDS = 1;
export const MAX_TIMER_MINUTES = 180;
export const MAX_TIMER_SECONDS = MAX_TIMER_MINUTES * 60 + 59;

export const QUICK_TIMER_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  seconds: number;
}> = [
  { id: '30s', label: '۳۰ ثانیه', seconds: 30 },
  { id: '1m', label: '۱ دقیقه', seconds: 60 },
  { id: '5m', label: '۵ دقیقه', seconds: 5 * 60 },
  { id: '15m', label: '۱۵ دقیقه', seconds: 15 * 60 },
  { id: '25m', label: '۲۵ دقیقه', seconds: 25 * 60 },
  { id: '45m', label: '۴۵ دقیقه', seconds: 45 * 60 },
];

export function clampTotalSeconds(totalSeconds: number): number {
  if (!Number.isFinite(totalSeconds)) return 25 * 60;
  return Math.min(MAX_TIMER_SECONDS, Math.max(MIN_TIMER_SECONDS, Math.round(totalSeconds)));
}

export function toTotalSeconds(minutes: number, seconds: number): number {
  const safeMin = Number.isFinite(minutes) ? Math.max(0, Math.min(MAX_TIMER_MINUTES, Math.floor(minutes))) : 0;
  const safeSec = Number.isFinite(seconds) ? Math.max(0, Math.min(59, Math.floor(seconds))) : 0;
  const combined = safeMin * 60 + safeSec;
  return clampTotalSeconds(combined);
}

export function splitDurationSeconds(totalSeconds: number): { minutes: number; seconds: number } {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  return {
    minutes: Math.floor(safe / 60),
    seconds: safe % 60,
  };
}

export function formatDurationLabelFa(totalSeconds: number): string {
  const { minutes, seconds } = splitDurationSeconds(totalSeconds);
  if (minutes > 0 && seconds > 0) {
    return `${toPersianDigits(minutes)} دقیقه و ${toPersianDigits(seconds)} ثانیه`;
  }
  if (minutes > 0) {
    return `${toPersianDigits(minutes)} دقیقه`;
  }
  return `${toPersianDigits(seconds)} ثانیه`;
}

export function formatEndClockFa(endsAtMs: number): string {
  try {
    const d = new Date(endsAtMs);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return toPersianDigits(`${hh}:${mm}`);
  } catch {
    return '';
  }
}

export function getTimerModeLabelFa(mode: TimerMode): string {
  if (mode === 'focus') return 'تمرکز عمیق';
  if (mode === 'shortBreak') return 'استراحت کوتاه';
  return 'استراحت بلند';
}

export function computeRemainingSeconds(endsAtMs: number, nowMs: number = Date.now()): number {
  const diffMs = endsAtMs - nowMs;
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 1000);
}

export function defaultDurationsFromSettings(settings: TimerSettings): ModeDurationsSeconds {
  return {
    focus: clampTotalSeconds((settings.focusMinutes || 25) * 60),
    shortBreak: clampTotalSeconds((settings.shortBreakMinutes || 5) * 60),
    longBreak: clampTotalSeconds((settings.longBreakMinutes || 15) * 60),
  };
}

export function parseModeDurations(
  raw: string | null,
  fallbackSettings: TimerSettings
): ModeDurationsSeconds {
  const fallback = defaultDurationsFromSettings(fallbackSettings);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<ModeDurationsSeconds> | null;
    if (!parsed || typeof parsed !== 'object') return fallback;
    return {
      focus:
        typeof parsed.focus === 'number' && parsed.focus >= MIN_TIMER_SECONDS
          ? clampTotalSeconds(parsed.focus)
          : fallback.focus,
      shortBreak:
        typeof parsed.shortBreak === 'number' && parsed.shortBreak >= MIN_TIMER_SECONDS
          ? clampTotalSeconds(parsed.shortBreak)
          : fallback.shortBreak,
      longBreak:
        typeof parsed.longBreak === 'number' && parsed.longBreak >= MIN_TIMER_SECONDS
          ? clampTotalSeconds(parsed.longBreak)
          : fallback.longBreak,
    };
  } catch {
    return fallback;
  }
}

export function loadModeDurations(fallbackSettings: TimerSettings): ModeDurationsSeconds {
  if (typeof window === 'undefined') return defaultDurationsFromSettings(fallbackSettings);
  try {
    return parseModeDurations(window.localStorage.getItem(TIMER_DURATIONS_STORAGE_KEY), fallbackSettings);
  } catch {
    return defaultDurationsFromSettings(fallbackSettings);
  }
}

export function saveModeDurations(durations: ModeDurationsSeconds): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TIMER_DURATIONS_STORAGE_KEY, JSON.stringify(durations));
  } catch {
    // Ignore storage errors
  }
}

function isValidMode(value: unknown): value is TimerMode {
  return value === 'focus' || value === 'shortBreak' || value === 'longBreak';
}

export function parseTimerRuntime(raw: string | null): PersistedTimerRuntime | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedTimerRuntime> | null;
    if (!parsed || typeof parsed !== 'object' || !isValidMode(parsed.mode)) {
      return null;
    }
    const totalSeconds =
      typeof parsed.totalSeconds === 'number' && parsed.totalSeconds >= MIN_TIMER_SECONDS
        ? clampTotalSeconds(parsed.totalSeconds)
        : 25 * 60;
    const remainingSeconds =
      typeof parsed.remainingSeconds === 'number' && parsed.remainingSeconds >= 0
        ? Math.min(totalSeconds, Math.floor(parsed.remainingSeconds))
        : totalSeconds;
    const isRunning = Boolean(parsed.isRunning);
    const endsAtMs =
      typeof parsed.endsAtMs === 'number' && Number.isFinite(parsed.endsAtMs)
        ? parsed.endsAtMs
        : null;
    const linkedGoalId = typeof parsed.linkedGoalId === 'string' ? parsed.linkedGoalId : '';

    return {
      mode: parsed.mode,
      totalSeconds,
      remainingSeconds,
      isRunning,
      endsAtMs,
      linkedGoalId,
    };
  } catch {
    return null;
  }
}

export function reconcileTimerRuntime(
  persisted: PersistedTimerRuntime | null,
  durations: ModeDurationsSeconds,
  nowMs: number = Date.now()
): ReconciledTimerState {
  if (!persisted) {
    return {
      mode: 'focus',
      totalSeconds: durations.focus,
      remainingSeconds: durations.focus,
      isRunning: false,
      endsAtMs: null,
      linkedGoalId: '',
      completedWhileClosed: false,
      completedDurationSeconds: 0,
    };
  }

  if (persisted.isRunning && persisted.endsAtMs !== null) {
    const remaining = computeRemainingSeconds(persisted.endsAtMs, nowMs);
    if (remaining <= 0) {
      return {
        mode: persisted.mode,
        totalSeconds: persisted.totalSeconds,
        remainingSeconds: 0,
        isRunning: false,
        endsAtMs: null,
        linkedGoalId: persisted.linkedGoalId,
        completedWhileClosed: true,
        completedDurationSeconds: persisted.totalSeconds,
      };
    }

    return {
      mode: persisted.mode,
      totalSeconds: persisted.totalSeconds,
      remainingSeconds: remaining,
      isRunning: true,
      endsAtMs: persisted.endsAtMs,
      linkedGoalId: persisted.linkedGoalId,
      completedWhileClosed: false,
      completedDurationSeconds: 0,
    };
  }

  return {
    mode: persisted.mode,
    totalSeconds: persisted.totalSeconds,
    remainingSeconds: persisted.remainingSeconds,
    isRunning: false,
    endsAtMs: null,
    linkedGoalId: persisted.linkedGoalId,
    completedWhileClosed: false,
    completedDurationSeconds: 0,
  };
}

export function loadReconciledTimerRuntime(
  durations: ModeDurationsSeconds,
  nowMs: number = Date.now()
): ReconciledTimerState {
  if (typeof window === 'undefined') {
    return reconcileTimerRuntime(null, durations, nowMs);
  }
  try {
    const raw = window.localStorage.getItem(TIMER_RUNTIME_STORAGE_KEY);
    return reconcileTimerRuntime(parseTimerRuntime(raw), durations, nowMs);
  } catch {
    return reconcileTimerRuntime(null, durations, nowMs);
  }
}

export function saveTimerRuntime(runtime: PersistedTimerRuntime): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TIMER_RUNTIME_STORAGE_KEY, JSON.stringify(runtime));
  } catch {
    // Ignore storage errors
  }
}
