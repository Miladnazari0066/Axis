import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DashboardView } from './components/DashboardView';
import { DynamicIslandTimer } from './components/DynamicIslandTimer';
import { FocusGoalsView, type TimerMode } from './components/FocusGoalsView';
import { InstallmentsView } from './components/InstallmentsView';
import { Layout } from './components/Layout';
import { SavingsView } from './components/SavingsView';
import { SettingsView } from './components/SettingsView';
import { SplashScreen } from './components/SplashScreen';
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
  Transaction,
  TransactionType,
} from './types/finance';
import { applySavingsAdjustment, recordInstallmentPayment } from './utils/calculations';
import { getTodayIso } from './utils/format';
import { loadAppData, saveAppData } from './utils/storage';
import {
  installGlobalTactileFeedback,
  loadTactilePreferences,
  saveTactilePreferences,
  type TactilePreferences,
} from './utils/tactileFeedback';
import { initTelegramMiniApp, syncMiniAppThemeChrome } from './utils/telegram';
import {
  clampTotalSeconds,
  computeRemainingSeconds,
  formatDurationLabelFa,
  loadModeDurations,
  loadReconciledTimerRuntime,
  saveModeDurations,
  saveTimerRuntime,
  type ModeDurationsSeconds,
} from './utils/timerEngine';
import {
  acquireTimerWakeLock,
  clearActiveTimerNotifications,
  getNotificationPermissionStatus,
  registerTimerServiceWorker,
  releaseTimerWakeLock,
  requestTimerNotificationPermission,
  scheduleBackgroundCompletionNotification,
  showActiveTimerNotification,
  showTimerCompleteNotification,
  startTimerAlarm,
  stopTimerAlarm,
  syncDocumentTimerTitle,
  unlockTimerAlarmAudio,
  type NotificationStatus,
} from './utils/timerNotifications';

export default function App() {
  const [data, setData] = useState<AppData>(() => loadAppData());
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txPreset, setTxPreset] = useState<{ type: TransactionType; category: CategoryId } | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [tactilePrefs, setTactilePrefs] = useState<TactilePreferences>(() =>
    loadTactilePreferences()
  );
  const tactilePrefsRef = useRef<TactilePreferences>(tactilePrefs);
  const [showSplash, setShowSplash] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') !== '1';
  });

  // Persistent custom durations (minutes & seconds) + wall-clock timer runtime across reloads/closes
  const initialTimerSetup = useMemo(() => {
    const durations = loadModeDurations(data.timerSettings);
    const runtime = loadReconciledTimerRuntime(durations);
    return { durations, runtime };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [modeDurations, setModeDurations] = useState<ModeDurationsSeconds>(
    initialTimerSetup.durations
  );
  const [timerMode, setTimerMode] = useState<TimerMode>(initialTimerSetup.runtime.mode);
  const [totalDurationSeconds, setTotalDurationSeconds] = useState<number>(
    initialTimerSetup.runtime.totalSeconds
  );
  const [secondsLeft, setSecondsLeft] = useState<number>(initialTimerSetup.runtime.remainingSeconds);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(initialTimerSetup.runtime.isRunning);
  const [timerEndsAtMs, setTimerEndsAtMs] = useState<number | null>(
    initialTimerSetup.runtime.endsAtMs
  );
  const [linkedGoalId, setLinkedGoalId] = useState<string>(initialTimerSetup.runtime.linkedGoalId);
  const [alarmRinging, setAlarmRinging] = useState<boolean>(false);
  const [completedDurationSeconds, setCompletedDurationSeconds] = useState<number>(0);
  const [notificationStatus, setNotificationStatus] = useState<NotificationStatus>(() =>
    getNotificationPermissionStatus()
  );

  const completionHandledRef = useRef<boolean>(false);

  const showToast = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    setToast({ id: String(Date.now()), text, tone });
  }, []);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Initialize Telegram Mini App & lightweight notification service worker once
  useEffect(() => {
    initTelegramMiniApp();
    void registerTimerServiceWorker();
    return () => {
      stopTimerAlarm();
      void releaseTimerWakeLock();
    };
  }, []);

  // Keep tactile feedback preferences synced and persisted separately from financial AppData
  useEffect(() => {
    tactilePrefsRef.current = tactilePrefs;
    saveTactilePreferences(tactilePrefs);
  }, [tactilePrefs]);

  // Attach global micro-vibration & click sound feedback to all interactive buttons
  useEffect(() => {
    return installGlobalTactileFeedback(() => tactilePrefsRef.current);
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

  // Auto-persist to LocalStorage
  useEffect(() => {
    saveAppData(data);
  }, [data]);

  // Persist custom mode durations (seconds precision)
  useEffect(() => {
    saveModeDurations(modeDurations);
  }, [modeDurations]);

  // Persist live timer runtime state so closing/reopening keeps exact countdown
  useEffect(() => {
    saveTimerRuntime({
      mode: timerMode,
      totalSeconds: totalDurationSeconds,
      remainingSeconds: secondsLeft,
      isRunning: isTimerRunning,
      endsAtMs: timerEndsAtMs,
      linkedGoalId,
    });
  }, [timerMode, totalDurationSeconds, secondsLeft, isTimerRunning, timerEndsAtMs, linkedGoalId]);

  // Sync live browser tab title with timer countdown / alarm
  useEffect(() => {
    syncDocumentTimerTitle(isTimerRunning, alarmRinging, secondsLeft, timerMode);
  }, [isTimerRunning, alarmRinging, secondsLeft, timerMode]);

  const handleTimerFinished = useCallback(
    (finishedMode: TimerMode, durationSeconds: number, goalId: string) => {
      setIsTimerRunning(false);
      setTimerEndsAtMs(null);
      setSecondsLeft(0);
      setCompletedDurationSeconds(durationSeconds);
      setAlarmRinging(true);

      startTimerAlarm(30_000, () => {
        setAlarmRinging(false);
      });
      void releaseTimerWakeLock();
      void showTimerCompleteNotification(finishedMode, durationSeconds);

      if (finishedMode === 'focus') {
        const recordedMinutes = Math.max(1, Math.round(durationSeconds / 60));
        setData((curr) => ({
          ...curr,
          isSampleData: false,
          focusSessions: [
            {
              id: `fs-${Date.now()}`,
              date: getTodayIso(),
              minutes: recordedMinutes,
              goalId: goalId || undefined,
              completedAt: new Date().toISOString(),
            },
            ...curr.focusSessions,
          ],
        }));
        showToast(`آفرین! ${formatDurationLabelFa(durationSeconds)} تمرکز با موفقیت ثبت شد.`);
      } else {
        showToast(`زمان استراحت (${formatDurationLabelFa(durationSeconds)}) به پایان رسید!`);
      }
    },
    [showToast]
  );

  // If a running timer finished while the app was closed, trigger completion immediately on reopen
  useEffect(() => {
    if (initialTimerSetup.runtime.completedWhileClosed && !completionHandledRef.current) {
      completionHandledRef.current = true;
      handleTimerFinished(
        initialTimerSetup.runtime.mode,
        initialTimerSetup.runtime.completedDurationSeconds,
        initialTimerSetup.runtime.linkedGoalId
      );
    }
  }, [initialTimerSetup, handleTimerFinished]);

  // Accurate wall-clock timer tick loop (never drifts in background tabs)
  useEffect(() => {
    if (!isTimerRunning || timerEndsAtMs === null) return;
    completionHandledRef.current = false;

    const syncClock = () => {
      const remaining = computeRemainingSeconds(timerEndsAtMs, Date.now());
      if (remaining <= 0) {
        if (!completionHandledRef.current) {
          completionHandledRef.current = true;
          handleTimerFinished(timerMode, totalDurationSeconds, linkedGoalId);
        }
        return;
      }
      setSecondsLeft((prev) => (prev === remaining ? prev : remaining));
    };

    syncClock();
    const interval = window.setInterval(syncClock, 250);
    return () => window.clearInterval(interval);
  }, [
    isTimerRunning,
    timerEndsAtMs,
    timerMode,
    totalDurationSeconds,
    linkedGoalId,
    handleTimerFinished,
  ]);

  // Show active ongoing notification when app goes to background / is closed, and re-sync on return
  useEffect(() => {
    const handleVisibilityOrHide = () => {
      if (!isTimerRunning || timerEndsAtMs === null) return;
      const remaining = computeRemainingSeconds(timerEndsAtMs, Date.now());
      if (document.visibilityState === 'hidden') {
        if (remaining > 0) {
          void showActiveTimerNotification(timerMode, remaining, timerEndsAtMs);
          void scheduleBackgroundCompletionNotification(
            timerMode,
            totalDurationSeconds,
            timerEndsAtMs
          );
        }
      } else {
        void clearActiveTimerNotifications();
        if (remaining <= 0 && !completionHandledRef.current) {
          completionHandledRef.current = true;
          handleTimerFinished(timerMode, totalDurationSeconds, linkedGoalId);
        } else {
          setSecondsLeft(remaining);
        }
      }
    };

    const handlePageHide = () => {
      if (!isTimerRunning || timerEndsAtMs === null) return;
      const remaining = computeRemainingSeconds(timerEndsAtMs, Date.now());
      if (remaining > 0) {
        void showActiveTimerNotification(timerMode, remaining, timerEndsAtMs);
        void scheduleBackgroundCompletionNotification(
          timerMode,
          totalDurationSeconds,
          timerEndsAtMs
        );
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [
    isTimerRunning,
    timerEndsAtMs,
    timerMode,
    totalDurationSeconds,
    linkedGoalId,
    handleTimerFinished,
  ]);

  // Theme handlers
  const handleSetTheme = (theme: ThemeMode) => {
    setData((prev) => ({ ...prev, theme }));
  };

  const handleToggleTheme = () => {
    setData((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }));
  };

  const handleUpdateTactilePrefs = useCallback((patch: Partial<TactilePreferences>) => {
    setTactilePrefs((prev) => ({ ...prev, ...patch }));
  }, []);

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
  const handleRequestNotificationPermission = useCallback(async () => {
    const status = await requestTimerNotificationPermission();
    setNotificationStatus(status);
    if (status === 'granted') {
      showToast('اعلان پس‌زمینه تایمر فعال شد.');
    } else if (status === 'denied') {
      showToast('مجوز نوتیفیکیشن توسط مرورگر رد شد؛ آلارم صوتی همچنان فعال است.', 'error');
    }
  }, [showToast]);

  const handleSelectTimerMode = (mode: TimerMode) => {
    stopTimerAlarm();
    setAlarmRinging(false);
    setIsTimerRunning(false);
    setTimerEndsAtMs(null);
    void clearActiveTimerNotifications();
    void releaseTimerWakeLock();
    setTimerMode(mode);
    const nextDuration = modeDurations[mode];
    setTotalDurationSeconds(nextDuration);
    setSecondsLeft(nextDuration);
  };

  const handleSetCustomDuration = (nextSecondsRaw: number) => {
    const nextSeconds = clampTotalSeconds(nextSecondsRaw);
    stopTimerAlarm();
    setAlarmRinging(false);
    setIsTimerRunning(false);
    setTimerEndsAtMs(null);
    void clearActiveTimerNotifications();
    void releaseTimerWakeLock();

    setModeDurations((prev) => ({ ...prev, [timerMode]: nextSeconds }));
    setTotalDurationSeconds(nextSeconds);
    setSecondsLeft(nextSeconds);

    const roundedMinutes = Math.min(120, Math.max(1, Math.round(nextSeconds / 60)));
    setData((prev) => ({
      ...prev,
      timerSettings: {
        ...prev.timerSettings,
        ...(timerMode === 'focus'
          ? { focusMinutes: roundedMinutes }
          : timerMode === 'shortBreak'
          ? { shortBreakMinutes: Math.min(60, roundedMinutes) }
          : { longBreakMinutes: Math.min(60, roundedMinutes) }),
      },
    }));
  };

  const handleToggleTimerRun = () => {
    unlockTimerAlarmAudio();
    if (alarmRinging) {
      stopTimerAlarm();
      setAlarmRinging(false);
    }

    if (isTimerRunning) {
      const remaining =
        timerEndsAtMs !== null ? computeRemainingSeconds(timerEndsAtMs, Date.now()) : secondsLeft;
      setIsTimerRunning(false);
      setTimerEndsAtMs(null);
      setSecondsLeft(remaining);
      void clearActiveTimerNotifications();
      void releaseTimerWakeLock();
      return;
    }

    const runSeconds = secondsLeft > 0 ? secondsLeft : totalDurationSeconds;
    const nextEndsAt = Date.now() + runSeconds * 1000;
    completionHandledRef.current = false;
    setSecondsLeft(runSeconds);
    setTimerEndsAtMs(nextEndsAt);
    setIsTimerRunning(true);
    void acquireTimerWakeLock();

    if (getNotificationPermissionStatus() === 'granted') {
      void scheduleBackgroundCompletionNotification(timerMode, totalDurationSeconds, nextEndsAt);
    }
  };

  const handleResetTimer = () => {
    stopTimerAlarm();
    setAlarmRinging(false);
    setIsTimerRunning(false);
    setTimerEndsAtMs(null);
    setSecondsLeft(totalDurationSeconds);
    void clearActiveTimerNotifications();
    void releaseTimerWakeLock();
  };

  const handleDismissAlarm = () => {
    stopTimerAlarm();
    setAlarmRinging(false);
    setSecondsLeft(totalDurationSeconds);
    void clearActiveTimerNotifications();
  };

  const handleRestartAfterAlarm = () => {
    unlockTimerAlarmAudio();
    stopTimerAlarm();
    setAlarmRinging(false);
    const nextEndsAt = Date.now() + totalDurationSeconds * 1000;
    completionHandledRef.current = false;
    setSecondsLeft(totalDurationSeconds);
    setTimerEndsAtMs(nextEndsAt);
    setIsTimerRunning(true);
    void acquireTimerWakeLock();
    if (getNotificationPermissionStatus() === 'granted') {
      void scheduleBackgroundCompletionNotification(timerMode, totalDurationSeconds, nextEndsAt);
    }
  };

  const handleCompleteFocusEarly = () => {
    const elapsedSeconds = Math.max(1, totalDurationSeconds - secondsLeft);
    const loggedSeconds = secondsLeft < totalDurationSeconds ? elapsedSeconds : totalDurationSeconds;
    const recordedMinutes = Math.max(1, Math.round(loggedSeconds / 60));

    stopTimerAlarm();
    setAlarmRinging(false);
    setIsTimerRunning(false);
    setTimerEndsAtMs(null);
    void clearActiveTimerNotifications();
    void releaseTimerWakeLock();

    setData((prev) => ({
      ...prev,
      isSampleData: false,
      focusSessions: [
        {
          id: `fs-${Date.now()}`,
          date: getTodayIso(),
          minutes: recordedMinutes,
          goalId: linkedGoalId || undefined,
          completedAt: new Date().toISOString(),
        },
        ...prev.focusSessions,
      ],
    }));
    setSecondsLeft(totalDurationSeconds);
    showToast(`${formatDurationLabelFa(loggedSeconds)} تمرکز به آمار امروز اضافه شد.`);
  };

  const handleUpdateModeDurations = (nextDurations: ModeDurationsSeconds) => {
    stopTimerAlarm();
    setAlarmRinging(false);
    setIsTimerRunning(false);
    setTimerEndsAtMs(null);
    void clearActiveTimerNotifications();
    void releaseTimerWakeLock();

    setModeDurations(nextDurations);
    const activeDuration = nextDurations[timerMode];
    setTotalDurationSeconds(activeDuration);
    setSecondsLeft(activeDuration);

    setData((prev) => ({
      ...prev,
      timerSettings: {
        focusMinutes: Math.min(120, Math.max(1, Math.round(nextDurations.focus / 60))),
        shortBreakMinutes: Math.min(60, Math.max(1, Math.round(nextDurations.shortBreak / 60))),
        longBreakMinutes: Math.min(60, Math.max(1, Math.round(nextDurations.longBreak / 60))),
      },
    }));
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
    stopTimerAlarm();
    setAlarmRinging(false);
    setIsTimerRunning(false);
    setTimerEndsAtMs(null);
    setData(imported);
    const nextDurations: ModeDurationsSeconds = {
      focus: clampTotalSeconds(imported.timerSettings.focusMinutes * 60),
      shortBreak: clampTotalSeconds(imported.timerSettings.shortBreakMinutes * 60),
      longBreak: clampTotalSeconds(imported.timerSettings.longBreakMinutes * 60),
    };
    setModeDurations(nextDurations);
    setTimerMode('focus');
    setTotalDurationSeconds(nextDurations.focus);
    setSecondsLeft(nextDurations.focus);
    showToast('فایل پشتیبان با موفقیت بازیابی شد.');
  };

  const handleClearAllData = () => {
    stopTimerAlarm();
    setAlarmRinging(false);
    setIsTimerRunning(false);
    setTimerEndsAtMs(null);
    const empty = createEmptyData(data.theme);
    setData(empty);
    const nextDurations: ModeDurationsSeconds = {
      focus: empty.timerSettings.focusMinutes * 60,
      shortBreak: empty.timerSettings.shortBreakMinutes * 60,
      longBreak: empty.timerSettings.longBreakMinutes * 60,
    };
    setModeDurations(nextDurations);
    setTimerMode('focus');
    setTotalDurationSeconds(nextDurations.focus);
    setSecondsLeft(nextDurations.focus);
    setLinkedGoalId('');
    showToast('تمام داده‌ها پاک شد. اکنون می‌توانید اطلاعات خود را ثبت کنید.');
  };

  const handleRestoreSampleData = () => {
    stopTimerAlarm();
    setAlarmRinging(false);
    setIsTimerRunning(false);
    setTimerEndsAtMs(null);
    const sample = { ...createSampleData(), theme: data.theme };
    setData(sample);
    const nextDurations: ModeDurationsSeconds = {
      focus: sample.timerSettings.focusMinutes * 60,
      shortBreak: sample.timerSettings.shortBreakMinutes * 60,
      longBreak: sample.timerSettings.longBreakMinutes * 60,
    };
    setModeDurations(nextDurations);
    setTimerMode('focus');
    setTotalDurationSeconds(nextDurations.focus);
    setSecondsLeft(nextDurations.focus);
    showToast('داده‌های نمونه با موفقیت بارگذاری شد.');
  };

  const handleSplashFinish = useCallback(() => {
    setShowSplash(false);
  }, []);

  const linkedGoalTitle = useMemo(
    () => data.goals.find((g) => g.id === linkedGoalId)?.title,
    [data.goals, linkedGoalId]
  );

  const isDynamicIslandVisible =
    isTimerRunning ||
    alarmRinging ||
    (!isTimerRunning && secondsLeft > 0 && secondsLeft < totalDurationSeconds);

  return (
    <>
      {showSplash && <SplashScreen theme={data.theme} onFinish={handleSplashFinish} />}

      <DynamicIslandTimer
        mode={timerMode}
        secondsLeft={secondsLeft}
        totalSeconds={totalDurationSeconds}
        isRunning={isTimerRunning}
        alarmRinging={alarmRinging}
        completedDurationSeconds={completedDurationSeconds}
        linkedGoalTitle={linkedGoalTitle}
        notificationStatus={notificationStatus}
        showJumpToFocus={activeTab !== 'focus'}
        onToggleRun={handleToggleTimerRun}
        onReset={handleResetTimer}
        onDismissAlarm={handleDismissAlarm}
        onRestartAfterAlarm={handleRestartAfterAlarm}
        onOpenFocusTab={() => setActiveTab('focus')}
        onRequestNotificationPermission={handleRequestNotificationPermission}
      />

      <Layout
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        theme={data.theme}
        onToggleTheme={handleToggleTheme}
        onOpenQuickTransaction={handleOpenQuickTx}
        activeTimerSeconds={isTimerRunning ? secondsLeft : null}
        dynamicIslandActive={isDynamicIslandVisible}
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
            modeDurations={modeDurations}
            timerMode={timerMode}
            totalDurationSeconds={totalDurationSeconds}
            secondsLeft={secondsLeft}
            isRunning={isTimerRunning}
            alarmRinging={alarmRinging}
            notificationStatus={notificationStatus}
            linkedGoalId={linkedGoalId}
            onSelectTimerMode={handleSelectTimerMode}
            onSetCustomDuration={handleSetCustomDuration}
            onToggleRun={handleToggleTimerRun}
            onResetTimer={handleResetTimer}
            onDismissAlarm={handleDismissAlarm}
            onRequestNotificationPermission={handleRequestNotificationPermission}
            onCompleteFocusEarly={handleCompleteFocusEarly}
            onChangeLinkedGoal={setLinkedGoalId}
            onUpdateModeDurations={handleUpdateModeDurations}
            onAddGoal={handleAddGoal}
            onDeleteGoal={handleDeleteGoal}
            onToggleMilestone={handleToggleMilestone}
            onAddMilestone={handleAddMilestone}
            onDeleteMilestone={handleDeleteMilestone}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            data={data}
            tactilePrefs={tactilePrefs}
            onSetTheme={handleSetTheme}
            onUpdateTactilePrefs={handleUpdateTactilePrefs}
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
  );
}
