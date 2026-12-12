const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

const PERSIAN_TO_LATIN_MAP: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

export function toPersianDigits(input: string | number): string {
  return String(input).replace(/\d/g, (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit);
}

export function normalizeDigits(input: string): string {
  return input.replace(/[۰-۹٠-٩]/g, (ch) => PERSIAN_TO_LATIN_MAP[ch] ?? ch);
}

export function parseNumericInput(input: string): number {
  const normalized = normalizeDigits(input).replace(/[,٬،\s]/g, '');
  if (!normalized || !/^\d+(\.\d+)?$/.test(normalized)) {
    return NaN;
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : NaN;
}

export function formatNumberFa(value: number): string {
  const rounded = Math.round(value);
  return new Intl.NumberFormat('fa-IR').format(rounded);
}

export function formatToman(value: number, options?: { compact?: boolean; signed?: boolean }): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '−' : options?.signed && value > 0 ? '+' : '';
  const wrapSigned = (numStr: string) => (sign ? `\u2066${sign}${numStr}\u2069` : numStr);

  if (options?.compact) {
    if (abs >= 1_000_000_000) {
      const num = (abs / 1_000_000_000).toFixed(1).replace(/\.0$/, '');
      return `${wrapSigned(toPersianDigits(num))} میلیارد`;
    }
    if (abs >= 1_000_000) {
      const num = (abs / 1_000_000).toFixed(1).replace(/\.0$/, '');
      return `${wrapSigned(toPersianDigits(num))} میلیون`;
    }
    if (abs >= 1_000) {
      const num = Math.round(abs / 1_000);
      return `${wrapSigned(toPersianDigits(num))} هزار`;
    }
    return `${wrapSigned(formatNumberFa(abs))}`;
  }

  return `${wrapSigned(formatNumberFa(abs))} تومان`;
}

export function getTodayIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getMonthKey(dateIso: string): string {
  return dateIso.slice(0, 7);
}

export function formatJalaliDate(dateIso: string): string {
  if (!dateIso) return '';
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return dateIso;
  const date = new Date(y, m - 1, d, 12, 0, 0);
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return toPersianDigits(dateIso);
  }
}

export function formatJalaliShortDate(dateIso: string): string {
  if (!dateIso) return '';
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return dateIso;
  const date = new Date(y, m - 1, d, 12, 0, 0);
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      day: 'numeric',
      month: 'short',
    }).format(date);
  } catch {
    return toPersianDigits(dateIso);
  }
}

export function getJalaliMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const date = new Date(y, m - 1, 15, 12, 0, 0);
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      month: 'long',
    }).format(date);
  } catch {
    return toPersianDigits(monthKey);
  }
}

export function formatTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return toPersianDigits(`${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`);
}
