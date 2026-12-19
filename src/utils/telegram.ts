import type { ThemeMode } from '../types/finance';

interface TelegramHapticFeedback {
  impactOccurred?: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
  notificationOccurred?: (type: 'error' | 'success' | 'warning') => void;
  selectionChanged?: () => void;
}

interface TelegramWebAppInstance {
  ready?: () => void;
  expand?: () => void;
  isVersionAtLeast?: (version: string) => boolean;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  colorScheme?: 'light' | 'dark';
  initData?: string;
  HapticFeedback?: TelegramHapticFeedback;
  Serverless?: {
    call: <TInput = Record<string, unknown>, TResult = unknown>(
      endpoint: string,
      input: TInput,
      callback: (
        err: {
          message?: string;
          type?: string;
          parameters?: Record<string, unknown>;
        } | null,
        result?: TResult
      ) => void
    ) => void;
  };
}

function getTelegramWebApp(): TelegramWebAppInstance | null {
  if (typeof window === 'undefined') return null;
  const tg = (window as unknown as { Telegram?: { WebApp?: TelegramWebAppInstance } }).Telegram;
  return tg?.WebApp ?? null;
}

export function isTelegramServerlessAvailable(): boolean {
  const tg = getTelegramWebApp();
  return Boolean(tg && tg.Serverless && typeof tg.Serverless.call === 'function');
}

export function getTelegramInitData(): string {
  const tg = getTelegramWebApp();
  return typeof tg?.initData === 'string' ? tg.initData.trim() : '';
}

export function triggerTelegramHaptic(style: 'light' | 'medium' | 'selection' = 'light'): boolean {
  const tg = getTelegramWebApp();
  const haptic = tg?.HapticFeedback;
  if (!haptic) return false;
  try {
    if (tg?.isVersionAtLeast && !tg.isVersionAtLeast('6.1')) {
      return false;
    }
    if (style === 'selection' && typeof haptic.selectionChanged === 'function') {
      haptic.selectionChanged();
      return true;
    }
    if (typeof haptic.impactOccurred === 'function') {
      haptic.impactOccurred(style === 'medium' ? 'medium' : 'light');
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export const THEME_SURFACE_COLORS: Record<ThemeMode, string> = {
  light: '#EFF1FA',
  dark: '#13172B',
};

export function initTelegramMiniApp(): void {
  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    tg.ready?.();
    tg.expand?.();
  } catch {
    // Ignore outside Telegram client
  }
}

export function syncMiniAppThemeChrome(theme: ThemeMode): void {
  const color = THEME_SURFACE_COLORS[theme];

  if (typeof document !== 'undefined') {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', color);
  }

  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    if (!tg.isVersionAtLeast || tg.isVersionAtLeast('6.1')) {
      tg.setHeaderColor?.(color);
      tg.setBackgroundColor?.(color);
    }
    if (!tg.isVersionAtLeast || tg.isVersionAtLeast('7.10')) {
      tg.setBottomBarColor?.(color);
    }
  } catch {
    // Some older Telegram clients may not support all color methods
  }
}
