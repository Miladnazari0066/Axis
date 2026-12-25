import { Pencil, Plus, Search, Trash2, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CATEGORIES, CATEGORY_MAP } from '../data/categories';
import type { CategoryId, Transaction, TransactionType } from '../types/finance';
import { formatJalaliDate, formatToman, toPersianDigits } from '../utils/format';
import { CategoryIcon } from './ui/CategoryIcon';

interface TransactionsViewProps {
  transactions: Transaction[];
  onAddNew: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (id: string) => void;
}

const CATEGORY_TILE_CLASS: Record<CategoryId, string> = {
  food: 'clay-tile-butter text-amber-700 dark:text-amber-300',
  transport: 'clay-tile-sky text-sky-700 dark:text-sky-300',
  housing: 'clay-tile-lavender text-violet-700 dark:text-violet-300',
  entertainment: 'clay-tile-rose text-rose-700 dark:text-rose-300',
  bills: 'clay-tile-peach text-orange-700 dark:text-orange-300',
  installment: 'clay-tile-peach text-orange-700 dark:text-orange-300',
  salary: 'clay-tile-mint text-emerald-700 dark:text-emerald-300',
  freelance: 'clay-tile-mint text-teal-700 dark:text-teal-300',
  other: 'clay-inset text-slate-600 dark:text-slate-300',
};

export function TransactionsView({
  transactions,
  onAddNew,
  onEdit,
  onDelete,
}: TransactionsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | CategoryId>('all');

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return [...transactions]
      .filter((tx) => {
        if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
        if (categoryFilter !== 'all' && tx.category !== categoryFilter) return false;
        if (query) {
          const catLabel = CATEGORY_MAP[tx.category]?.label ?? '';
          const matchDesc = tx.description.toLowerCase().includes(query);
          const matchCat = catLabel.toLowerCase().includes(query);
          if (!matchDesc && !matchCat) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, searchQuery, typeFilter, categoryFilter]);

  const summary = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of filtered) {
      if (tx.type === 'income') income += tx.amount;
      else expense += tx.amount;
    }
    return { income, expense, net: income - expense };
  }, [filtered]);

  return (
    <div className="axis-page-view space-y-5">
      {/* Filter Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="clay-card p-5 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              جمع دریافتی فیلترشده
            </div>
            <div className="mt-1.5 text-lg font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatToman(summary.income)}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl clay-tile-mint text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <ArrowDownLeft className="w-5 h-5" />
          </div>
        </div>

        <div className="clay-card p-5 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              جمع پرداختی فیلترشده
            </div>
            <div className="mt-1.5 text-lg font-extrabold tabular-nums text-rose-600 dark:text-rose-400">
              {formatToman(summary.expense)}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl clay-tile-rose text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
            <ArrowUpRight className="w-5 h-5" />
          </div>
        </div>

        <div className="clay-card p-5">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            تراز خالص ({toPersianDigits(filtered.length)} مورد)
          </div>
          <div
            className={`mt-1.5 text-lg font-extrabold tabular-nums ${
              summary.net >= 0
                ? 'text-slate-900 dark:text-white'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatToman(summary.net, { signed: true })}
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="clay-card p-4 flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        {/* Search */}
        <div className="relative flex-1 min-w-0">
          <Search
            className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجو در توضیحات یا دسته‌بندی..."
            aria-label="جستجوی تراکنش"
            className="w-full pr-10 pl-3.5 py-2.5 clay-inset text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/40"
          />
        </div>

        {/* Type Segmented Control */}
        <div
          role="group"
          aria-label="فیلتر نوع تراکنش"
          className="grid grid-cols-3 sm:inline-flex p-1 clay-inset shrink-0"
        >
          {(
            [
              { id: 'all', label: 'همه' },
              { id: 'income', label: 'دریافتی' },
              { id: 'expense', label: 'پرداختی' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTypeFilter(item.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap ${
                typeFilter === item.id
                  ? 'clay-btn-violet text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Category Select */}
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'all' | CategoryId)}
          aria-label="فیلتر دسته‌بندی"
          className="px-3.5 py-2.5 clay-inset text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-violet-500/40 shrink-0"
        >
          <option value="all">همه دسته‌بندی‌ها</option>
          {CATEGORIES.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.label}
            </option>
          ))}
        </select>
      </div>

      {/* Transactions Ledger List */}
      <div className="clay-card p-4 sm:p-5">
        {filtered.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
              {transactions.length === 0
                ? 'هنوز هیچ تراکنشی ثبت نشده است.'
                : 'هیچ تراکنشی با فیلترهای انتخاب‌شده پیدا نشد.'}
            </p>
            <div className="mt-4 flex items-center justify-center gap-3">
              {transactions.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setTypeFilter('all');
                    setCategoryFilter('all');
                  }}
                  className="px-4 py-2 rounded-xl clay-row text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  پاک کردن فیلترها
                </button>
              )}
              <button
                type="button"
                onClick={onAddNew}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl clay-btn-emerald text-xs font-bold"
              >
                <Plus className="w-4 h-4" />
                ثبت تراکنش جدید
              </button>
            </div>
          </div>
        ) : (
          <div data-testid="transactions-list" className="space-y-3">
            {filtered.map((tx) => {
              const meta = CATEGORY_MAP[tx.category] ?? CATEGORY_MAP.other;
              const isIncome = tx.type === 'income';
              const tileCls = CATEGORY_TILE_CLASS[tx.category] ?? CATEGORY_TILE_CLASS.other;

              return (
                <div
                  key={tx.id}
                  className="clay-row px-4 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 transition-transform hover:-translate-y-0.5"
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${tileCls}`}
                    >
                      <CategoryIcon category={tx.category} className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-sm text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 sm:truncate">
                        {tx.description}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="whitespace-nowrap">{meta.label}</span>
                        <span aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">{formatJalaliDate(tx.date)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
                          {isIncome ? (
                            <ArrowDownLeft className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <ArrowUpRight className="w-3 h-3 text-rose-500" />
                          )}
                          {isIncome ? 'دریافتی' : 'پرداختی'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-4 pt-2.5 sm:pt-0 border-t border-slate-200/60 dark:border-slate-700/40 sm:border-t-0 shrink-0">
                    <div
                      className={`text-sm sm:text-base font-extrabold tabular-nums whitespace-nowrap ${
                        isIncome
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatToman(isIncome ? tx.amount : -tx.amount, { signed: true })}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onEdit(tx)}
                        aria-label={`ویرایش تراکنش ${tx.description}`}
                        className="p-2 rounded-xl clay-inset text-slate-500 hover:text-violet-600 dark:text-slate-300 dark:hover:text-violet-300"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(tx.id)}
                        aria-label={`حذف تراکنش ${tx.description}`}
                        className="p-2 rounded-xl clay-inset text-slate-500 hover:text-rose-600 dark:text-slate-300 dark:hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
