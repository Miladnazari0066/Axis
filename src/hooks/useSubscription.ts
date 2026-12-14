import { useCallback, useEffect, useState } from 'react';
import type {
  SubscriptionContextResponse,
  VerifyAccessResponse,
} from '../types/subscription';
import {
  activateTrial,
  fetchOptionalSubscriptionStatus,
  getSubscriptionIntegrationMode,
  getSupabaseConfigStatus,
  SupabaseSubscriptionError,
  type SubscriptionIntegrationMode,
  type SupabaseConfigStatus,
  verifyOptionalSubscriptionAccess,
} from '../utils/subscriptionClient';

export interface UseSubscriptionState {
  mode: SubscriptionIntegrationMode;
  configStatus: SupabaseConfigStatus;
  context: SubscriptionContextResponse | null;
  loading: boolean;
  error: SupabaseSubscriptionError | null;
  refresh: () => Promise<SubscriptionContextResponse | null>;
  startTrial: () => Promise<SubscriptionContextResponse | null>;
  checkAccess: (action?: string) => Promise<VerifyAccessResponse | null>;
}

/**
 * Optional subscription hook ready for future UI integration.
 * When Supabase environment variables or Telegram initData are absent,
 * it operates cleanly in non-blocking local mode without making network calls.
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
      const result = await fetchOptionalSubscriptionStatus();
      setMode(result.mode);
      setConfigStatus(result.configStatus);
      setContext(result.data);
      return result.data;
    } catch (err) {
      const normalized =
        err instanceof SupabaseSubscriptionError
          ? err
          : new SupabaseSubscriptionError('UNKNOWN_ERROR', 'خطا در بررسی وضعیت اشتراک.');
      setError(normalized);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const startTrial = useCallback(async (): Promise<SubscriptionContextResponse | null> => {
    setLoading(true);
    setError(null);
    try {
      const updated = await activateTrial();
      setMode('live');
      setConfigStatus(getSupabaseConfigStatus());
      setContext(updated);
      return updated;
    } catch (err) {
      const normalized =
        err instanceof SupabaseSubscriptionError
          ? err
          : new SupabaseSubscriptionError('UNKNOWN_ERROR', 'خطا در فعال‌سازی دوره آزمایشی.');
      setError(normalized);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const checkAccess = useCallback(
    async (action = 'general_access'): Promise<VerifyAccessResponse | null> => {
      setError(null);
      try {
        const result = await verifyOptionalSubscriptionAccess(action);
        setMode(result.mode);
        setConfigStatus(result.configStatus);
        return result.data;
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
    checkAccess,
  };
}
