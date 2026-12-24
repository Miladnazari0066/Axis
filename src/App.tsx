import { useCallback, useEffect, useState } from 'react';
import { DashboardView } from './components/DashboardView';
import { ProfileView } from './components/ProfileView';
import { FocusGoalsView, type TimerMode } from './components/FocusGoalsView';
import { InstallmentsView } from './components/InstallmentsView';
import { Layout } from './components/Layout';
import { SavingsView } from './components/SavingsView';
import { SettingsView } from './components/SettingsView';
import { SplashScreen } from './components/SplashScreen';
import { SubscriptionGate } from './components/SubscriptionGate';
import { TransactionModal } from './components/TransactionModal';
import { TransactionsView } from './components/TransactionsView';
import { Toast, type ToastMessage } from './components/ui/Toast';
import { createEmptyData, createSampleData } from './data/seedData';
import type {
  AppData,
  CategoryId,
  Goal,
  Installment,
  NavTab,
  SavingsVault,
  ThemeMode,
  TimerSettings,
  Transaction,
  TransactionType,
} from './types/finance';
import { applySavingsAdjustment, recordInstallmentPayment } from './utils/calculations';
import { getTodayIso, toPersianDigits } from './utils/format';
import { loadAppData, saveAppData } from './utils/storage';
import { loadFinanceSnapshot, saveFinanceSnapshot } from './utils/financeApi';
import { initTelegramMiniApp, syncMiniAppThemeChrome } from './utils/telegram';

function playCompletionChime() {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.46);
  } catch {
    // Audio playback blocked or unavailable
  }
}

export default function App() {
  const [data, setData] = useState<AppData>(() => loadAppData());
  const [financeReady, setFinanceReady] = useState(false);
  const [financeSyncEnabled, setFinanceSyncEnabled] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txPreset, setTxPreset] = useState<{ type: TransactionType; category: CategoryId } | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [showSplash, setShowSplash] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') !== '1';
  });

  // Persistent Pomodoro timer state across tabs
  const [timerMode, setTimerMode] = useState<TimerMode>('focus');
  const [secondsLeft, setSecondsLeft] = useState<number>(() => data.timerSettings.focusMinutes * 60);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [linkedGoalId, setLinkedGoalId] = useState<string>('');

  const showToast = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    setToast({ id: String(Date.now()), text, tone });
  }, []);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Initialize Telegram Mini App once
  useEffect(() => {
    initTelegramMiniApp();
  }, []);

  // Sync theme class on <html> and Telegram Mini App header/background color
  useEffect(() => {
    const root = document.documentElement;
    if (data.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    syncMiniAppThemeChrome(data.theme);
  }, [data.theme]);

  // Keep a local fallback, but hydrate from the authenticated finance API first.
  useEffect(() => {
    let cancelled = false;

    const hydrateFinance = async () => {
      const localData = loadAppData();
      try {
        const remoteData = await loadFinanceSnapshot();
        if (cancelled) return;

        const remoteHasRecords =
          remoteData.transactions.length > 0 ||
          remoteData.installments.length > 0 ||
          remoteData.savings.length > 0 ||
          remoteData.goals.length > 0 ||
          remoteData.focusSessions.length > 0;

        if (remoteHasRecords) {
          setData(remoteData);
        } else {
          // Never migrate demo seed records as real financial data.
          // Preserve only user-created local data when the server is still empty.
          setData(localData.isSampleData ? createEmptyData(localData.theme) : localData);
        }
        setFinanceSyncEnabled(true);
      } catch (error) {
        if (cancelled) return;
        // Offline / outside Telegram: continue with the local copy without blocking the app.
        setData(localData);
        showToast(
          error instanceof Error ? `اتصال مالی برقرار نشد؛ نسخه محلی فعال است: ${error.message}` : 'اتصال مالی برقرار نشد؛ نسخه محلی فعال است.',
          'error'
        );
      } finally {
        if (!cancelled) setFinanceReady(true);
      }
    };

    void hydrateFinance();
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  // Always keep the local fallback updated.
  useEffect(() => {
    saveAppData(data);
  }, [data]);

  // Sync finance changes to the server only after the initial load has completed.
  useEffect(() => {
    // Do not push local fallback/demo data when server hydration failed.
    if (!financeReady || !financeSyncEnabled || data.isSampleData) return;
    const timeoutId = window.setTimeout(() => {
      void saveFinanceSnapshot(data).catch((error) => {
        showToast(
          error instanceof Error ? `ذخیره در سرور ناموفق بود: ${error.message}` : 'ذخیره در سرور ناموفق بود.',
          'error'
        );
      });
    }, 900);
    return () => window.clearTimeout(timeoutId);
  }, [data, financeReady, financeSyncEnabled, showToast]);

  const getDurationForMode = useCallback(
    (mode: TimerMode, settings: TimerSettings) => {
      if (mode === 'focus') return settings.focusMinutes * 60;
      if (mode === 'shortBreak') return settings.shortBreakMinutes * 60;
      return settings.longBreakMinutes * 60;
    },
    []
  );

  // Timer tick loop
  useEffect(() => {
    if (!isTimerRunning) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          setIsTimerRunning(false);
          playCompletionChime();
          if (timerMode === 'focus') {
            const minutes = data.timerSettings.focusMinutes;
            setData((curr) => ({
              ...curr,
              focusSessions: [
                {
                  id: `fs-${Date.now()}`,
                  date: getTodayIso(),
                  minutes,
                  goalId: linkedGoalId || undefined,
                  completedAt: new Date().toISOString(),
                },
                ...curr.focusSessions,
              ],
            }));
            showToast(`آفرین! ${toPersianDigits(minutes)} دقیقه تمرکز ثبت شد.`);
            setTimerMode('shortBreak');
            return data.timerSettings.shortBreakMinutes * 60;
          } else {
            showToast('زمان استراحت تمام شد. آماده جلسه تمرکز بعدی هستید!');
            setTimerMode('focus');
            return data.timerSettings.focusMinutes * 60;
          }
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isTimerRunning, timerMode, data.timerSettings, linkedGoalId, showToast]);

  // Theme handlers
  const handleSetTheme = (theme: ThemeMode) => {
    setData((prev) => ({ ...prev, theme }));
  };

  const handleToggleTheme = () => {
    setData((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }));
  };

  // Transactions handlers
  const handleOpenQuickTx = (preset?: { type: TransactionType; category: CategoryId }) => {
    setEditingTx(null);
    const validPreset =
      preset && (preset.type === 'income' || preset.type === 'expense') && preset.category
        ? preset
        : null;
    setTxPreset(validPreset);
    setTxModalOpen(true);
  };

  const handleEditTx = (tx: Transaction) => {
    setTxPreset(null);
    setEditingTx(tx);
    setTxModalOpen(true);
  };

  const handleSaveTransaction = (payload: Omit<Transaction, 'id'>, existingId?: string) => {
    if (existingId) {
      setData((prev) => ({
        ...prev,
        isSampleData: false,
        transactions: prev.transactions.map((t) =>
          t.id === existingId ? { ...payload, id: existingId } : t
        ),
      }));
      showToast('تراکنش با موفقیت ویرایش شد.');
    } else {
      const created: Transaction = {
        ...payload,
        id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      setData((prev) => ({
        ...prev,
        isSampleData: false,
        transactions: [created, ...prev.transactions],
      }));
      showToast('تراکنش جدید ثبت شد.');
    }
  };

  const handleDeleteTransaction = (id: string) => {
    setData((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((t) => t.id !== id),
    }));
    showToast('تراکنش حذف شد.');
  };

  // Installments handlers
  const handleSaveInstallment = (payload: Omit<Installment, 'id'>, existingId?: string) => {
    if (existingId) {
      setData((prev) => ({
        ...prev,
        isSampleData: false,
        installments: prev.installments.map((item) =>
          item.id === existingId ? { ...payload, id: existingId } : item
        ),
      }));
      showToast('اطلاعات قسط به‌روزرسانی شد.');
    } else {
      const created: Installment = {
        ...payload,
        id: `inst-${Date.now()}`,
      };
      setData((prev) => ({
        ...prev,
        isSampleData: false,
        installments: [created, ...prev.installments],
      }));
      showToast('قسط جدید با موفقیت ثبت شد.');
    }
  };

  const handleDeleteInstallment = (id: string) => {
    setData((prev) => ({
      ...prev,
      installments: prev.installments.filter((i) => i.id !== id),
    }));
    showToast('قسط مورد نظر حذف شد.');
  };

  const handlePayInstallment = (installmentId: string) => {
    let paidTitle = '';
    setData((prev) => {
      const target = prev.installments.find((i) => i.id === installmentId);
      const result = recordInstallmentPayment(
        prev.installments,
        prev.transactions,
        installmentId
      );
      if (!result.createdTransaction) return prev;
      paidTitle = target?.title ?? 'قسط';
      return {
        ...prev,
        isSampleData: false,
        installments: result.installments,
        transactions: result.transactions,
      };
    });
    if (paidTitle) {
      showToast(`پرداخت این ماه «${paidTitle}» ثبت و به پرداختی‌ها اضافه شد.`);
    }
  };

  // Savings handlers
  const handleSaveVault = (payload: Omit<SavingsVault, 'id'>, existingId?: string) => {
    if (existingId) {
      setData((prev) => ({
        ...prev,
        isSampleData: false,
        savings: prev.savings.map((v) => (v.id === existingId ? { ...payload, id: existingId } : v)),
      }));
      showToast('تغییرات قلک ذخیره شد.');
    } else {
      const created: SavingsVault = {
        ...payload,
        id: `sav-${Date.now()}`,
      };
      setData((prev) => ({
        ...prev,
        isSampleData: false,
        savings: [...prev.savings, created],
      }));
      showToast('قلک پس‌انداز جدید ساخته شد.');
    }
  };

  const handleDeleteVault = (id: string) => {
    setData((prev) => ({
      ...prev,
      savings: prev.savings.filter((v) => v.id !== id),
    }));
    showToast('قلک حذف شد.');
  };

  const handleAdjustVault = (
    vaultId: string,
    mode: 'deposit' | 'withdraw',
    amount: number
  ): string | undefined => {
    const result = applySavingsAdjustment(data.savings, vaultId, mode, amount);
    if (result.error) {
      return result.error;
    }
    setData((prev) => ({
      ...prev,
      isSampleData: false,
      savings: result.vaults,
    }));
    showToast(mode === 'deposit' ? 'واریز به قلک انجام شد.' : 'برداشت از قلک ثبت شد.');
    return undefined;
  };

  // Focus & Goals handlers
  const handleSelectTimerMode = (mode: TimerMode) => {
    setIsTimerRunning(false);
    setTimerMode(mode);
    setSecondsLeft(getDurationForMode(mode, data.timerSettings));
  };

  const handleResetTimer = () => {
    setIsTimerRunning(false);
    setSecondsLeft(getDurationForMode(timerMode, data.timerSettings));
  };

  const handleCompleteFocusEarly = () => {
    const minutes = data.timerSettings.focusMinutes;
    setIsTimerRunning(false);
    setData((prev) => ({
      ...prev,
      isSampleData: false,
      focusSessions: [
        {
          id: `fs-${Date.now()}`,
          date: getTodayIso(),
          minutes,
          goalId: linkedGoalId || undefined,
          completedAt: new Date().toISOString(),
        },
        ...prev.focusSessions,
      ],
    }));
    setSecondsLeft(data.timerSettings.focusMinutes * 60);
    showToast(`${toPersianDigits(minutes)} دقیقه تمرکز به آمار امروز اضافه شد.`);
  };

  const handleUpdateTimerSettings = (nextSettings: TimerSettings) => {
    setIsTimerRunning(false);
    setData((prev) => ({ ...prev, timerSettings: nextSettings }));
    setSecondsLeft(getDurationForMode(timerMode, nextSettings));
    showToast('تنظیمات زمان تایمر ذخیره شد.');
  };

  const handleAddGoal = (payload: Omit<Goal, 'id'>) => {
    const created: Goal = {
      ...payload,
      id: `goal-${Date.now()}`,
    };
    setData((prev) => ({
      ...prev,
      isSampleData: false,
      goals: [created, ...prev.goals],
    }));
    showToast('هدف جدید تعریف شد.');
  };

  const handleDeleteGoal = (goalId: string) => {
    setData((prev) => ({
      ...prev,
      goals: prev.goals.filter((g) => g.id !== goalId),
    }));
    if (linkedGoalId === goalId) setLinkedGoalId('');
    showToast('هدف حذف شد.');
  };

  const handleToggleMilestone = (goalId: string, milestoneId: string) => {
    setData((prev) => ({
      ...prev,
      isSampleData: false,
      goals: prev.goals.map((g) =>
        g.id === goalId
          ? {
              ...g,
              milestones: g.milestones.map((m) =>
                m.id === milestoneId ? { ...m, completed: !m.completed } : m
              ),
            }
          : g
      ),
    }));
  };

  const handleAddMilestone = (goalId: string, title: string) => {
    setData((prev) => ({
      ...prev,
      isSampleData: false,
      goals: prev.goals.map((g) =>
        g.id === goalId
          ? {
              ...g,
              milestones: [
                ...g.milestones,
                { id: `ms-${Date.now()}`, title, completed: false },
              ],
            }
          : g
      ),
    }));
  };

  const handleDeleteMilestone = (goalId: string, milestoneId: string) => {
    setData((prev) => ({
      ...prev,
      goals: prev.goals.map((g) =>
        g.id === goalId
          ? { ...g, milestones: g.milestones.filter((m) => m.id !== milestoneId) }
          : g
      ),
    }));
  };

  // Settings / Backup handlers
  const handleImportBackup = (imported: AppData) => {
    setIsTimerRunning(false);
    setData(imported);
    setSecondsLeft(imported.timerSettings.focusMinutes * 60);
    setTimerMode('focus');
    showToast('فایل پشتیبان با موفقیت بازیابی شد.');
  };

  const handleClearAllData = () => {
    setIsTimerRunning(false);
    const empty = createEmptyData(data.theme);
    setData(empty);
    setSecondsLeft(empty.timerSettings.focusMinutes * 60);
    setTimerMode('focus');
    setLinkedGoalId('');
    showToast('تمام داده‌ها پاک شد. اکنون می‌توانید اطلاعات خود را ثبت کنید.');
  };

  const handleRestoreSampleData = () => {
    setIsTimerRunning(false);
    const sample = { ...createSampleData(), theme: data.theme };
    setData(sample);
    setSecondsLeft(sample.timerSettings.focusMinutes * 60);
    setTimerMode('focus');
    showToast('داده‌های نمونه با موفقیت بارگذاری شد.');
  };

  const handleSplashFinish = useCallback(() => {
    setShowSplash(false);
  }, []);

  return (
    <SubscriptionGate>
    <>
      {showSplash && <SplashScreen theme={data.theme} onFinish={handleSplashFinish} />}
      <Layout
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        theme={data.theme}
        onToggleTheme={handleToggleTheme}
        onOpenQuickTransaction={handleOpenQuickTx}
        activeTimerSeconds={isTimerRunning ? secondsLeft : null}
      >
        {activeTab === 'dashboard' && (
          <DashboardView
            transactions={data.transactions}
            installments={data.installments}
            savings={data.savings}
            goals={data.goals}
            focusSessions={data.focusSessions}
            theme={data.theme}
            onNavigate={setActiveTab}
            onOpenQuickTransaction={handleOpenQuickTx}
            onPayInstallment={handlePayInstallment}
          />
        )}

        {activeTab === 'transactions' && (
          <TransactionsView
            transactions={data.transactions}
            onAddNew={handleOpenQuickTx}
            onEdit={handleEditTx}
            onDelete={handleDeleteTransaction}
          />
        )}

        {activeTab === 'installments' && (
          <InstallmentsView
            installments={data.installments}
            onSaveInstallment={handleSaveInstallment}
            onDeleteInstallment={handleDeleteInstallment}
            onPayInstallment={handlePayInstallment}
          />
        )}

        {activeTab === 'savings' && (
          <SavingsView
            savings={data.savings}
            onSaveVault={handleSaveVault}
            onDeleteVault={handleDeleteVault}
            onAdjustVault={handleAdjustVault}
          />
        )}

        {activeTab === 'focus' && (
          <FocusGoalsView
            goals={data.goals}
            focusSessions={data.focusSessions}
            timerSettings={data.timerSettings}
            timerMode={timerMode}
            secondsLeft={secondsLeft}
            isRunning={isTimerRunning}
            linkedGoalId={linkedGoalId}
            onSelectTimerMode={handleSelectTimerMode}
            onToggleRun={() => setIsTimerRunning((prev) => !prev)}
            onResetTimer={handleResetTimer}
            onCompleteFocusEarly={handleCompleteFocusEarly}
            onChangeLinkedGoal={setLinkedGoalId}
            onUpdateTimerSettings={handleUpdateTimerSettings}
            onAddGoal={handleAddGoal}
            onDeleteGoal={handleDeleteGoal}
            onToggleMilestone={handleToggleMilestone}
            onAddMilestone={handleAddMilestone}
            onDeleteMilestone={handleDeleteMilestone}
          />
        )}

        {activeTab === 'profile' && <ProfileView />}

        {activeTab === 'settings' && (
          <SettingsView
            data={data}
            onSetTheme={handleSetTheme}
            onImportBackup={handleImportBackup}
            onClearAllData={handleClearAllData}
            onRestoreSampleData={handleRestoreSampleData}
          />
        )}
      </Layout>

      <TransactionModal
        open={txModalOpen}
        editingTransaction={editingTx}
        preset={txPreset}
        onClose={() => {
          setTxModalOpen(false);
          setEditingTx(null);
          setTxPreset(null);
        }}
        onSave={handleSaveTransaction}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
    </SubscriptionGate>
  );
}
