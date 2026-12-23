import { useEffect, useMemo, useState } from 'react';
import { Clock3, Crown, History, ShieldCheck, ShoppingBag } from 'lucide-react';
import { useSubscription } from '../hooks/useSubscription';
import { createPaymentRequest } from '../utils/subscriptionClient';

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

function formatPrice(value: number | null): string {
  return value === null ? 'قیمت نامشخص' : `${new Intl.NumberFormat('fa-IR').format(value)} تومان`;
}

export function ProfileView() {
  const subscription = useSubscription(true);
  const [now, setNow] = useState(Date.now());
  const [refreshMessage, setRefreshMessage] = useState('');
  const [selectedPlan, setSelectedPlan] = useState('sub_365d');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState('');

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
  const paidPlans = useMemo(
    () => subscription.context?.plans.filter(plan => !plan.isTrial && plan.priceToman !== null && plan.priceToman > 0) ?? [],
    [subscription.context?.plans]
  );
  const chosenPlan = paidPlans.find(plan => plan.code === selectedPlan) ?? paidPlans.find(plan => plan.code === 'sub_365d') ?? paidPlans[0];
  const remainingMs = current?.authorized && current.subscriptionType === 'paid' && expiration !== null
    ? Math.max(0, expiration - now)
    : 0;
  const remainingText = remainingMs > 0 ? formatRemaining(expiration!, now) : '';

  const submitPayment = async () => {
    if (!chosenPlan) {
      setPaymentMessage('در حال حاضر طرح قابل خریدی وجود ندارد.');
      return;
    }
    if (trackingNumber.trim().length < 4) {
      setPaymentMessage('شماره پیگیری باید حداقل ۴ نویسه باشد.');
      return;
    }
    if (!receiptFile) {
      setPaymentMessage('ابتدا تصویر یا PDF رسید پرداخت را انتخاب کنید.');
      return;
    }
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowedTypes.includes(receiptFile.type) || receiptFile.size > 5 * 1024 * 1024) {
      setPaymentMessage('فایل باید JPG، PNG، WebP یا PDF و حداکثر ۵ مگابایت باشد.');
      return;
    }

    const warning = remainingMs > 0
      ? `اشتراک فعلی شما ${remainingText} اعتبار دارد. اگر پرداخت تأیید شود، اشتراک فعلی جایگزین می‌شود و این زمان باقی‌مانده از بین می‌رود. اشتراک جدید از زمان تأیید ادمین شروع می‌شود، نه زمان ثبت درخواست.\n\nآیا با ثبت درخواست ${chosenPlan.name} به مبلغ ${formatPrice(chosenPlan.priceToman)} موافقید؟`
      : `پس از تأیید پرداخت توسط ادمین، اشتراک ${chosenPlan.name} فعال می‌شود و مدت آن از زمان تأیید محاسبه خواهد شد.\n\nدرخواست پرداخت ثبت شود؟`;
    if (!window.confirm(warning)) return;

    setPaymentBusy(true);
    setPaymentMessage('');
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const value = typeof reader.result === 'string' ? reader.result : '';
          const comma = value.indexOf(',');
          if (comma < 0) reject(new Error('خواندن فایل رسید ناموفق بود.'));
          else resolve(value.slice(comma + 1));
        };
        reader.onerror = () => reject(new Error('خواندن فایل رسید ناموفق بود.'));
        reader.readAsDataURL(receiptFile);
      });
      const result = await createPaymentRequest({
        planCode: chosenPlan.code,
        trackingNumber: trackingNumber.trim(),
        receiptBase64: base64,
        receiptMimeType: receiptFile.type,
      });
      setPaymentMessage(`درخواست پرداخت شماره ${result.id} ثبت شد و تا بررسی ادمین، اشتراک فعلی شما بدون تغییر باقی می‌ماند.`);
      setTrackingNumber('');
      setReceiptFile(null);
    } catch (error) {
      setPaymentMessage(error instanceof Error ? error.message : 'ثبت درخواست پرداخت ناموفق بود.');
    } finally {
      setPaymentBusy(false);
    }
  };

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

      <section className="clay-card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-5 h-5 text-violet-600" />
          <h2 className="font-extrabold text-slate-900 dark:text-white">خرید یا تمدید اشتراک</h2>
        </div>
        <p className="text-xs leading-6 text-slate-500 dark:text-slate-400">طرح را انتخاب کنید و اطلاعات پرداخت را ثبت کنید. اشتراک فعلی تا زمان تأیید پرداخت توسط ادمین تغییری نمی‌کند.</p>
        {paidPlans.length ? <>
          <div className="space-y-2">
            {paidPlans.map(plan => (
              <button key={plan.code} type="button" aria-pressed={chosenPlan?.code === plan.code} onClick={() => setSelectedPlan(plan.code)}
                className={`w-full clay-row rounded-xl p-3 flex items-center justify-between gap-3 text-right border-2 ${chosenPlan?.code === plan.code ? 'border-violet-500 bg-violet-50/60 dark:bg-violet-950/30' : 'border-transparent'}`}>
                <span>
                  <strong className="block text-sm text-slate-900 dark:text-white">{plan.name}</strong>
                  <span className="text-xs text-slate-500">{plan.durationDays} روز · {plan.description}</span>
                </span>
                <strong className="text-sm text-violet-700 dark:text-violet-300 whitespace-nowrap">{formatPrice(plan.priceToman)}</strong>
              </button>
            ))}
          </div>
          {remainingMs > 0 && <div className="rounded-xl border border-amber-400/50 bg-amber-50 dark:bg-amber-950/20 p-3 text-xs leading-6 text-amber-800 dark:text-amber-200">
            هشدار: اشتراک فعلی شما {remainingText} اعتبار دارد. در صورت تأیید خرید جدید، زمان باقی‌مانده حذف می‌شود و اشتراک جدید از زمان تأیید ادمین شروع خواهد شد.
          </div>}
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">شماره پیگیری بانکی
            <input value={trackingNumber} onChange={event => setTrackingNumber(event.target.value)} maxLength={64} placeholder="شماره پیگیری پرداخت" className="mt-2 w-full clay-row rounded-xl p-3 bg-transparent text-sm" />
          </label>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">تصویر یا PDF رسید (حداکثر ۵ مگابایت)
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={event => { const file = event.target.files?.[0] ?? null; setReceiptFile(file); setPaymentMessage(''); }} className="mt-2 block w-full text-xs" />
          </label>
          <button type="button" onClick={() => void submitPayment()} disabled={paymentBusy || !chosenPlan} className="w-full clay-btn-violet rounded-xl py-3 font-bold disabled:opacity-50">
            {paymentBusy ? 'در حال ثبت درخواست...' : `ثبت درخواست خرید · ${chosenPlan ? formatPrice(chosenPlan.priceToman) : ''}`}
          </button>
        </> : <p className="text-sm text-slate-500">در حال حاضر طرح قابل خریدی از سرور دریافت نشد.</p>}
        {paymentMessage && <p role="status" aria-live="polite" className="text-xs leading-6 text-slate-600 dark:text-slate-300">{paymentMessage}</p>}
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
              <span className="text-xs text-slate-500">{item.eventType === 'revoked' ? 'جایگزین‌شده' : item.eventType}</span>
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
