import { formatTimerClock } from './format';
import { triggerHaptic } from './tactileFeedback';
import {
  formatDurationLabelFa,
  formatEndClockFa,
  getTimerModeLabelFa,
  type TimerMode,
} from './timerEngine';

export type NotificationStatus = 'granted' | 'denied' | 'default' | 'unsupported';

let alarmAudioCtx: AudioContext | null = null;
let alarmLoopIntervalId: number | null = null;
let alarmStopTimeoutId: number | null = null;
let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let activeFallbackNotification: Notification | null = null;
let wakeLockSentinel: { release: () => Promise<void> } | null = null;
const DEFAULT_DOCUMENT_TITLE = 'AXIS — مدیریت مالی، تمرکز و اهداف';

function getOrCreateAlarmAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!alarmAudioCtx) {
    alarmAudioCtx = new AudioCtx();
  }
  if (alarmAudioCtx.state === 'suspended') {
    void alarmAudioCtx.resume().catch(() => {
      // Autoplay restriction before gesture
    });
  }
  return alarmAudioCtx;
}

/**
 * Unlocks Web Audio on the user's Start button tap so the completion alarm can play reliably
 * even after long countdowns on iOS Safari and mobile browsers.
 */
export function unlockTimerAlarmAudio(): void {
  try {
    const ctx = getOrCreateAlarmAudioContext();
    if (!ctx) return;
    const silentBuffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    const src = ctx.createBufferSource();
    src.buffer = silentBuffer;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // Ignore audio unlock errors
  }
}

function playAlarmPhrase(): void {
  try {
    const ctx = getOrCreateAlarmAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Crisp iPhone-inspired harmonic radar/chime motif (4 ascending bell notes)
    const notes = [
      { freq: 880, offset: 0, dur: 0.14 },
      { freq: 1108.73, offset: 0.15, dur: 0.14 },
      { freq: 1318.51, offset: 0.3, dur: 0.18 },
      { freq: 1760, offset: 0.5, dur: 0.34 },
    ];

    for (const note of notes) {
      const start = now + note.offset;
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      overtone.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, start);
      overtone.frequency.setValueAtTime(note.freq * 2, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + note.dur);

      const overtoneGain = ctx.createGain();
      overtoneGain.gain.setValueAtTime(0.035, start);
      overtoneGain.gain.exponentialRampToValueAtTime(0.0001, start + note.dur * 0.75);

      osc.connect(gain);
      overtone.connect(overtoneGain);
      overtoneGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      overtone.start(start);
      osc.stop(start + note.dur + 0.02);
      overtone.stop(start + note.dur + 0.02);
    }
  } catch {
    // Audio playback blocked
  }

  // Rhythmic haptic burst paired with the alarm sound
  triggerHaptic('medium', true);
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([200, 90, 200, 90, 300]);
    } catch {
      // Ignore vibration errors
    }
  }
}

export function startTimerAlarm(maxDurationMs = 30_000, onAutoStop?: () => void): void {
  stopTimerAlarm();
  playAlarmPhrase();
  if (typeof window === 'undefined') return;

  alarmLoopIntervalId = window.setInterval(() => {
    playAlarmPhrase();
  }, 1650);

  alarmStopTimeoutId = window.setTimeout(() => {
    stopTimerAlarm();
    onAutoStop?.();
  }, maxDurationMs);
}

export function stopTimerAlarm(): void {
  if (typeof window !== 'undefined') {
    if (alarmLoopIntervalId !== null) {
      window.clearInterval(alarmLoopIntervalId);
      alarmLoopIntervalId = null;
    }
    if (alarmStopTimeoutId !== null) {
      window.clearTimeout(alarmStopTimeoutId);
      alarmStopTimeoutId = null;
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(0);
    } catch {
      // Ignore
    }
  }
}

export function getNotificationPermissionStatus(): NotificationStatus {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission as NotificationStatus;
}

export async function registerTimerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/timer-sw.js', { scope: '/' })
      .then(async (reg) => {
        try {
          await navigator.serviceWorker.ready;
        } catch {
          // Ignore
        }
        return reg;
      })
      .catch(() => null);
  }
  return swRegistrationPromise;
}

export async function requestTimerNotificationPermission(): Promise<NotificationStatus> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  void registerTimerServiceWorker();
  if (window.Notification.permission === 'granted') {
    return 'granted';
  }
  if (window.Notification.permission === 'denied') {
    return 'denied';
  }
  try {
    const result = await window.Notification.requestPermission();
    return result as NotificationStatus;
  } catch {
    return 'denied';
  }
}

async function postToTimerWorker(payload: Record<string, unknown>): Promise<boolean> {
  const reg = await registerTimerServiceWorker();
  const worker = reg?.active || reg?.waiting || reg?.installing || navigator.serviceWorker?.controller;
  if (!worker) return false;
  try {
    worker.postMessage(payload);
    return true;
  } catch {
    return false;
  }
}

export async function showActiveTimerNotification(
  mode: TimerMode,
  secondsLeft: number,
  endsAtMs: number
): Promise<void> {
  if (getNotificationPermissionStatus() !== 'granted') return;

  const modeLabel = getTimerModeLabelFa(mode);
  const title = `تایمر ${modeLabel} فعال است · ${formatTimerClock(secondsLeft)}`;
  const endClock = formatEndClockFa(endsAtMs);
  const body = endClock
    ? `زمان باقی‌مانده در حال شمارش است. پایان در ساعت ${endClock}.`
    : 'تایمر AXIS در پس‌زمینه فعال است.';

  const sentToSw = await postToTimerWorker({
    type: 'SHOW_ACTIVE_TIMER',
    title,
    body,
  });

  if (!sentToSw) {
    try {
      activeFallbackNotification?.close();
      activeFallbackNotification = new window.Notification(title, {
        body,
        tag: 'axis-active-timer',
        silent: true,
      });
      activeFallbackNotification.onclick = () => {
        window.focus();
      };
    } catch {
      // Ignore notification construction failure in restricted WebViews
    }
  }
}

export async function scheduleBackgroundCompletionNotification(
  mode: TimerMode,
  totalDurationSeconds: number,
  endsAtMs: number
): Promise<void> {
  if (getNotificationPermissionStatus() !== 'granted') return;
  const delayMs = Math.max(0, endsAtMs - Date.now());
  const modeLabel = getTimerModeLabelFa(mode);
  await postToTimerWorker({
    type: 'SCHEDULE_TIMER_COMPLETE',
    delayMs,
    title: '⏰ زمان تایمر AXIS تمام شد!',
    body: `${modeLabel} (${formatDurationLabelFa(totalDurationSeconds)}) به پایان رسید.`,
  });
}

export async function showTimerCompleteNotification(
  mode: TimerMode,
  totalDurationSeconds: number
): Promise<void> {
  if (getNotificationPermissionStatus() !== 'granted') return;

  const modeLabel = getTimerModeLabelFa(mode);
  const title = '⏰ زمان تایمر AXIS تمام شد!';
  const body = `${modeLabel} (${formatDurationLabelFa(totalDurationSeconds)}) با موفقیت به پایان رسید.`;

  try {
    activeFallbackNotification?.close();
    activeFallbackNotification = null;
  } catch {
    // Ignore
  }

  const sentToSw = await postToTimerWorker({
    type: 'SHOW_TIMER_COMPLETE',
    title,
    body,
  });

  if (!sentToSw) {
    try {
      const notif = new window.Notification(title, {
        body,
        tag: 'axis-timer-complete',
        requireInteraction: true,
      });
      notif.onclick = () => {
        window.focus();
        notif.close();
      };
    } catch {
      // Ignore
    }
  }
}

export async function clearActiveTimerNotifications(): Promise<void> {
  try {
    activeFallbackNotification?.close();
    activeFallbackNotification = null;
  } catch {
    // Ignore
  }
  await postToTimerWorker({ type: 'CLEAR_TIMER_NOTIFICATIONS' });
}

export function syncDocumentTimerTitle(
  isRunning: boolean,
  alarmRinging: boolean,
  secondsLeft: number,
  mode: TimerMode
): void {
  if (typeof document === 'undefined') return;
  if (alarmRinging) {
    document.title = '⏰ زمان تایمر تمام شد! — AXIS';
    return;
  }
  if (isRunning) {
    document.title = `⏱ ${formatTimerClock(secondsLeft)} (${getTimerModeLabelFa(mode)}) — AXIS`;
    return;
  }
  document.title = DEFAULT_DOCUMENT_TITLE;
}

export async function acquireTimerWakeLock(): Promise<void> {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
  };
  if (!nav.wakeLock || wakeLockSentinel) return;
  try {
    wakeLockSentinel = await nav.wakeLock.request('screen');
  } catch {
    wakeLockSentinel = null;
  }
}

export async function releaseTimerWakeLock(): Promise<void> {
  if (!wakeLockSentinel) return;
  try {
    await wakeLockSentinel.release();
  } catch {
    // Ignore
  } finally {
    wakeLockSentinel = null;
  }
}
