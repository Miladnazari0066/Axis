import { CATEGORY_MAP } from '../data/categories';
import type {
  AppData,
  CategoryId,
  FocusSession,
  Goal,
  Installment,
  SavingsVault,
  Transaction,
} from '../types/finance';
import { getJalaliMonthLabel, getMonthKey, getTodayIso, toPersianDigits } from './format';
import { getJalaliMonthLength, getJalaliParts } from './jalali';

export interface DashboardKpis {
  totalBalance: number;
  monthlyIncome: number;
  monthlyExpense: number;
  remainingInstallmentsThisMonth: number;
  totalSavings: number;
}

export interface MonthlyComparisonItem {
  monthKey: string;
  label: string;
  income: number;
  expense: number;
}

export interface CategoryBreakdownItem {
  category: CategoryId;
  label: string;
  color: string;
  amount: number;
  percentage: number;
}

export type InstallmentUrgency = 'completed' | 'paid' | 'overdue' | 'due_soon' | 'upcoming';

export interface InstallmentStatus {
  isCompleted: boolean;
  isPaidThisMonth: boolean;
  remainingCount: number;
  remainingAmount: number;
  progressPercent: number;
  daysUntilDue: number;
  urgency: InstallmentUrgency;
}

export function computeDashboardKpis(
  transactions: Transaction[],
  installments: Installment[],
  savings: SavingsVault[],
  now: Date = new Date()
): DashboardKpis {
  const currentMonth = getMonthKey(getTodayIso(now));

  let totalBalance = 0;
  let monthlyIncome = 0;
  let monthlyExpense = 0;

  for (const tx of transactions) {
    if (tx.type === 'income') {
      totalBalance += tx.amount;
      if (getMonthKey(tx.date) === currentMonth) {
        monthlyIncome += tx.amount;
      }
    } else {
      totalBalance -= tx.amount;
      if (getMonthKey(tx.date) === currentMonth) {
        monthlyExpense += tx.amount;
      }
    }
  }

  let remainingInstallmentsThisMonth = 0;
  for (const inst of installments) {
    const status = getInstallmentStatus(inst, now);
    if (!status.isCompleted && !status.isPaidThisMonth) {
      remainingInstallmentsThisMonth += inst.amount;
    }
  }

  const totalSavings = savings.reduce((sum, vault) => sum + vault.currentAmount, 0);

  return {
    totalBalance,
    monthlyIncome,
    monthlyExpense,
    remainingInstallmentsThisMonth,
    totalSavings,
  };
}

export function computeMonthlyComparison(
  transactions: Transaction[],
  monthsCount: number = 6,
  now: Date = new Date()
): MonthlyComparisonItem[] {
  const buckets: MonthlyComparisonItem[] = [];
  const bucketMap = new Map<string, MonthlyComparisonItem>();

  for (let i = monthsCount - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 15);
    const monthKey = getMonthKey(getTodayIso(d));
    const item: MonthlyComparisonItem = {
      monthKey,
      label: getJalaliMonthLabel(monthKey),
      income: 0,
      expense: 0,
    };
    buckets.push(item);
    bucketMap.set(monthKey, item);
  }

  for (const tx of transactions) {
    const key = getMonthKey(tx.date);
    const bucket = bucketMap.get(key);
    if (!bucket) continue;
    if (tx.type === 'income') {
      bucket.income += tx.amount;
    } else {
      bucket.expense += tx.amount;
    }
  }

  return buckets;
}

export function computeCategoryBreakdown(
  transactions: Transaction[],
  monthKey: string
): CategoryBreakdownItem[] {
  const totals = new Map<CategoryId, number>();
  let grandTotal = 0;

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    if (getMonthKey(tx.date) !== monthKey) continue;
    totals.set(tx.category, (totals.get(tx.category) ?? 0) + tx.amount);
    grandTotal += tx.amount;
  }

  if (grandTotal === 0) return [];

  const result: CategoryBreakdownItem[] = [];
  for (const [category, amount] of totals.entries()) {
    const meta = CATEGORY_MAP[category] ?? CATEGORY_MAP.other;
    result.push({
      category,
      label: meta.label,
      color: meta.color,
      amount,
      percentage: Math.round((amount / grandTotal) * 100),
    });
  }

  return result.sort((a, b) => b.amount - a.amount);
}

export function getInstallmentStatus(
  installment: Installment,
  now: Date = new Date()
): InstallmentStatus {
  const currentMonth = getMonthKey(getTodayIso(now));
  const safePaid = Math.min(installment.totalCount, Math.max(0, installment.paidCount));
  const remainingCount = Math.max(0, installment.totalCount - safePaid);
  const remainingAmount = remainingCount * installment.amount;
  const progressPercent =
    installment.totalCount > 0 ? Math.round((safePaid / installment.totalCount) * 100) : 0;

  const isCompleted = remainingCount === 0;
  const isPaidThisMonth = installment.lastPaidMonth === currentMonth;

  const jalaliNow = getJalaliParts(now);
  const daysInMonth = getJalaliMonthLength(jalaliNow.year, jalaliNow.month);
  const effectiveDueDay = Math.min(Math.max(1, installment.dueDay), daysInMonth);
  const daysUntilDue = effectiveDueDay - jalaliNow.day;

  let urgency: InstallmentUrgency = 'upcoming';
  if (isCompleted) {
    urgency = 'completed';
  } else if (isPaidThisMonth) {
    urgency = 'paid';
  } else if (daysUntilDue < 0) {
    urgency = 'overdue';
  } else if (daysUntilDue <= 4) {
    urgency = 'due_soon';
  }

  return {
    isCompleted,
    isPaidThisMonth,
    remainingCount,
    remainingAmount,
    progressPercent,
    daysUntilDue,
    urgency,
  };
}

export function recordInstallmentPayment(
  installments: Installment[],
  transactions: Transaction[],
  installmentId: string,
  now: Date = new Date()
): {
  installments: Installment[];
  transactions: Transaction[];
  createdTransaction: Transaction | null;
} {
  const target = installments.find((i) => i.id === installmentId);
  if (!target) {
    return { installments, transactions, createdTransaction: null };
  }

  const status = getInstallmentStatus(target, now);
  if (status.isCompleted || status.isPaidThisMonth) {
    return { installments, transactions, createdTransaction: null };
  }

  const currentMonth = getMonthKey(getTodayIso(now));
  const nextPaidCount = Math.min(target.totalCount, target.paidCount + 1);

  const updatedInstallments = installments.map((inst) =>
    inst.id === installmentId
      ? { ...inst, paidCount: nextPaidCount, lastPaidMonth: currentMonth }
      : inst
  );

  const createdTransaction: Transaction = {
    id: `tx-inst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: 'expense',
    category: 'installment',
    amount: target.amount,
    date: getTodayIso(now),
    description: `پرداخت قسط «${target.title}» (${toPersianDigits(nextPaidCount)} از ${toPersianDigits(
      target.totalCount
    )})`,
    installmentId: target.id,
  };

  return {
    installments: updatedInstallments,
    transactions: [createdTransaction, ...transactions],
    createdTransaction,
  };
}

export function applySavingsAdjustment(
  vaults: SavingsVault[],
  vaultId: string,
  mode: 'deposit' | 'withdraw',
  amount: number
): { vaults: SavingsVault[]; error?: string } {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { vaults, error: 'مبلغ باید بزرگ‌تر از صفر باشد.' };
  }

  const target = vaults.find((v) => v.id === vaultId);
  if (!target) {
    return { vaults, error: 'قلک مورد نظر پیدا نشد.' };
  }

  if (mode === 'withdraw' && amount > target.currentAmount) {
    return { vaults, error: 'موجودی قلک برای این مبلغ کافی نیست.' };
  }

  const nextVaults = vaults.map((vault) => {
    if (vault.id !== vaultId) return vault;
    const nextAmount =
      mode === 'deposit' ? vault.currentAmount + amount : vault.currentAmount - amount;
    return { ...vault, currentAmount: Math.max(0, nextAmount) };
  });

  return { vaults: nextVaults };
}

export function computeGoalProgress(goal: Goal): {
  completed: number;
  total: number;
  percentage: number;
} {
  const total = goal.milestones.length;
  if (total === 0) {
    return { completed: 0, total: 0, percentage: 0 };
  }
  const completed = goal.milestones.filter((m) => m.completed).length;
  return {
    completed,
    total,
    percentage: Math.round((completed / total) * 100),
  };
}

export function computeTodayFocusMinutes(
  focusSessions: FocusSession[],
  now: Date = new Date()
): { minutes: number; sessionCount: number } {
  const todayIso = getTodayIso(now);
  let minutes = 0;
  let sessionCount = 0;

  for (const session of focusSessions) {
    if (session.date === todayIso) {
      minutes += session.minutes;
      sessionCount += 1;
    }
  }

  return { minutes, sessionCount };
}

export function validateImportedBackup(raw: unknown): {
  valid: boolean;
  data?: AppData;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'ساختار فایل پشتیبان نامعتبر است.' };
  }

  const candidate = raw as Partial<AppData>;
  if (
    !Array.isArray(candidate.transactions) ||
    !Array.isArray(candidate.installments) ||
    !Array.isArray(candidate.savings) ||
    !Array.isArray(candidate.goals) ||
    !Array.isArray(candidate.focusSessions)
  ) {
    return {
      valid: false,
      error: 'فایل انتخاب‌شده فاقد بخش‌های اصلی (تراکنش‌ها، اقساط، قلک‌ها یا اهداف) است.',
    };
  }

  const theme = candidate.theme === 'dark' ? 'dark' : 'light';
  const timerSettings = {
    focusMinutes: Math.min(120, Math.max(1, Number(candidate.timerSettings?.focusMinutes) || 25)),
    shortBreakMinutes: Math.min(
      60,
      Math.max(1, Number(candidate.timerSettings?.shortBreakMinutes) || 5)
    ),
    longBreakMinutes: Math.min(
      60,
      Math.max(1, Number(candidate.timerSettings?.longBreakMinutes) || 15)
    ),
  };

  return {
    valid: true,
    data: {
      version: Number(candidate.version) || 1,
      isSampleData: Boolean(candidate.isSampleData),
      theme,
      transactions: candidate.transactions,
      installments: candidate.installments,
      savings: candidate.savings,
      goals: candidate.goals,
      focusSessions: candidate.focusSessions,
      timerSettings,
    },
  };
}
