import {
  AlertTriangle,
  Database,
  Download,
  Moon,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
  Vibrate,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import type { AppData, ThemeMode } from '../types/finance';
import { validateImportedBackup } from '../utils/calculations';
import { getTodayIso, toPersianDigits } from '../utils/format';
import { triggerTactileFeedback, type TactilePreferences } from '../utils/tactileFeedback';

interface SettingsViewProps {
  data: AppData;
  tactilePrefs: TactilePreferences;
  onSetTheme: (theme: ThemeMode) => void;
  onUpdateTactilePrefs: (patch: Partial<TactilePreferences>) => void;
  onImportBackup: (imported: AppData) => void;
  onClearAllData: () => void;
  onRestoreSampleData: () => void;
}

export function SettingsView({
  data,
  tactilePrefs,
  onSetTheme,
  onUpdateTactilePrefs,
  onImportBackup,
  onClearAllData,
  onRestoreSampleData,
}: SettingsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importError, setImportError] = useState('');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const handleExportJson = () => {
    const payload = JSON.stringify(data, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `axis-backup-${getTodayIso()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    setImportError('');
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const checked = validateImportedBackup(parsed);
      if (!checked.valid || !checked.data) {
        setImportError(checked.error ?? 'فایل پشتیبان معتبر نیست.');
      } else {
        onImportBackup(checked.data);
      }
    } catch {
      setImportError('خطا در خواندن فایل JSON. لطفاً یک فایل پشتیبان سالم انتخاب کنید.');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      {/* Appearance Section */}
      <section className="clay-card p-6 space-y-4">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">ظاهر و تم رنگی</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            بین حالت روشن (کلی‌مورفیسم پاستلی) و حالت تاریک جابه‌جا شوید.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => onSetTheme('light')}
            aria-pressed={data.theme === 'light'}
            className={`p-4 rounded-2xl text-right flex items-center gap-3.5 ${
              data.theme === 'light'
                ? 'clay-row ring-2 ring-violet-500/60'
                : 'clay-inset opacity-85 hover:opacity-100'
            }`}
          >
            <div className="w-11 h-11 rounded-2xl clay-tile-butter text-amber-600 flex items-center justify-center shrink-0">
              <Sun className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-slate-900 dark:text-white">حالت روشن</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                کلی‌مورفیسم روشن با رنگ‌های پاستلی
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSetTheme('dark')}
            aria-pressed={data.theme === 'dark'}
            className={`p-4 rounded-2xl text-right flex items-center gap-3.5 ${
              data.theme === 'dark'
                ? 'clay-row ring-2 ring-violet-500/60'
                : 'clay-inset opacity-85 hover:opacity-100'
            }`}
          >
            <div className="w-11 h-11 rounded-2xl clay-tile-lavender text-violet-600 dark:text-violet-300 flex items-center justify-center shrink-0">
              <Moon className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-slate-900 dark:text-white">حالت تاریک</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                کلی‌مورفیسم سرمه‌ای برای محیط‌های کم‌نور
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* Tactile & Audio Button Feedback */}
      <section className="clay-card p-6 space-y-4">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
            بازخورد لمسی و صوتی دکمه‌ها
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            هنگام لمس دکمه‌ها یک ویبره ریز و صدای کلیک بسیار ملایم اجرا می‌شود تا حس فشار دادن دکمه
            واقعی ایجاد شود.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            data-tactile="light"
            aria-pressed={tactilePrefs.hapticEnabled}
            onClick={() => {
              const nextEnabled = !tactilePrefs.hapticEnabled;
              onUpdateTactilePrefs({ hapticEnabled: nextEnabled });
              if (nextEnabled) {
                triggerTactileFeedback('light', { hapticEnabled: true, soundEnabled: false });
              }
            }}
            className={`p-4 rounded-2xl text-right flex items-center gap-3.5 ${
              tactilePrefs.hapticEnabled
                ? 'clay-row ring-2 ring-violet-500/60'
                : 'clay-inset opacity-85 hover:opacity-100'
            }`}
          >
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                tactilePrefs.hapticEnabled
                  ? 'clay-tile-mint text-emerald-600 dark:text-emerald-300'
                  : 'clay-inset text-slate-400 dark:text-slate-500'
              }`}
            >
              <Vibrate className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                  ویبره ریز دکمه‌ها
                </span>
                <span
                  className={`text-[11px] font-bold ${
                    tactilePrefs.hapticEnabled
                      ? 'text-emerald-600 dark:text-emerald-300'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {tactilePrefs.hapticEnabled ? 'فعال' : 'غیرفعال'}
                </span>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                لرزش بسیار ملایم در هر لمس
              </div>
            </div>
          </button>

          <button
            type="button"
            data-tactile="light"
            aria-pressed={tactilePrefs.soundEnabled}
            onClick={() => {
              const nextEnabled = !tactilePrefs.soundEnabled;
              onUpdateTactilePrefs({ soundEnabled: nextEnabled });
              if (nextEnabled) {
                triggerTactileFeedback('light', { hapticEnabled: false, soundEnabled: true });
              }
            }}
            className={`p-4 rounded-2xl text-right flex items-center gap-3.5 ${
              tactilePrefs.soundEnabled
                ? 'clay-row ring-2 ring-violet-500/60'
                : 'clay-inset opacity-85 hover:opacity-100'
            }`}
          >
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                tactilePrefs.soundEnabled
                  ? 'clay-tile-lavender text-violet-600 dark:text-violet-300'
                  : 'clay-inset text-slate-400 dark:text-slate-500'
              }`}
            >
              {tactilePrefs.soundEnabled ? (
                <Volume2 className="w-5 h-5" />
              ) : (
                <VolumeX className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                  صدای کلیک ریز دکمه‌ها
                </span>
                <span
                  className={`text-[11px] font-bold ${
                    tactilePrefs.soundEnabled
                      ? 'text-violet-600 dark:text-violet-300'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {tactilePrefs.soundEnabled ? 'فعال' : 'غیرفعال'}
                </span>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                صدای مکانیکی بسیار ملایم هنگام فشار
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* Backup & Restore (JSON Export / Import) */}
      <section className="clay-card p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              پشتیبان‌گیری و بازیابی داده‌ها (JSON)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              تمام اطلاعات شما به‌صورت خودکار در حافظه مرورگر (LocalStorage) ذخیره می‌شود. برای
              اطمینان بیشتر یا انتقال به دستگاه دیگر، خروجی JSON تهیه کنید.
            </p>
          </div>
          <div className="w-10 h-10 rounded-2xl clay-tile-mint text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
        </div>

        {/* Stored Data Summary */}
        <div className="clay-inset px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
          <span>{toPersianDigits(data.transactions.length)} تراکنش</span>
          <span aria-hidden="true">·</span>
          <span>{toPersianDigits(data.installments.length)} قسط</span>
          <span aria-hidden="true">·</span>
          <span>{toPersianDigits(data.savings.length)} قلک پس‌انداز</span>
          <span aria-hidden="true">·</span>
          <span>{toPersianDigits(data.goals.length)} هدف</span>
          <span aria-hidden="true">·</span>
          <span>{toPersianDigits(data.focusSessions.length)} جلسه تمرکز</span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl clay-btn-emerald text-sm font-bold"
          >
            <Download className="w-4 h-4" />
            خروجی گرفتن (Export JSON)
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="hidden"
            aria-label="انتخاب فایل پشتیبان JSON"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl clay-row text-slate-800 dark:text-slate-200 text-sm font-bold"
          >
            <Upload className="w-4 h-4" />
            بازیابی از فایل (Import JSON)
          </button>
        </div>

        {importError && (
          <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
            {importError}
          </p>
        )}
      </section>

      {/* Sample Data Management */}
      <section className="clay-card p-6 space-y-4">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
            مدیریت داده‌های نمونه
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            اگر آماده ثبت اطلاعات واقعی خود هستید، داده‌های نمونه را پاک کنید یا هر زمان خواستید
            دوباره داده‌های نمونه را بارگذاری کنید.
          </p>
        </div>

        {!confirmClearOpen ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl clay-tile-rose text-rose-700 dark:text-rose-200 text-sm font-bold"
            >
              <Trash2 className="w-4 h-4" />
              پاک کردن داده‌های نمونه
            </button>

            <button
              type="button"
              onClick={onRestoreSampleData}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl clay-row text-slate-700 dark:text-slate-200 text-sm font-bold"
            >
              <RotateCcw className="w-4 h-4" />
              بازنشانی داده‌های نمونه
            </button>
          </div>
        ) : (
          <div className="clay-tile-rose p-4 rounded-2xl space-y-3">
            <div className="flex items-start gap-2.5 text-sm text-rose-800 dark:text-rose-200 font-semibold">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <span>
                آیا مطمئن هستید؟ با تأیید این عملیات تمام تراکنش‌ها، اقساط، قلک‌ها و اهداف فعلی پاک
                می‌شوند تا با صفحه خالی شروع کنید.
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onClearAllData();
                  setConfirmClearOpen(false);
                }}
                className="px-4 py-2 rounded-xl clay-btn-rose text-xs font-bold"
              >
                بله، همه داده‌ها پاک شود
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="px-4 py-2 rounded-xl clay-row text-slate-700 dark:text-slate-200 text-xs font-bold"
              >
                انصراف
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
