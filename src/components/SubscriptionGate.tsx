import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react';
import { useSubscription } from '../hooks/useSubscription';
import { getTelegramInitData } from '../utils/telegram';
import { adminApprovePaymentRequest, adminRejectPaymentRequest, createPaymentRequest, fetchAdminPaymentRequests, type AdminPaymentRequest } from '../utils/subscriptionClient';

interface Props { children: ReactNode }

function formatRemainingTime(expirationTimestamp: number, now: number): string {
  const totalSeconds = Math.max(0, Math.floor((expirationTimestamp - now) / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) return `${days} روز و ${hours} ساعت`;
  if (hours > 0) return `${hours} ساعت و ${minutes} دقیقه`;
  return `${minutes} دقیقه`;
}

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
  const [selectedPlan, setSelectedPlan] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [paymentMessage, setPaymentMessage] = useState('');
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminMessage, setAdminMessage] = useState('');
  const [paymentQueue, setPaymentQueue] = useState<AdminPaymentRequest[]>([]);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const expirationTimestamp = subscription.context?.subscription.expirationTimestamp ?? null;

  useEffect(() => {
    if (!authorized || expirationTimestamp === null) return;
    setClockNow(Date.now());
    const timer = window.setInterval(() => setClockNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [authorized, expirationTimestamp]);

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
    const trialResult = await subscription.startTrialDetailed();
    if (!trialResult.context) {
      setMessage(trialResult.error
        ? `فعال‌سازی انجام نشد [${trialResult.error.code}]: ${trialResult.error.message}`
        : 'فعال‌سازی اشتراک آزمایشی انجام نشد.');
      setActionLoading(false);
      return;
    }
    const access = await subscription.checkAccess('general_access');
    setAuthorized(Boolean(access?.authorized));
    if (!access?.authorized) setMessage('اشتراک آزمایشی فعال شد، اما تأیید دسترسی از سرور ناموفق بود. دوباره بررسی کنید.');
    setActionLoading(false);
  };

  const paidPlans = subscription.context?.plans.filter(p => !p.isTrial) ?? [];
  const selectedPaidPlan = paidPlans.find(p => p.code === selectedPlan) ?? paidPlans[0];

  const submitPayment = async () => {
    if (!selectedPaidPlan || selectedPaidPlan.priceToman === null || selectedPaidPlan.priceToman <= 0) return;
    setPaymentBusy(true); setPaymentMessage('');
    try {
      if (!receiptFile) throw new Error('ابتدا تصویر یا PDF رسید پرداخت را انتخاب کنید.');
      const receiptBase64 = await new Promise<string>((resolve, reject) => {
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
      const result = await createPaymentRequest({ planCode: selectedPaidPlan.code, trackingNumber: trackingNumber.trim(), receiptBase64, receiptMimeType: receiptFile.type });
      setPaymentMessage(`درخواست شماره ${result.id} ثبت شد و در انتظار بررسی ادمین است.`);
      setTrackingNumber('');
      setReceiptFile(null);
    } catch (err) {
      setPaymentMessage(err instanceof Error ? err.message : 'ثبت درخواست پرداخت ناموفق بود.');
    } finally { setPaymentBusy(false); }
  };

  const loadAdminQueue = async () => {
    setAdminBusy(true); setAdminMessage('');
    try { setPaymentQueue(await fetchAdminPaymentRequests()); setAdminOpen(true); }
    catch (err) { setAdminMessage(err instanceof Error ? err.message : 'دریافت صف پرداخت ناموفق بود.'); }
    finally { setAdminBusy(false); }
  };

  const approvePayment = async (item: AdminPaymentRequest) => {
    if (!window.confirm(`پرداخت ${item.trackingNumber} تأیید و اشتراک فعال شود؟`)) return;
    setAdminBusy(true); setAdminMessage('');
    try { await adminApprovePaymentRequest(item); setPaymentQueue(rows => rows.filter(row => row.id !== item.id)); setAdminMessage('پرداخت تأیید و اشتراک فعال شد.'); }
    catch (err) { setAdminMessage(err instanceof Error ? err.message : 'تأیید پرداخت ناموفق بود.'); }
    finally { setAdminBusy(false); }
  };

  const rejectPayment = async (item: AdminPaymentRequest) => {
    if (!window.confirm(`درخواست ${item.trackingNumber} رد شود؟`)) return;
    setAdminBusy(true); setAdminMessage('');
    try { await adminRejectPaymentRequest(item.id, 'رد از پنل مدیریت AXIS'); setPaymentQueue(rows => rows.filter(row => row.id !== item.id)); setAdminMessage('درخواست پرداخت رد شد.'); }
    catch (err) { setAdminMessage(err instanceof Error ? err.message : 'رد پرداخت ناموفق بود.'); }
    finally { setAdminBusy(false); }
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

  if (authorized) {
    const currentSubscription = subscription.context?.subscription;
    const isTrial = currentSubscription?.subscriptionType === 'trial';
    const expiresAt = currentSubscription?.expirationTimestamp ?? null;
    return <>
      {expiresAt !== null && <div dir="rtl" className="mx-auto max-w-7xl px-4 pt-3">
        <section aria-label="وضعیت اشتراک" className="clay-row rounded-2xl border border-violet-200/70 dark:border-violet-800/60 p-3 sm:p-4 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">وضعیت اشتراک</p>
            <p className="font-bold text-sm text-slate-900 dark:text-white mt-1">{isTrial ? 'اشتراک آزمایشی ۷ روزه' : (currentSubscription?.planName ?? 'اشتراک فعال')}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">پایان اعتبار: {new Intl.DateTimeFormat('fa-IR', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(expiresAt))}</p>
          </div>
          <div className="text-left shrink-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">زمان باقی‌مانده</p>
            <p className="text-sm sm:text-base font-extrabold text-violet-700 dark:text-violet-300 mt-1 tabular-nums">{formatRemainingTime(expiresAt, clockNow)}</p>
          </div>
        </section>
      </div>}
      {children}
    </>;
  }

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
        <p className="text-xs text-slate-500 dark:text-slate-400">برای انتخاب، روی طرح موردنظر بزنید.</p>
        {subscription.context?.plans.filter(p => !p.isTrial).map(plan => {
          const isSelected = selectedPlan === plan.code || (!selectedPlan && plan.code === paidPlans[0]?.code);
          return (
            <button key={plan.code} type="button" aria-pressed={isSelected}
              onClick={() => setSelectedPlan(plan.code)}
              className={`w-full clay-row p-4 flex items-center justify-between gap-3 text-right rounded-2xl border-2 transition-colors ${isSelected ? 'border-violet-500 bg-violet-50/60 dark:bg-violet-950/30' : 'border-transparent'}`}>
              <div className="flex items-center gap-3">
                <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${isSelected ? 'border-violet-600' : 'border-slate-400'}`}>
                  {isSelected && <span className="w-2.5 h-2.5 rounded-full bg-violet-600" />}
                </span>
                <div>
                  <div className="font-bold text-sm text-slate-900 dark:text-white">{plan.name}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{plan.durationDays} روز</div>
                </div>
              </div>
              <div className="text-sm font-extrabold text-violet-700 dark:text-violet-300">{formatPrice(plan.priceToman)}</div>
            </button>
          );
        })}
      </div>

      {paidPlans.length > 0 && <section className="space-y-3">
        <h2 className="font-extrabold text-slate-900 dark:text-white">ثبت پرداخت</h2>
        <p className="text-xs leading-6 text-slate-500 dark:text-slate-400">پس از پرداخت، شماره پیگیری را وارد کنید. درخواست برای بررسی دستی ارسال می‌شود.</p>
        <select value={selectedPlan || paidPlans[0]?.code || ''} onChange={event => setSelectedPlan(event.target.value)} className="w-full clay-row rounded-xl p-3 bg-transparent text-sm">
          {paidPlans.map(plan => <option key={plan.code} value={plan.code}>{plan.name} — {plan.durationDays} روز — {formatPrice(plan.priceToman)}</option>)}
        </select>
        <input value={trackingNumber} onChange={event => setTrackingNumber(event.target.value)} maxLength={64} placeholder="شماره پیگیری بانکی" className="w-full clay-row rounded-xl p-3 bg-transparent text-sm" />
        <label className="block text-xs text-slate-600 dark:text-slate-300">تصویر یا PDF رسید (حداکثر ۵ مگابایت)
          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={event => { const file = event.target.files?.[0] ?? null; if (file && (file.size > 5 * 1024 * 1024 || !['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type))) { setReceiptFile(null); setPaymentMessage('فایل باید JPG، PNG، WebP یا PDF و حداکثر ۵ مگابایت باشد.'); event.target.value = ''; return; } setReceiptFile(file); setPaymentMessage(''); }} className="mt-2 block w-full text-xs" />
        </label>
        {receiptFile && <p className="text-xs text-emerald-600">فایل انتخاب‌شده: {receiptFile.name}</p>}
        <button type="button" disabled={paymentBusy || !selectedPaidPlan || selectedPaidPlan.priceToman === null || selectedPaidPlan.priceToman <= 0 || trackingNumber.trim().length < 4 || !receiptFile}
          onClick={() => void submitPayment()} className="w-full clay-btn-violet rounded-2xl py-3 font-bold disabled:opacity-50">
          {paymentBusy ? 'در حال ثبت...' : 'ثبت درخواست پرداخت'}
        </button>
        {paymentMessage && <p role="status" className="text-xs leading-6 text-slate-600 dark:text-slate-300">{paymentMessage}</p>}
      </section>}

      <section className="border-t border-slate-200 dark:border-slate-700 pt-4 space-y-3">
        <button type="button" onClick={() => adminOpen ? setAdminOpen(false) : void loadAdminQueue()} disabled={adminBusy}
          className="w-full clay-row rounded-2xl py-3 font-bold text-sm disabled:opacity-50">
          {adminBusy ? 'در حال بررسی...' : adminOpen ? 'بستن پنل مدیریت' : 'ورود به صف بررسی ادمین'}
        </button>
        {adminMessage && <p role="status" className="text-xs leading-6 text-slate-600 dark:text-slate-300">{adminMessage}</p>}
        {adminOpen && <div className="space-y-3">
          <div className="flex items-center justify-between"><h3 className="font-bold text-sm">درخواست‌های در انتظار ({paymentQueue.length})</h3><button type="button" onClick={() => void loadAdminQueue()} className="text-xs text-violet-600">بروزرسانی</button></div>
          {paymentQueue.length === 0 && <p className="text-xs text-slate-500">درخواست پرداختی در انتظار بررسی نیست.</p>}
          {paymentQueue.map(item => <article key={item.id} className="clay-row rounded-xl p-3 space-y-2">
            <div className="flex justify-between gap-2 text-sm"><strong>#{item.id} · {item.planCode}</strong><strong>{formatPrice(item.amountToman)}</strong></div>
            <p className="text-xs text-slate-500">کاربر: {item.telegramUserId} · پیگیری: {item.trackingNumber}</p>
            {item.receiptUrl ? <a href={item.receiptUrl} target="_blank" rel="noreferrer" className="inline-block text-xs text-violet-600 underline">مشاهده رسید (لینک ۵ دقیقه‌ای)</a> : <p className="text-[11px] text-rose-500">رسید در دسترس نیست</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={adminBusy} onClick={() => void approvePayment(item)} className="rounded-xl py-2 bg-emerald-600 text-white text-xs font-bold disabled:opacity-50">تأیید و فعال‌سازی</button>
              <button type="button" disabled={adminBusy} onClick={() => void rejectPayment(item)} className="rounded-xl py-2 bg-rose-600 text-white text-xs font-bold disabled:opacity-50">رد درخواست</button>
            </div>
          </article>)}
        </div>}
      </section>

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
