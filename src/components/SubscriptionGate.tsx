import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Clock3, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react';
import { useSubscription } from '../hooks/useSubscription';
import { getTelegramInitData } from '../utils/telegram';

interface Props { children: ReactNode }

function formatPrice(value: number | null): string {
  if (value === null) return 'قیمت به‌زودی اعلام می‌شود';
  if (value === 0) return 'رایگان';
  return `${new Intl.NumberFormat('fa-IR').format(value)} تومان`;
}

export function SubscriptionGate({ children }: Props) {
  const subscription = useSubscription(false);
  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [message, setMessage] = useState('');

  const check = useCallback(async () => {
    setChecking(true);
    setMessage('');
    setAuthorized(false);
    const context = await subscription.refresh();
    if (!context) {
      setMessage(subscription.error?.message ?? 'امکان دریافت وضعیت اشتراک وجود ندارد.');
      setChecking(false);
      return;
    }
    const access = await subscription.checkAccess('general_access');
    if (!access) {
      setMessage('اعتبار اشتراک از سرور تأیید نشد. لطفاً دوباره تلاش کنید.');
      setChecking(false);
      return;
    }
    setAuthorized(access.authorized);
    setChecking(false);
  }, [subscription.refresh, subscription.checkAccess]);

  useEffect(() => {
    if (!getTelegramInitData()) {
      setMessage('برای ورود امن، مینی‌اپ AXIS را از داخل ربات تلگرام باز کنید.');
      setChecking(false);
      return;
    }
    void check();
  }, [check]);

  const handleTrial = async () => {
    setActionLoading(true);
    setMessage('');
    const context = await subscription.startTrial();
    if (!context) {
      setMessage(subscription.error?.message ?? 'فعال‌سازی دوره آزمایشی انجام نشد.');
      setActionLoading(false);
      return;
    }
    const access = await subscription.checkAccess('general_access');
    setAuthorized(Boolean(access?.authorized));
    if (!access?.authorized) setMessage('دوره آزمایشی فعال شد، اما تأیید دسترسی از سرور ناموفق بود. دوباره بررسی کنید.');
    setActionLoading(false);
  };

  if (checking) {
    return <main className="min-h-screen flex items-center justify-center p-6" dir="rtl">
      <div className="clay-card max-w-sm w-full p-8 text-center space-y-4">
        <RefreshCw className="w-8 h-8 mx-auto animate-spin text-violet-600" />
        <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">در حال بررسی اشتراک</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">اعتبار دسترسی از سرور بررسی می‌شود.</p>
      </div>
    </main>;
  }

  if (authorized) return <>{children}</>;

  const configMissing = subscription.mode !== 'live';
  return <main className="min-h-screen flex items-center justify-center p-5 py-10" dir="rtl">
    <div className="clay-card max-w-lg w-full p-6 sm:p-8 space-y-6">
      <div className="text-center space-y-3">
        <div className="w-16 h-16 mx-auto rounded-3xl clay-tile-lavender flex items-center justify-center">
          <LockKeyhole className="w-8 h-8 text-violet-600 dark:text-violet-300" />
        </div>
        <h1 className="text-2xl font-black text-slate-900 dark:text-white">اشتراک AXIS</h1>
        <p className="text-sm leading-7 text-slate-500 dark:text-slate-400">
          برای دسترسی به امکانات برنامه، اشتراک فعال لازم است.
        </p>
      </div>

      {configMissing && <div className="clay-tile-rose rounded-2xl p-4 text-sm leading-6 text-rose-800 dark:text-rose-200">
        اتصال امن اشتراک آماده نیست. دسترسی تا زمان راه‌اندازی کامل سرور غیرفعال می‌ماند.
      </div>}

      {subscription.context?.subscription.trialEligible && subscription.context.plans.some(p => p.isTrial) && (
        <button type="button" disabled={actionLoading || configMissing}
          onClick={() => void handleTrial()}
          className="w-full clay-btn-violet rounded-2xl py-3.5 font-bold disabled:opacity-50">
          {actionLoading ? 'در حال فعال‌سازی...' : 'فعال‌سازی ۷ روز استفاده رایگان'}
        </button>
      )}

      <div className="space-y-3">
        <h2 className="font-extrabold text-slate-900 dark:text-white">طرح‌های اشتراک</h2>
        {subscription.context?.plans.filter(p => !p.isTrial).map(plan => (
          <div key={plan.code} className="clay-row p-4 flex items-center justify-between gap-3">
            <div>
              <div className="font-bold text-sm text-slate-900 dark:text-white">{plan.name}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{plan.durationDays} روز</div>
            </div>
            <div className="text-sm font-extrabold text-violet-700 dark:text-violet-300">{formatPrice(plan.priceToman)}</div>
          </div>
        ))}
      </div>

      {subscription.context?.subscription.status === 'active' || subscription.context?.subscription.status === 'trial' ? (
        <div className="text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> اشتراک فعال است؛ در حال تأیید دسترسی...
        </div>
      ) : null}

      {message && <div role="alert" className="text-sm text-rose-600 dark:text-rose-400 flex gap-2 leading-6">
        <AlertCircle className="w-5 h-5 shrink-0" /> {message}
      </div>}

      <button type="button" onClick={() => void check()} disabled={checking || actionLoading}
        className="w-full clay-row rounded-2xl py-3 font-bold text-sm text-slate-700 dark:text-slate-200 flex items-center justify-center gap-2 disabled:opacity-50">
        <RefreshCw className="w-4 h-4" /> بررسی دوباره وضعیت اشتراک
      </button>
      <p className="text-[11px] text-center text-slate-400 leading-5">
        <ShieldCheck className="w-3.5 h-3.5 inline ml-1" />
        اطلاعات مالی ذخیره‌شده روی دستگاه شما در این فرایند حذف یا بازنویسی نمی‌شود.
      </p>
    </div>
  </main>;
}
