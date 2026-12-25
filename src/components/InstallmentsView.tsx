import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { Installment } from '../types/finance';
import { getInstallmentStatus } from '../utils/calculations';
import { formatToman, parseNumericInput, toPersianDigits } from '../utils/format';
import { Modal } from './ui/Modal';

interface InstallmentsViewProps {
  installments: Installment[];
  onSaveInstallment: (data: Omit<Installment, 'id'>, existingId?: string) => void;
  onDeleteInstallment: (id: string) => void;
  onPayInstallment: (id: string) => void;
}

export function InstallmentsView({
  installments,
  onSaveInstallment,
  onDeleteInstallment,
  onPayInstallment,
}: InstallmentsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Installment | null>(null);

  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [totalCountInput, setTotalCountInput] = useState('12');
  const [paidCountInput, setPaidCountInput] = useState('0');
  const [dueDayInput, setDueDayInput] = useState('10');
  const [error, setError] = useState('');

  const now = new Date();

  const openAddModal = () => {
    setEditing(null);
    setTitle('');
    setAmountInput('');
    setTotalCountInput('12');
    setPaidCountInput('0');
    setDueDayInput('10');
    setError('');
    setModalOpen(true);
  };

  const openEditModal = (inst: Installment) => {
    setEditing(inst);
    setTitle(inst.title);
    setAmountInput(String(inst.amount));
    setTotalCountInput(String(inst.totalCount));
    setPaidCountInput(String(inst.paidCount));
    setDueDayInput(String(inst.dueDay));
    setError('');
    setModalOpen(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const amount = parseNumericInput(amountInput);
    const totalCount = parseNumericInput(totalCountInput);
    const paidCount = parseNumericInput(paidCountInput);
    const dueDay = parseNumericInput(dueDayInput);

    if (!cleanTitle) {
      setError('لطفاً عنوان وام یا قسط را وارد کنید.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('مبلغ هر قسط باید بزرگ‌تر از صفر باشد.');
      return;
    }
    if (!Number.isFinite(totalCount) || totalCount < 1 || totalCount > 360) {
      setError('تعداد کل اقساط باید بین ۱ تا ۳۶۰ باشد.');
      return;
    }
    if (!Number.isFinite(paidCount) || paidCount < 0 || paidCount > totalCount) {
      setError('تعداد اقساط پرداخت‌شده نمی‌تواند بیشتر از کل اقساط باشد.');
      return;
    }
    if (!Number.isFinite(dueDay) || dueDay < 1 || dueDay > 31) {
      setError('روز سررسید باید عددی بین ۱ تا ۳۱ باشد.');
      return;
    }

    onSaveInstallment(
      {
        title: cleanTitle,
        amount: Math.round(amount),
        totalCount: Math.round(totalCount),
        paidCount: Math.round(paidCount),
        dueDay: Math.round(dueDay),
        lastPaidMonth: editing?.lastPaidMonth,
      },
      editing?.id
    );
    setModalOpen(false);
  };

  const enriched = installments.map((inst) => ({
    inst,
    status: getInstallmentStatus(inst, now),
  }));

  const totalRemainingDebt = enriched.reduce((sum, item) => sum + item.status.remainingAmount, 0);
  const activeMonthlyCommitment = enriched
    .filter((item) => !item.status.isCompleted)
    .reduce((sum, item) => sum + item.inst.amount, 0);
  const unpaidThisMonthAmount = enriched
    .filter((item) => !item.status.isCompleted && !item.status.isPaidThisMonth)
    .reduce((sum, item) => sum + item.inst.amount, 0);

  return (
    <div className="axis-page-view space-y-6">
      {/* Top Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="clay-card p-5">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            باقی‌مانده این ماه
          </div>
          <div className="mt-2 text-xl font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
            {formatToman(unpaidThisMonthAmount)}
          </div>
        </div>
        <div className="clay-card p-5">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            تعهد اقساط ماهانه فعال
          </div>
          <div className="mt-2 text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
            {formatToman(activeMonthlyCommitment)}
          </div>
        </div>
        <div className="clay-card p-5">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            کل مبلغ باقی‌مانده وام‌ها
          </div>
          <div className="mt-2 text-xl font-extrabold tabular-nums text-rose-600 dark:text-rose-400">
            {formatToman(totalRemainingDebt)}
          </div>
        </div>
      </div>

      {/* Section Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
            فهرست وام‌ها و اقساط
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            با ثبت پرداخت هر ماه، یک تراکنش هزینه به‌صورت خودکار در لیست پرداختی‌ها ثبت می‌شود.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl clay-btn-emerald text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          ثبت قسط جدید
        </button>
      </div>

      {/* Installment Cards Grid */}
      {enriched.length === 0 ? (
        <div className="clay-card p-12 text-center">
          <CalendarClock className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
            هیچ وام یا قسطی ثبت نشده است.
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl clay-btn-emerald text-xs font-bold"
          >
            <Plus className="w-4 h-4" />
            افزودن اولین قسط
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {enriched.map(({ inst, status }) => {
            const isOverdue = status.urgency === 'overdue';
            const isDueSoon = status.urgency === 'due_soon';

            return (
              <article
                key={inst.id}
                className={`clay-card p-5 flex flex-col justify-between gap-4 ${
                  isOverdue
                    ? 'ring-2 ring-rose-500/45'
                    : isDueSoon
                    ? 'ring-2 ring-amber-500/45'
                    : ''
                }`}
              >
                <div className="space-y-4">
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                          status.isCompleted || status.isPaidThisMonth
                            ? 'clay-tile-mint text-emerald-600 dark:text-emerald-300'
                            : isOverdue
                            ? 'clay-tile-rose text-rose-600 dark:text-rose-300'
                            : isDueSoon
                            ? 'clay-tile-butter text-amber-600 dark:text-amber-300'
                            : 'clay-tile-lavender text-violet-600 dark:text-violet-300'
                        }`}
                      >
                        <CalendarClock className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                          {inst.title}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span>سررسید روز {toPersianDigits(inst.dueDay)} هر ماه</span>
                          <span aria-hidden="true">·</span>
                          {status.isCompleted ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              تسویه کامل شده
                            </span>
                          ) : status.isPaidThisMonth ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              قسط این ماه پرداخت شد
                            </span>
                          ) : isOverdue ? (
                            <span className="text-rose-600 dark:text-rose-400 font-bold inline-flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              هشدار سررسید ({toPersianDigits(Math.abs(status.daysUntilDue))} روز
                              گذشته)
                            </span>
                          ) : isDueSoon ? (
                            <span className="text-amber-600 dark:text-amber-400 font-bold inline-flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              نزدیک به سررسید (
                              {status.daysUntilDue === 0
                                ? 'امروز'
                                : `${toPersianDigits(status.daysUntilDue)} روز مانده`}
                              )
                            </span>
                          ) : (
                            <span>{toPersianDigits(status.daysUntilDue)} روز تا سررسید</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(inst)}
                        aria-label={`ویرایش قسط ${inst.title}`}
                        className="p-2 rounded-xl clay-inset text-slate-500 hover:text-violet-600 dark:text-slate-300 dark:hover:text-violet-300"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteInstallment(inst.id)}
                        aria-label={`حذف قسط ${inst.title}`}
                        className="p-2 rounded-xl clay-inset text-slate-500 hover:text-rose-600 dark:text-slate-300 dark:hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Numbers Row */}
                  <div className="grid grid-cols-2 gap-3 clay-row p-3.5">
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">مبلغ هر قسط</div>
                      <div className="mt-1 text-sm sm:text-base font-extrabold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                        {formatToman(inst.amount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        مبلغ کل باقی‌مانده
                      </div>
                      <div className="mt-1 text-sm sm:text-base font-extrabold tabular-nums text-rose-600 dark:text-rose-400 whitespace-nowrap">
                        {formatToman(status.remainingAmount)}
                      </div>
                    </div>
                  </div>

                  {/* Clay Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-300 font-semibold tabular-nums">
                        {toPersianDigits(inst.paidCount)} از {toPersianDigits(inst.totalCount)} قسط
                        پرداخت شده
                      </span>
                      <span className="font-extrabold tabular-nums text-slate-900 dark:text-white">
                        {toPersianDigits(status.progressPercent)}٪
                      </span>
                    </div>
                    <div className="h-3 w-full clay-inset p-0.5 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          status.isCompleted
                            ? 'bg-emerald-500'
                            : isOverdue
                            ? 'bg-rose-500'
                            : isDueSoon
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${status.progressPercent}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="pt-2 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {status.remainingCount > 0
                      ? `${toPersianDigits(status.remainingCount)} قسط باقی‌مانده`
                      : 'همه اقساط پرداخت شد'}
                  </span>
                  <button
                    type="button"
                    disabled={status.isCompleted || status.isPaidThisMonth}
                    onClick={() => onPayInstallment(inst.id)}
                    className={`px-4 py-2.5 rounded-2xl text-xs font-bold whitespace-nowrap ${
                      status.isCompleted || status.isPaidThisMonth
                        ? 'clay-inset text-slate-400 dark:text-slate-500 cursor-not-allowed'
                        : 'clay-btn-emerald'
                    }`}
                  >
                    {status.isCompleted
                      ? 'تسویه شده'
                      : status.isPaidThisMonth
                      ? 'پرداخت این ماه ثبت شد'
                      : 'ثبت پرداخت این ماه'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Installment Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'ویرایش قسط' : 'ثبت وام یا قسط جدید'}
        description="جزئیات قسط را وارد کنید تا سررسید و باقی‌مانده آن به‌صورت هوشمند ردیابی شود."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="inst-title"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              عنوان قسط یا وام
            </label>
            <input
              id="inst-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثلاً وام خرید خودرو"
              className="w-full px-3.5 py-2.5 clay-inset text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="inst-amount"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                مبلغ هر قسط (تومان)
              </label>
              <input
                id="inst-amount"
                type="text"
                inputMode="numeric"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="مثلاً ۳۵۰۰۰۰۰"
                className="w-full px-3.5 py-2.5 clay-inset text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>

            <div>
              <label
                htmlFor="inst-due"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                روز سررسید در ماه (۱ تا ۳۱)
              </label>
              <input
                id="inst-due"
                type="text"
                inputMode="numeric"
                value={dueDayInput}
                onChange={(e) => setDueDayInput(e.target.value)}
                className="w-full px-3.5 py-2.5 clay-inset text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="inst-total"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                تعداد کل اقساط
              </label>
              <input
                id="inst-total"
                type="text"
                inputMode="numeric"
                value={totalCountInput}
                onChange={(e) => setTotalCountInput(e.target.value)}
                className="w-full px-3.5 py-2.5 clay-inset text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>
            <div>
              <label
                htmlFor="inst-paid"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                تعداد پرداخت‌شده
              </label>
              <input
                id="inst-paid"
                type="text"
                inputMode="numeric"
                value={paidCountInput}
                onChange={(e) => setPaidCountInput(e.target.value)}
                className="w-full px-3.5 py-2.5 clay-inset text-sm tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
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
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 rounded-2xl clay-row text-slate-700 dark:text-slate-200 text-sm font-semibold"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-2xl clay-btn-emerald text-sm font-bold"
            >
              {editing ? 'ذخیره تغییرات' : 'ثبت قسط'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
