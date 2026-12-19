import { triggerTelegramHaptic } from './telegram';

export type TactileStyle = 'light' | 'medium' | 'selection';

export interface TactilePreferences {
  hapticEnabled: boolean;
  soundEnabled: boolean;
}

export interface TactileElementDescriptor {
  className?: string;
  tagName?: string;
  type?: string | null;
  role?: string | null;
  ariaPressed?: string | null;
  ariaCurrent?: string | null;
  dataTactile?: string | null;
  inNav?: boolean;
}

export const TACTILE_STORAGE_KEY = 'axis_tactile_prefs_v1';

export const DEFAULT_TACTILE_PREFERENCES: TactilePreferences = {
  hapticEnabled: true,
  soundEnabled: true,
};

export const TACTILE_VIBRATION_MS: Record<TactileStyle, number> = {
  selection: 8,
  light: 10,
  medium: 14,
};

const DEFAULT_MIN_GAP_MS = 45;

let sharedAudioCtx: AudioContext | null = null;
let sharedNoiseBuffer: AudioBuffer | null = null;
let cachedPrefs: TactilePreferences | null = null;
let lastGlobalTriggerMs = 0;

export function parseTactilePreferences(raw: string | null): TactilePreferences {
  if (!raw) return { ...DEFAULT_TACTILE_PREFERENCES };
  try {
    const parsed = JSON.parse(raw) as Partial<TactilePreferences> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_TACTILE_PREFERENCES };
    }
    return {
      hapticEnabled:
        typeof parsed.hapticEnabled === 'boolean'
          ? parsed.hapticEnabled
          : DEFAULT_TACTILE_PREFERENCES.hapticEnabled,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_TACTILE_PREFERENCES.soundEnabled,
    };
  } catch {
    return { ...DEFAULT_TACTILE_PREFERENCES };
  }
}

export function loadTactilePreferences(): TactilePreferences {
  if (cachedPrefs) return { ...cachedPrefs };
  if (typeof window === 'undefined') return { ...DEFAULT_TACTILE_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(TACTILE_STORAGE_KEY);
    cachedPrefs = parseTactilePreferences(raw);
    return { ...cachedPrefs };
  } catch {
    return { ...DEFAULT_TACTILE_PREFERENCES };
  }
}

export function saveTactilePreferences(prefs: TactilePreferences): void {
  cachedPrefs = {
    hapticEnabled: Boolean(prefs.hapticEnabled),
    soundEnabled: Boolean(prefs.soundEnabled),
  };
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TACTILE_STORAGE_KEY, JSON.stringify(cachedPrefs));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function shouldTriggerTactile(
  nowMs: number,
  lastTriggerMs: number,
  minGapMs = DEFAULT_MIN_GAP_MS
): boolean {
  return nowMs - lastTriggerMs >= minGapMs;
}

export function classifyButtonTactileStyle(descriptor: TactileElementDescriptor): TactileStyle {
  const explicit = descriptor.dataTactile?.trim().toLowerCase();
  if (explicit === 'light' || explicit === 'medium' || explicit === 'selection') {
    return explicit;
  }

  const cls = typeof descriptor.className === 'string' ? descriptor.className : '';
  if (
    descriptor.type === 'submit' ||
    cls.includes('clay-btn-violet') ||
    cls.includes('clay-btn-emerald') ||
    cls.includes('clay-btn-rose') ||
    cls.includes('clay-btn-white')
  ) {
    return 'medium';
  }

  if (
    descriptor.inNav ||
    descriptor.role === 'tab' ||
    descriptor.ariaPressed !== null && descriptor.ariaPressed !== undefined ||
    descriptor.ariaCurrent !== null && descriptor.ariaCurrent !== undefined
  ) {
    return 'selection';
  }

  return 'light';
}

export function findInteractiveButtonTarget(target: EventTarget | null): HTMLElement | null {
  if (!target || typeof (target as Element).closest !== 'function') return null;
  const el = (target as Element).closest(
    'button, [role="button"], input[type="button"], input[type="submit"]'
  );
  if (!el || !(el instanceof HTMLElement)) return null;
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
    return null;
  }
  if (el.getAttribute('data-no-tactile') === 'true') {
    return null;
  }
  return el;
}

export interface HapticAdapters {
  telegramHaptic?: (style: TactileStyle) => boolean;
  vibrate?: (pattern: number) => boolean | void;
}

export function triggerHaptic(
  style: TactileStyle = 'light',
  enabled = true,
  adapters?: HapticAdapters
): 'telegram' | 'vibrate' | 'none' {
  if (!enabled) return 'none';

  const runTelegram = adapters?.telegramHaptic ?? triggerTelegramHaptic;
  if (runTelegram(style)) {
    return 'telegram';
  }

  const duration = TACTILE_VIBRATION_MS[style];
  const runVibrate =
    adapters?.vibrate ??
    (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
      ? (ms: number) => navigator.vibrate(ms)
      : undefined);

  if (runVibrate) {
    try {
      runVibrate(duration);
      return 'vibrate';
    } catch {
      return 'none';
    }
  }

  return 'none';
}

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {
      // Ignore autoplay blocks prior to gesture unlock
    });
  }
  return sharedAudioCtx;
}

function getOrCreateClickNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (sharedNoiseBuffer && sharedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return sharedNoiseBuffer;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.008)); // 8ms crisp micro-transient
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    const decay = Math.pow(1 - i / length, 2.6);
    channel[i] = (Math.random() * 2 - 1) * decay;
  }
  sharedNoiseBuffer = buffer;
  return buffer;
}

/**
 * Synthesizes a subtle, organic mechanical micro-click (~18ms) using Web Audio API:
 * - Short bandpass-filtered noise snap for tactile switch contact
 * - Gentle low-mid pitched body thud for physical button depth
 */
export function playTactileClickSound(style: TactileStyle = 'light', enabled = true): boolean {
  if (!enabled) return false;
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return false;

    const now = ctx.currentTime;

    // 1. Crisp micro-transient contact click
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = getOrCreateClickNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(
      style === 'medium' ? 2300 : style === 'selection' ? 3200 : 2750,
      now
    );
    filter.Q.setValueAtTime(1.8, now);

    const noiseGain = ctx.createGain();
    const snapPeak = style === 'medium' ? 0.055 : style === 'selection' ? 0.032 : 0.042;
    noiseGain.gain.setValueAtTime(snapPeak, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.009);

    noiseSource.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noiseSource.start(now);
    noiseSource.stop(now + 0.01);

    // 2. Soft physical keycap body thud
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';

    const startFreq = style === 'medium' ? 240 : style === 'selection' ? 360 : 290;
    const endFreq = style === 'medium' ? 88 : style === 'selection' ? 165 : 118;
    const bodyPeak = style === 'medium' ? 0.068 : style === 'selection' ? 0.038 : 0.052;
    const bodyDuration = style === 'medium' ? 0.022 : style === 'selection' ? 0.014 : 0.018;

    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + bodyDuration);

    oscGain.gain.setValueAtTime(bodyPeak, now);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + bodyDuration);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + bodyDuration + 0.002);

    return true;
  } catch {
    return false;
  }
}

export function triggerTactileFeedback(
  style: TactileStyle = 'light',
  prefsOverride?: TactilePreferences,
  adapters?: HapticAdapters & { playSound?: (style: TactileStyle, enabled: boolean) => boolean }
): { haptic: 'telegram' | 'vibrate' | 'none'; sound: boolean } {
  const prefs = prefsOverride ?? loadTactilePreferences();
  const haptic = triggerHaptic(style, prefs.hapticEnabled, adapters);
  const soundFn = adapters?.playSound ?? playTactileClickSound;
  const sound = soundFn(style, prefs.soundEnabled);
  return { haptic, sound };
}

function describeElement(el: HTMLElement): TactileElementDescriptor {
  return {
    className: typeof el.className === 'string' ? el.className : '',
    tagName: el.tagName,
    type: el.getAttribute('type'),
    role: el.getAttribute('role'),
    ariaPressed: el.getAttribute('aria-pressed'),
    ariaCurrent: el.getAttribute('aria-current'),
    dataTactile: el.getAttribute('data-tactile'),
    inNav: Boolean(el.closest('nav')),
  };
}

export function installGlobalTactileFeedback(
  getPreferences: () => TactilePreferences = loadTactilePreferences
): () => void {
  if (typeof document === 'undefined') {
    return () => {};
  }

  const fireForElement = (el: HTMLElement) => {
    const now = Date.now();
    if (!shouldTriggerTactile(now, lastGlobalTriggerMs)) return;
    lastGlobalTriggerMs = now;
    const style = classifyButtonTactileStyle(describeElement(el));
    triggerTactileFeedback(style, getPreferences());
  };

  const handlePointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const button = findInteractiveButtonTarget(event.target);
    if (!button) return;
    fireForElement(button);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.repeat) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const button = findInteractiveButtonTarget(event.target);
    if (!button) return;
    fireForElement(button);
  };

  document.addEventListener('pointerdown', handlePointerDown, { capture: true, passive: true });
  document.addEventListener('keydown', handleKeyDown, { capture: true, passive: true });

  return () => {
    document.removeEventListener('pointerdown', handlePointerDown, { capture: true });
    document.removeEventListener('keydown', handleKeyDown, { capture: true });
  };
}
