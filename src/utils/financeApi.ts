import type { AppData } from '../types/finance';
import { getTelegramInitData } from './telegram';

type FinanceApiResponse = {
  ok?: boolean;
  data?: unknown;
  error?: string | { code?: string; message?: string; details?: string; hint?: string };
  message?: string;
};

function getEndpoint(): string {
  const baseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
  if (!baseUrl) throw new Error('آدرس Supabase تنظیم نشده است.');
  return `${baseUrl.replace(/\/$/, '')}/functions/v1/finance-api`;
}

async function request(action: 'load' | 'save', data?: Record<string, unknown>): Promise<FinanceApiResponse> {
  const initData = getTelegramInitData();
  if (!initData) {
    throw new Error('اطلاعات احراز هویت تلگرام در دسترس نیست. مینی‌اپ را از داخل تلگرام باز کنید.');
  }

  const response = await fetch(getEndpoint(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-telegram-init-data': initData,
    },
    body: JSON.stringify(data ? { action, data } : { action }),
  });

  const result = (await response.json().catch(() => ({}))) as FinanceApiResponse;
  if (!response.ok || result.ok === false) {
    const nestedError = typeof result.error === 'object' && result.error !== null ? result.error : undefined;
    const errorMessage = result.message || nestedError?.message || (typeof result.error === 'string' ? result.error : undefined) || `خطای ارتباط با سرور (${response.status})`;
    const diagnostic = nestedError?.details || nestedError?.hint;
    throw new Error(diagnostic ? `${errorMessage} (${diagnostic})` : errorMessage);
  }
  return result;
}

export async function loadFinanceSnapshot(): Promise<AppData> {
  const result = await request('load');
  if (!result.data || typeof result.data !== 'object') {
    throw new Error('پاسخ سرور برای اطلاعات مالی معتبر نیست.');
  }
  return result.data as AppData;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

const ID_MAP_STORAGE_KEY = 'axis_finance_uuid_map_v1';

function createIdMap(items: Array<{ id: string }>, namespace: string): Map<string, string> {
  let stored: Record<string, string> = {};
  try {
    const raw = localStorage.getItem(ID_MAP_STORAGE_KEY);
    if (raw) stored = JSON.parse(raw) as Record<string, string>;
  } catch {
    stored = {};
  }

  const ids = new Map<string, string>();
  for (const item of items) {
    const key = `${namespace}:${item.id}`;
    if (!ids.has(item.id)) {
      const existing = stored[key];
      const stableId = isUuid(item.id) ? item.id : (existing && isUuid(existing) ? existing : crypto.randomUUID());
      ids.set(item.id, stableId);
      stored[key] = stableId;
    }
  }

  try {
    localStorage.setItem(ID_MAP_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // The API save still proceeds; callers should surface storage failures separately if needed.
  }
  return ids;
}

export async function saveFinanceSnapshot(data: AppData): Promise<void> {
  const installmentIds = createIdMap(data.installments, 'installment');
  const transactionIds = createIdMap(data.transactions, 'transaction');
  const savingsIds = createIdMap(data.savings, 'saving');
  const goalIds = createIdMap(data.goals, 'goal');
  const milestoneIds = createIdMap(data.goals.flatMap((goal) => goal.milestones), 'milestone');
  const focusIds = createIdMap(data.focusSessions, 'focus');

  const snapshot = {
    transactions: data.transactions.map((item) => ({
      id: transactionIds.get(item.id),
      type: item.type,
      category: item.category,
      amount: Math.round(item.amount),
      transaction_date: item.date,
      description: item.description,
      installment_id: item.installmentId ? installmentIds.get(item.installmentId) ?? null : null,
    })),
    installments: data.installments.map((item) => ({
      id: installmentIds.get(item.id),
      title: item.title,
      amount: Math.round(item.amount),
      total_count: item.totalCount,
      paid_count: item.paidCount,
      due_day: item.dueDay,
      last_paid_month: item.lastPaidMonth ?? null,
    })),
    savings: data.savings.map((item) => ({
      id: savingsIds.get(item.id),
      title: item.title,
      target_amount: Math.round(item.targetAmount),
      current_amount: Math.round(item.currentAmount),
      color: item.color,
      icon: item.icon,
    })),
    goals: data.goals.map((goal) => ({
      id: goalIds.get(goal.id),
      title: goal.title,
      horizon: goal.horizon,
      target_date: goal.targetDate ?? null,
      milestones: goal.milestones.map((milestone) => ({
        id: milestoneIds.get(milestone.id),
        title: milestone.title,
        completed: milestone.completed,
      })),
    })),
    focusSessions: data.focusSessions.map((item) => ({
      id: focusIds.get(item.id),
      session_date: item.date,
      minutes: item.minutes,
      goal_id: item.goalId ? goalIds.get(item.goalId) ?? null : null,
      completed_at: item.completedAt,
    })),
    theme: data.theme,
    timerSettings: data.timerSettings,
  };

  await request('save', snapshot);
}
