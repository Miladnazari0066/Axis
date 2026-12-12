import { useEffect, useState, type FormEvent } from 'react';
import { getCategoriesForType } from '../data/categories';
import type { CategoryId, Transaction, TransactionType } from '../types/finance';
import { formatToman, getTodayIso, parseNumericInput } from '../utils/format';
import { CategoryIcon } from './ui/CategoryIcon';
import { Modal } from './ui/Modal';

interface TransactionModalProps {
  open: boolean;
  editingTransaction: Transaction | null;
  preset?: { type: TransactionType; category: CategoryId } | null;
  onClose: () => void;
  onSave: (tx: Omit<Transaction, 'id'>, existingId?: string) => void;
}

export function TransactionModal({
  open,
  editingTransaction,
  preset,
  onClose,
  onSave,
}: TransactionModalProps) {
  const [type, setType] = useState<TransactionType>('expense');
  const [category, setCategory] = useState<CategoryId>('food');
  const [amountInput, setAmountInput] = useState('');
  const [date, setDate] = useState(getTodayIso());
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingTransaction) {
      setType(editingTransaction.type);
      setCategory(editingTransaction.category);
      setAmountInput(String(editingTransaction.amount));
      setDate(editingTransaction.date);
      setDescription(editingTransaction.description);
    } else {
      setType(preset?.type ?? 'expense');
      setCategory(preset?.category ?? 'food');
      setAmountInput('');
      setDate(getTodayIso());
      setDescription('');
    }
    setError('');
  }, [open, editingTransaction, preset]);

  const availableCategories = getCategoriesForType(type);
  const parsedAmount = parseNumericInput(amountInput);

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType);
    const nextCats = getCategoriesForType(nextType);
    if (!nextCats.some((c) => c.id === category)) {
      setCategory(nextCats[0].id);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('لطفاً مبلغ معتبر و بزرگ‌تر از صفر وارد کنید.');
      return;
    }
    const cleanDesc = description.trim();
    if (!cleanDesc) {
      setError('لطفاً عنوان یا توضیحات تراکنش را وارد کنید.');
      return;
    }
    if (!date) {
      setError('لطفاً تاریخ تراکنش را انتخاب کنید.');
      return;
    }

    onSave(
      {
        type,
        category,
        amount: Math.round(parsedAmount),
        date,
        description: cleanDesc,
        installmentId: editingTransaction?.installmentId,
      },
      editingTransaction?.id
    );
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingTransaction ? 'ویرایش تراکنش' : 'ثبت تراکنش جدید'}
      description="اطلاعات دریافتی یا پرداختی را وارد کنید تا به‌صورت خودکار در نمودارها و موجودی اعمال شود."
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Segmented Type Selector */}
        <div
          role="group"
          aria-label="نوع تراکنش"
          className="grid grid-cols-2 gap-1.5 p-1 clay-inset"
        >
          <button
            type="button"
            onClick={() => handleTypeChange('expense')}
            className={`py-2.5 rounded-xl text-sm font-bold ${
              type === 'expense'
                ? 'clay-btn-rose text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            پرداختی (هزینه)
          </button>
          <button
            type="button"
            onClick={() => handleTypeChange('income')}
            className={`py-2.5 rounded-xl text-sm font-bold ${
              type === 'income'
                ? 'clay-btn-emerald text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            دریافتی (درآمد)
          </button>
        </div>

        {/* Amount Input */}
        <div>
          <label
            htmlFor="tx-amount"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
          >
            مبلغ (تومان)
          </label>
          <input
            id="tx-amount"
            type="text"
            inputMode="numeric"
            value={amountInput}
            onChange={(e) => {
              setAmountInput(e.target.value);
              if (error) setError('');
            }}
            placeholder="مثلاً ۴۵۰۰۰۰"
            className="w-full px-3.5 py-2.5 clay-inset text-slate-900 dark:text-white text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-violet-500/40"
          />
          {Number.isFinite(parsedAmount) && parsedAmount > 0 && (
            <p className="mt-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-bold tabular-nums">
              معادل: {formatToman(parsedAmount)}
            </p>
          )}
        </div>

        {/* Category Icon Grid */}
        <div>
          <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
            دسته‌بندی
          </span>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {availableCategories.map((cat) => {
              const selected = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`flex flex-col items-center justify-center gap-1.5 py-2.5 px-2 rounded-2xl text-xs font-bold ${
                    selected
                      ? 'clay-btn-violet text-white'
                      : 'clay-row text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <CategoryIcon category={cat.id} className="w-4 h-4" />
                  <span className="truncate max-w-full">{cat.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Date & Description */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="tx-date"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              تاریخ
            </label>
            <input
              id="tx-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3.5 py-2.5 clay-inset text-slate-900 dark:text-white text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
          </div>
          <div>
            <label
              htmlFor="tx-desc"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              توضیحات
            </label>
            <input
              id="tx-desc"
              type="text"
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                if (error) setError('');
              }}
              placeholder="مثلاً خرید سوپرمارکت"
              className="w-full px-3.5 py-2.5 clay-inset text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
          </div>
        </div>

        {error && (
          <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-2xl clay-row text-slate-700 dark:text-slate-200 text-sm font-semibold"
          >
            انصراف
          </button>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-2xl clay-btn-emerald text-sm font-bold"
          >
            {editingTransaction ? 'ذخیره تغییرات' : 'ثبت تراکنش'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
