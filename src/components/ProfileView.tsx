import { useEffect, useState } from 'react';
import { Clock3, Crown, History, ShieldCheck } from 'lucide-react';
import { useSubscription } from '../hooks/useSubscription';

function formatRemaining(expiration: number, now: number): string {
  const seconds = Math.max(0, Math.floor((expiration - now) / 1000));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days} روز و ${hours} ساعت`;
  if (hours > 0) return `${hours} ساعت و ${minutes} دقیقه`;
  return `${minutes} دقیقه`;
}

function formatDate(timestamp: number): string {
  return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(timestamp));
}

export function ProfileView() {
  const subscription = useSubscription(true);
  const [now, setNow] = useState(Date.now());
  const [refreshMessage, setRefreshMessage] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleRefresh = async () => {
    setRefreshMessage('در حال دریافت آخرین وضعیت از سرور...');
    const result = await subscription.refresh();
    if (result) {
      setNow(Date.now());
      setRefreshMessage(`اطلاعات با موفقیت بروزرسانی شد · ${formatDate(result.checkedAt)}`);
    } else {
      setRefreshMessage('بروزرسانی ناموفق بود. اتصال تلگرام و اینترنت را بررسی و دوباره تلاش کنید.');
    }
  };



  const user = subscription.context?.user;
  const current = subscription.context?.subscription;
  const expiration = current?.expirationTimestamp ?? null;
  const displayName = [user?.firstName].filter(Boolean).join(' ') || 'کاربر AXIS';
  const initial = displayName.trim().charAt(0) || 'A';

  return (
    <div dir="rtl" className="space-y-5">
      <section className="clay-card p-5 sm:p-6 flex items-center gap-4">
        <div className="w-16 h-16 rounded-2xl clay-tile-lavender flex items-center justify-center text-2xl font-black text-violet-700 dark:text-violet-200">{initial}</div>
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">{displayName}</h2>
          {user?.username && <p className="text-sm text-slate-500 dark:text-slate-400 mt-1" dir="ltr">@{user.username}</p>}
          <p className="text-xs text-slate-400 mt-1">حساب کاربری تلگرام</p>
        </div>
      </section>

      <section className="clay-card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Crown className="w-5 h-5 text-violet-600" />
          <h2 className="font-extrabold text-slate-900 dark:text-white">اشتراک من</h2>
        </div>
        {subscription.loading && !current ? (
          <p className="text-sm text-slate-500">در حال دریافت اطلاعات اشتراک...</p>
        ) : subscription.error ? (
          <p role="alert" className="text-sm text-rose-600">{subscription.error.message}</p>
        ) : current ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-slate-500 dark:text-slate-400">وضعیت</span>
              <span className="text-sm font-bold text-emerald-600">{current.status === 'trial' ? 'اشتراک آزمایشی فعال' : current.status === 'active' ? 'اشتراک فعال' : current.status === 'expired' ? 'منقضی‌شده' : current.status === 'revoked' ? 'لغوشده' : 'بدون اشتراک'}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-slate-500 dark:text-slate-400">طرح</span>
              <span className="text-sm font-bold text-slate-900 dark:text-white">{current.subscriptionType === 'trial' ? 'اشتراک آزمایشی ۷ روزه' : current.planName ?? '—'}</span>
            </div>
            {current.startTimestamp !== null && <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-slate-500 dark:text-slate-400">شروع اشتراک</span>
              <span className="text-xs text-slate-700 dark:text-slate-300">{formatDate(current.startTimestamp)}</span>
            </div>}
            {expiration !== null && <>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-slate-500 dark:text-slate-400">پایان اعتبار</span>
                <span className="text-xs text-slate-700 dark:text-slate-300">{formatDate(expiration)}</span>
              </div>
              <div className="clay-tile-lavender rounded-2xl p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-violet-800 dark:text-violet-200"><Clock3 className="w-4 h-4" /> زمان باقی‌مانده</div>
                <strong className="text-sm text-violet-800 dark:text-violet-200 tabular-nums">{formatRemaining(expiration, now)}</strong>
              </div>
            </>}
          </>
        ) : <p className="text-sm text-slate-500">اطلاعات اشتراک در دسترس نیست.</p>}
        <button type="button" onClick={() => void handleRefresh()} disabled={subscription.loading} className="w-full clay-row rounded-xl py-2.5 text-sm font-bold text-violet-700 dark:text-violet-300 disabled:opacity-50">
          {subscription.loading ? 'در حال دریافت اطلاعات...' : 'بروزرسانی اطلاعات اشتراک'}
        </button>
        {refreshMessage && <p role="status" aria-live="polite" className="text-xs leading-6 text-slate-500 dark:text-slate-400">{refreshMessage}</p>}
      </section>

      <section className="clay-card p-5 space-y-3">
        <div className="flex items-center gap-2">
          <History className="w-5 h-5 text-violet-600" />
          <h2 className="font-extrabold text-slate-900 dark:text-white">سوابق اشتراک</h2>
        </div>
        {subscription.context?.history.length ? subscription.context.history.map(item => (
          <article key={item.id} className="clay-row rounded-xl p-3 space-y-1">
            <div className="flex justify-between gap-2 text-sm">
              <strong className="text-slate-800 dark:text-slate-100">{item.subscriptionType === 'trial' ? 'اشتراک آزمایشی' : item.planCode}</strong>
              <span className="text-xs text-slate-500">{item.eventType}</span>
            </div>
            <p className="text-xs text-slate-500">شروع: {formatDate(item.startTimestamp)}</p>
            <p className="text-xs text-slate-500">پایان: {formatDate(item.expirationTimestamp)}</p>
          </article>
        )) : <p className="text-sm text-slate-500">هنوز سابقه‌ای ثبت نشده است.</p>}
      </section>
      <p className="text-xs text-slate-400 flex items-center gap-2"><ShieldCheck className="w-4 h-4" /> اطلاعات حساب از اتصال امن تلگرام و سرور اشتراک دریافت می‌شود.</p>
    </div>
  );
}
