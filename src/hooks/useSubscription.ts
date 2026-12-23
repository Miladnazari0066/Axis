import { useCallback, useEffect, useState } from 'react';
import type {
  SubscriptionContextResponse,
  VerifyAccessResponse,
} from '../types/subscription';
import {
  activateTrial,
  fetchSubscriptionStatus,
  getSubscriptionIntegrationMode,
  getSupabaseConfigStatus,
  SupabaseSubscriptionError,
  type SubscriptionIntegrationMode,
  type SupabaseConfigStatus,
  verifySubscriptionAccess,
} from '../utils/subscriptionClient';

export interface UseSubscriptionState {
  mode: SubscriptionIntegrationMode;
  configStatus: SupabaseConfigStatus;
  context: SubscriptionContextResponse | null;
  loading: boolean;
  error: SupabaseSubscriptionError | null;
  refresh: () => Promise<SubscriptionContextResponse | null>;
  startTrial: () => Promise<SubscriptionContextResponse | null>;
  startTrialDetailed: () => Promise<{ context: SubscriptionContextResponse | null; error: SupabaseSubscriptionError | null }>;
  checkAccess: (action?: string) => Promise<VerifyAccessResponse | null>;
}

/**
 * Production subscription hook. Access checks are fail-closed: missing config,
 * missing Telegram initData, network failures, and backend errors never grant local access.
 */
export function useSubscription(autoFetch = false): UseSubscriptionState {
  const [configStatus, setConfigStatus] = useState<SupabaseConfigStatus>(() =>
    getSupabaseConfigStatus()
  );
  const [mode, setMode] = useState<SubscriptionIntegrationMode>(() =>
    getSubscriptionIntegrationMode()
  );
  const [context, setContext] = useState<SubscriptionContextResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<SupabaseSubscriptionError | null>(null);

  const refresh = useCallback(async (): Promise<SubscriptionContextResponse | null> => {
    setLoading(true);
    setError(null);
    try {
      const nextMode = getSubscriptionIntegrationMode();
      setMode(nextMode);
      setConfigStatus(getSupabaseConfigStatus());
      const result = await fetchSubscriptionStatus();
      setMode('live');
      setContext(result);
      return result;
    } catch (err) {
      const normalized =
        err instanceof SupabaseSubscriptionError
          ? err
          : new SupabaseSubscriptionError('UNKNOWN_ERROR', 'خطا در بررسی وضعیت اشتراک.');
      setContext(null);
      setError(normalized);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const startTrialDetailed = useCallback(async (): Promise<{ context: SubscriptionContextResponse | null; error: SupabaseSubscriptionError | null }> => {
    setLoading(true);
    setError(null);
    try {
      const updated = await activateTrial();
      setMode('live');
      setConfigStatus(getSupabaseConfigStatus());
      setContext(updated);
      return { context: updated, error: null };
    } catch (err) {
      const normalized =
        err instanceof SupabaseSubscriptionError
          ? err
          : new SupabaseSubscriptionError('UNKNOWN_ERROR', 'خطا در فعال‌سازی دوره آزمایشی.');
      setError(normalized);
      return { context: null, error: normalized };
    } finally {
      setLoading(false);
    }
  }, []);

  const startTrial = useCallback(async (): Promise<SubscriptionContextResponse | null> => {
    const result = await startTrialDetailed();
    return result.context;
  }, [startTrialDetailed]);

  const checkAccess = useCallback(
    async (action = 'general_access'): Promise<VerifyAccessResponse | null> => {
      setError(null);
      try {
        const nextMode = getSubscriptionIntegrationMode();
        setMode(nextMode);
        setConfigStatus(getSupabaseConfigStatus());
        const result = await verifySubscriptionAccess(action);
        setMode('live');
        return result;
      } catch (err) {
        const normalized =
          err instanceof SupabaseSubscriptionError
            ? err
            : new SupabaseSubscriptionError('UNKNOWN_ERROR', 'خطا در بررسی سطح دسترسی.');
        setError(normalized);
        return null;
      }
    },
    []
  );

  useEffect(() => {
    if (autoFetch) {
      void refresh();
    }
  }, [autoFetch, refresh]);

  return {
    mode,
    configStatus,
    context,
    loading,
    error,
    refresh,
    startTrial,
    startTrialDetailed,
    checkAccess,
  };
}
