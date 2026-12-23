export type TransactionType = 'income' | 'expense';

export type CategoryId =
  | 'food'
  | 'transport'
  | 'housing'
  | 'entertainment'
  | 'bills'
  | 'installment'
  | 'salary'
  | 'freelance'
  | 'other';

export interface Transaction {
  id: string;
  type: TransactionType;
  category: CategoryId;
  amount: number;
  date: string; // YYYY-MM-DD
  description: string;
  installmentId?: string;
}

export interface Installment {
  id: string;
  title: string;
  amount: number;
  totalCount: number;
  paidCount: number;
  dueDay: number; // 1..31
  lastPaidMonth?: string; // YYYY-MM
}

export type SavingsColor = 'emerald' | 'violet' | 'amber' | 'sky' | 'rose';
export type SavingsIconId = 'shield' | 'plane' | 'laptop' | 'home' | 'car' | 'sparkles';

export interface SavingsVault {
  id: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  color: SavingsColor;
  icon: SavingsIconId;
}

export type GoalHorizon = 'short' | 'long';

export interface Milestone {
  id: string;
  title: string;
  completed: boolean;
}

export interface Goal {
  id: string;
  title: string;
  horizon: GoalHorizon;
  targetDate?: string;
  milestones: Milestone[];
}

export interface FocusSession {
  id: string;
  date: string; // YYYY-MM-DD
  minutes: number;
  goalId?: string;
  completedAt: string;
}

export interface TimerSettings {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
}

export type ThemeMode = 'dark' | 'light';

export type NavTab =
  | 'dashboard'
  | 'transactions'
  | 'installments'
  | 'savings'
  | 'focus'
  | 'settings'
  | 'profile';

export interface AppData {
  version: number;
  isSampleData: boolean;
  theme: ThemeMode;
  transactions: Transaction[];
  installments: Installment[];
  savings: SavingsVault[];
  goals: Goal[];
  focusSessions: FocusSession[];
  timerSettings: TimerSettings;
}
