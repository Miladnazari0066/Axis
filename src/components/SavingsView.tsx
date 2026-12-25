import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Pencil,
  PiggyBank,
  Plus,
  Trash2,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { SavingsColor, SavingsIconId, SavingsVault } from '../types/finance';
import { formatToman, parseNumericInput, toPersianDigits } from '../utils/format';
import { SavingsIcon } from './ui/CategoryIcon';
import { Modal } from './ui/Modal';

interface SavingsViewProps {
  savings: SavingsVault[];
  onSaveVault: (data: Omit<SavingsVault, 'id'>, existingId?: string) => void;
  onDeleteVault: (id: string) => void;
  onAdjustVault: (vaultId: string, mode: 'deposit' | 'withdraw', amount: number) => string | undefined;
}

const COLOR_STYLES: Record<
  SavingsColor,
  { stroke: string; bar: string; tileClass: string; text: string; label: string }
> = {
  emerald: {
    stroke: '#22C55E',
    bar: 'bg-emerald-500',
    tileClass: 'clay-tile-mint text-emerald-600 dark:text-emerald-300',
    text: 'text-emerald-600 dark:text-emerald-400',
    label: 'زمردی',
  },
  violet: {
    stroke: '#8B5CF6',
    bar: 'bg-violet-500',
    tileClass: 'clay-tile-lavender text-violet-600 dark:text-violet-300',
    text: 'text-violet-600 dark:text-violet-400',
    label: 'بنفش',
  },
  amber: {
    stroke: '#F59E0B',
    bar: 'bg-amber-500',
    tileClass: 'clay-tile-butter text-amber-600 dark:text-amber-300',
    text: 'text-amber-600 dark:text-amber-400',
    label: 'کهربایی',
  },
  sky: {
    stroke: '#38BDF8',
    bar: 'bg-sky-500',
    tileClass: 'clay-tile-sky text-sky-600 dark:text-sky-300',
    text: 'text-sky-600 dark:text-sky-400',
    label: 'آسمانی',
  },
  rose: {
    stroke: '#FB7185',
    bar: 'bg-rose-500',
    tileClass: 'clay-tile-rose text-rose-600 dark:text-rose-300',
    text: 'text-rose-600 dark:text-rose-400',
    label: 'سرخ',
  },
};

const ICON_OPTIONS: Array<{ id: SavingsIconId; label: string }> = [
  { id: 'shield', label: 'اضطراری' },
  { id: 'plane', label: 'سفر' },
  { id: 'laptop', label: 'تجهیزات' },
  { id: 'home', label: 'مسکن' },
  { id: 'car', label: 'خودرو' },
  { id: 'sparkles', label: 'سایر' },
];

const QUICK_AMOUNTS = [
  { value: 500_000, label: '۵۰۰ هزار' },
  { value: 1_000_000, label: '۱ میلیون' },
  { value: 5_000_000, label: '۵ میلیون' },
];

function ProgressRing({ percentage, strokeColor }: { percentage: number; strokeColor: string }) {
  const clamped = Math.min(100, Math.max(0, percentage));
  const radius = 28;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative w-18 h-18 shrink-0 flex items-center justify-center rounded-full clay-inset p-1">
      <svg className="w-full h-full -rotate-90" viewBox="0 0 68 68" aria-hidden="true">
        <circle
          cx="34"
          cy="34"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="6"
          className="text-slate-200/70 dark:text-slate-800"
        />
        <circle
          cx="34"
          cy="34"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-300"
        />
      </svg>
      <span className="absolute text-xs font-extrabold tabular-nums text-slate-900 dark:text-white">
        {toPersianDigits(clamped)}٪
      </span>
    </div>
  );
}

export function SavingsView({
  savings,
  onSaveVault,
  onDeleteVault,
  onAdjustVault,
}: SavingsViewProps) {
  const [vaultModalOpen, setVaultModalOpen] = useState(false);
  const [editingVault, setEditingVault] = useState<SavingsVault | null>(null);

  const [title, setTitle] = useState('');
  const [targetInput, setTargetInput] = useState('');
  const [currentInput, setCurrentInput] = useState('0');
  const [color, setColor] = useState<SavingsColor>('emerald');
  const [icon, setIcon] = useState<SavingsIconId>('shield');
  const [vaultError, setVaultError] = useState('');

  // Deposit / Withdraw modal state
  const [adjustState, setAdjustState] = useState<{
    vault: SavingsVault;
    mode: 'deposit' | 'withdraw';
  } | null>(null);
  const [adjustAmountInput, setAdjustAmountInput] = useState('');
  const [adjustError, setAdjustError] = useState('');

  const totalSaved = savings.reduce((sum, v) => sum + v.currentAmount, 0);
  const totalTarget = savings.reduce((sum, v) => sum + v.targetAmount, 0);
  const overallPercent =
    totalTarget > 0 ? Math.min(100, Math.round((totalSaved / totalTarget) * 100)) : 0;

  const openAddVault = () => {
    setEditingVault(null);
    setTitle('');
    setTargetInput('');
    setCurrentInput('0');
    setColor('emerald');
    setIcon('shield');
    setVaultError('');
    setVaultModalOpen(true);
  };

  const openEditVault = (vault: SavingsVault) => {
    setEditingVault(vault);
    setTitle(vault.title);
    setTargetInput(String(vault.targetAmount));
    setCurrentInput(String(vault.currentAmount));
    setColor(vault.color);
    setIcon(vault.icon);
    setVaultError('');
    setVaultModalOpen(true);
  };

  const handleVaultSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const targetAmount = parseNumericInput(targetInput);
    const currentAmount = parseNumericInput(currentInput || '0');

    if (!cleanTitle) {
      setVaultError('لطفاً عنوان قلک را وارد کنید.');
      return;
    }
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
      setVaultError('مبلغ هدف باید بزرگ‌تر از صفر باشد.');
      return;
    }
    if (!Number.isFinite(currentAmount) || currentAmount < 0) {
      setVaultError('مبلغ فعلی نمی‌تواند منفی باشد.');
      return;
    }

    onSaveVault(
      {
        title: cleanTitle,
        targetAmount: Math.round(targetAmount),
        currentAmount: Math.round(currentAmount),
        color,
        icon,
      },
      editingVault?.id
    );
    setVaultModalOpen(false);
  };

  const openAdjustModal = (vault: SavingsVault, mode: 'deposit' | 'withdraw') => {
    setAdjustState({ vault, mode });
    setAdjustAmountInput('');
    setAdjustError('');
  };

  const handleAdjustSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!adjustState) return;
    const amount = parseNumericInput(adjustAmountInput);
    if (!Number.isFinite(amount) || amount <= 0) {
      setAdjustError('لطفاً مبلغ معتبری بزرگ‌تر از صفر وارد کنید.');
      return;
    }
    const err = onAdjustVault(adjustState.vault.id, adjustState.mode, Math.round(amount));
    if (err) {
      setAdjustError(err);
      return;
    }
    setAdjustState(null);
  };

  return (
    <div className="axis-page-view space-y-6">
      {/* Top Overview Bento Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="clay-card p-5">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            کل مبلغ پس‌اندازشده
          </div>
          <div
            data-testid="savings-total-saved"
            className="mt-2 text-xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400"
          >
            {formatToman(totalSaved)}
          </div>
        </div>
        <div className="clay-card p-5">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            مجموع اهداف پس‌انداز
          </div>
          <div className="mt-2 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
            {formatToman(totalTarget)}
          </div>
        </div>
        <div className="clay-card p-5">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            پیشرفت کلی قلک‌ها
          </div>
          <div className="mt-2 flex items-center gap-3">
            <span className="text-xl font-extrabold tabular-nums text-violet-600 dark:text-violet-400">
              {toPersianDigits(overallPercent)}٪
            </span>
            <div className="flex-1 h-3 clay-inset p-0.5 overflow-hidden">
              <div
                className="h-full rounded-full bg-violet-500 transition-all duration-300"
                style={{ width: `${overallPercent}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Section Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
            قلک‌ها و اهداف مالی
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            برای هر هدف مالی یک قلک مجزا بسازید و پیشرفت آن را دنبال کنید.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddVault}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl clay-btn-emerald text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          ساخت قلک جدید
        </button>
      </div>

      {/* Savings Vault Cards */}
      {savings.length === 0 ? (
        <div className="clay-card p-12 text-center">
          <PiggyBank className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
            هنوز هیچ قلک پس‌اندازی نساخته‌اید.
          </p>
          <button
            type="button"
            onClick={openAddVault}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl clay-btn-emerald text-xs font-bold"
          >
            <Plus className="w-4 h-4" />
            ساخت اولین قلک
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {savings.map((vault) => {
            const palette = COLOR_STYLES[vault.color] ?? COLOR_STYLES.emerald;
            const percent =
              vault.targetAmount > 0
                ? Math.min(100, Math.round((vault.currentAmount / vault.targetAmount) * 100))
                : 0;
            const remaining = Math.max(0, vault.targetAmount - vault.currentAmount);

            return (
              <article
                key={vault.id}
                className="clay-card p-5 flex flex-col justify-between gap-5"
              >
                <div className="space-y-4">
                  {/* Top Row: Pastel Clay Tile + Title + Ring */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${palette.tileClass}`}
                      >
                        <SavingsIcon icon={vault.icon} className="w-5.5 h-5.5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug line-clamp-2">
                          {vault.title}
                        </h3>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditVault(vault)}
                            aria-label={`ویرایش قلک ${vault.title}`}
                            className="p-1.5 rounded-lg clay-inset text-slate-500 hover:text-violet-600 dark:text-slate-300 dark:hover:text-violet-300"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteVault(vault.id)}
                            aria-label={`حذف قلک ${vault.title}`}
                            className="p-1.5 rounded-lg clay-inset text-slate-500 hover:text-rose-600 dark:text-slate-300 dark:hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    <ProgressRing percentage={percent} strokeColor={palette.stroke} />
                  </div>

                  {/* Figures */}
                  <div className="clay-row p-3.5 space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs text-slate-500 dark:text-slate-400">جمع‌شده</span>
                      <span className={`text-base font-extrabold tabular-nums ${palette.text}`}>
                        {formatToman(vault.currentAmount)}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">هدف مالی</span>
                      <span className="font-bold tabular-nums text-slate-800 dark:text-slate-200">
                        {formatToman(vault.targetAmount)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full clay-inset p-0.5 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${palette.bar}`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {remaining > 0
                        ? `${formatToman(remaining)} تا رسیدن به هدف`
                        : 'به هدف این قلک رسیده‌اید!'}
                    </div>
                  </div>
                </div>

                {/* Quick Deposit / Withdraw Buttons */}
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => openAdjustModal(vault, 'deposit')}
                    aria-label={`واریز به پس‌انداز ${vault.title}`}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-2xl clay-btn-emerald text-xs font-bold whitespace-nowrap"
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
                    واریز به پس‌انداز
                  </button>
                  <button
                    type="button"
                    onClick={() => openAdjustModal(vault, 'withdraw')}
                    aria-label={`برداشت از ${vault.title}`}
                    disabled={vault.currentAmount <= 0}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-2xl clay-row text-slate-700 dark:text-slate-200 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold whitespace-nowrap"
                  >
                    <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />
                    برداشت
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Vault Modal */}
      <Modal
        open={vaultModalOpen}
        onClose={() => setVaultModalOpen(false)}
        title={editingVault ? 'ویرایش قلک پس‌انداز' : 'ساخت قلک پس‌انداز جدید'}
        description="نام هدف مالی، مبلغ هدف و موجودی اولیه این قلک را مشخص کنید."
      >
        <form onSubmit={handleVaultSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="vault-title"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              عنوان قلک
            </label>
            <input
              id="vault-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثلاً خرید دوربین عکاسی"
              className="w-full px-3.5 py-2.5 clay-inset text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="vault-target"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                مبلغ هدف (تومان)
              </label>
              <input
                id="vault-target"
                type="text"
                inputMode="numeric"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                placeholder="مثلاً ۵۰۰۰۰۰۰۰"
                className="w-full px-3.5 py-2.5 clay-inset text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>
            <div>
              <label
                htmlFor="vault-current"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                موجودی فعلی (تومان)
              </label>
              <input
                id="vault-current"
                type="text"
                inputMode="numeric"
                value={currentInput}
                onChange={(e) => setCurrentInput(e.target.value)}
                className="w-full px-3.5 py-2.5 clay-inset text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>
          </div>

          {/* Icon Selector */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              آیکون قلک
            </span>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {ICON_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setIcon(opt.id)}
                  className={`flex flex-col items-center gap-1 py-2.5 px-1 rounded-2xl text-[11px] font-bold ${
                    icon === opt.id
                      ? 'clay-btn-violet text-white'
                      : 'clay-row text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <SavingsIcon icon={opt.id} className="w-4 h-4" />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Color Selector */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              رنگ شاخص
            </span>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(COLOR_STYLES) as SavingsColor[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold ${
                    color === c
                      ? 'clay-btn-violet text-white'
                      : 'clay-row text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full border border-white/60"
                    style={{ backgroundColor: COLOR_STYLES[c].stroke }}
                  />
                  {COLOR_STYLES[c].label}
                </button>
              ))}
            </div>
          </div>

          {vaultError && (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {vaultError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setVaultModalOpen(false)}
              className="px-4 py-2.5 rounded-2xl clay-row text-slate-700 dark:text-slate-200 text-sm font-semibold"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-2xl clay-btn-emerald text-sm font-bold"
            >
              {editingVault ? 'ذخیره تغییرات' : 'ایجاد قلک'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Deposit / Withdraw Modal */}
      <Modal
        open={Boolean(adjustState)}
        onClose={() => setAdjustState(null)}
        title={
          adjustState?.mode === 'deposit'
            ? `واریز به «${adjustState.vault.title}»`
            : `برداشت از «${adjustState?.vault.title ?? ''}»`
        }
        description={
          adjustState
            ? `موجودی فعلی قلک: ${formatToman(adjustState.vault.currentAmount)}`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleAdjustSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="adjust-amount"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              مبلغ (تومان)
            </label>
            <input
              id="adjust-amount"
              type="text"
              inputMode="numeric"
              value={adjustAmountInput}
              onChange={(e) => {
                setAdjustAmountInput(e.target.value);
                if (adjustError) setAdjustError('');
              }}
              placeholder="مثلاً ۱۰۰۰۰۰۰"
              className="w-full px-3.5 py-2.5 clay-inset text-sm font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {QUICK_AMOUNTS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => {
                  setAdjustAmountInput(String(preset.value));
                  setAdjustError('');
                }}
                className="px-3 py-1.5 rounded-xl clay-row text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                + {preset.label} تومان
              </button>
            ))}
          </div>

          {adjustError && (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {adjustError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setAdjustState(null)}
              className="px-4 py-2.5 rounded-2xl clay-row text-slate-700 dark:text-slate-200 text-sm font-semibold"
            >
              انصراف
            </button>
            <button
              type="submit"
              className={`px-5 py-2.5 rounded-2xl text-sm font-bold ${
                adjustState?.mode === 'deposit' ? 'clay-btn-emerald' : 'clay-btn-rose'
              }`}
            >
              {adjustState?.mode === 'deposit' ? 'تأیید واریز' : 'تأیید برداشت'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
