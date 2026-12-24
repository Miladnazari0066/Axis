import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  Check,
  ChevronLeft,
  Flame,
  PiggyBank,
  Plus,
  Target,
  Timer,
  Utensils,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  CategoryId,
  FocusSession,
  Goal,
  Installment,
  NavTab,
  SavingsVault,
  ThemeMode,
  Transaction,
  TransactionType,
} from '../types/finance';
import {
  computeCategoryBreakdown,
  computeDashboardKpis,
  computeGoalProgress,
  computeMonthlyComparison,
  computeTodayFocusMinutes,
  getInstallmentStatus,
} from '../utils/calculations';
import { formatToman, getMonthKey, getTodayIso, toPersianDigits } from '../utils/format';

interface DashboardViewProps {
  transactions: Transaction[];
  installments: Installment[];
  savings: SavingsVault[];
  goals: Goal[];
  focusSessions: FocusSession[];
  theme: ThemeMode;
  onNavigate: (tab: NavTab) => void;
  onOpenQuickTransaction: (preset?: { type: TransactionType; category: CategoryId }) => void;
  onPayInstallment: (installmentId: string) => void;
}

interface BarTooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
}

interface CustomBarTooltipProps {
  active?: boolean;
  label?: string;
  payload?: BarTooltipPayloadItem[];
}

function CustomBarTooltip({ active, label, payload }: CustomBarTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div dir="rtl" className="clay-card px-4 py-3 text-xs space-y-1.5">
      <div className="font-bold text-slate-900 dark:text-slate-100">{label}</div>
      {payload.map((entry) => (
        <div key={entry.dataKey} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span
              className="w-2.5 h-2.5 rounded-sm inline-block"
              style={{ backgroundColor: entry.color }}
            />
            {entry.dataKey === 'income' ? 'دریافتی' : 'پرداختی'}
          </span>
          <span className="font-bold tabular-nums text-slate-900 dark:text-white">
            {formatToman(Number(entry.value ?? 0))}
          </span>
        </div>
      ))}
    </div>
  );
}

interface CustomPieTooltipProps {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    payload?: { color: string; percentage: number };
  }>;
}

function CustomPieTooltip({ active, payload }: CustomPieTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  return (
    <div dir="rtl" className="clay-card px-3.5 py-2.5 text-xs">
      <div className="font-bold text-slate-900 dark:text-slate-100 mb-0.5">{item.name}</div>
      <div className="tabular-nums text-slate-700 dark:text-slate-300">
        {formatToman(Number(item.value ?? 0))} · {toPersianDigits(item.payload?.percentage ?? 0)}٪
      </div>
    </div>
  );
}

interface CustomYAxisTickProps {
  x?: number;
  y?: number;
  payload?: { value: number };
  fill: string;
}

function CustomYAxisTick({ x = 0, y = 0, payload, fill }: CustomYAxisTickProps) {
  const val = Number(payload?.value ?? 0);
  const label = val === 0 ? '۰' : formatToman(val, { compact: true });
  return (
    <text
      x={x - 8}
      y={y + 4}
      textAnchor="start"
      fill={fill}
      fontSize={11}
      fontFamily="Vazirmatn, sans-serif"
      style={{ direction: 'rtl', unicodeBidi: 'plaintext' }}
    >
      {label}
    </text>
  );
}

export function DashboardView({
  transactions,
  installments,
  savings,
  goals,
  focusSessions,
  theme,
  onNavigate,
  onOpenQuickTransaction,
  onPayInstallment,
}: DashboardViewProps) {
  const now = new Date();
  const currentMonthKey = getMonthKey(getTodayIso(now));
  const kpis = computeDashboardKpis(transactions, installments, savings, now);
  const monthlyData = computeMonthlyComparison(transactions, 6, now);
  const categoryBreakdown = computeCategoryBreakdown(transactions, currentMonthKey);
  const todayFocus = computeTodayFocusMinutes(focusSessions, now);

  const upcomingInstallments = installments
    .map((inst) => ({ inst, status: getInstallmentStatus(inst, now) }))
    .filter(({ status }) => !status.isCompleted)
    .sort((a, b) => {
      if (a.status.isPaidThisMonth !== b.status.isPaidThisMonth) {
        return a.status.isPaidThisMonth ? 1 : -1;
      }
      return a.status.daysUntilDue - b.status.daysUntilDue;
    })
    .slice(0, 4);

  const netThisMonth = kpis.monthlyIncome - kpis.monthlyExpense;
  const axisTickColor = theme === 'dark' ? '#94A3B8' : '#64748B';
  const gridStrokeColor = theme === 'dark' ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.12)';

  const quickTiles = [
    {
      id: 'expense-food',
      label: 'ثبت هزینه خوراک',
      sub: 'ثبت سریع خرید',
      tileClass: 'clay-tile-peach',
      iconColor: 'text-orange-600 dark:text-orange-300',
      icon: Utensils,
      action: () => onOpenQuickTransaction({ type: 'expense', category: 'food' }),
    },
    {
      id: 'income-salary',
      label: 'ثبت درآمد جدید',
      sub: 'حقوق و فریلنس',
      tileClass: 'clay-tile-mint',
      iconColor: 'text-emerald-600 dark:text-emerald-300',
      icon: ArrowDownLeft,
      action: () => onOpenQuickTransaction({ type: 'income', category: 'salary' }),
    },
    {
      id: 'installments',
      label: 'اقساط ماهیانه',
      sub: 'یادآوری سررسید',
      tileClass: 'clay-tile-butter',
      iconColor: 'text-amber-600 dark:text-amber-300',
      icon: CalendarClock,
      action: () => onNavigate('installments'),
    },
    {
      id: 'expense-other',
      label: 'ثبت هزینه روزانه',
      sub: 'قبوض و رفت‌وآمد',
      tileClass: 'clay-tile-rose',
      iconColor: 'text-rose-600 dark:text-rose-300',
      icon: ArrowUpRight,
      action: () => onOpenQuickTransaction({ type: 'expense', category: 'transport' }),
    },
    {
      id: 'focus-timer',
      label: 'تایمر تمرکز',
      sub: 'پومودورو ۲۵ دقیقه‌ای',
      tileClass: 'clay-tile-lavender',
      iconColor: 'text-violet-600 dark:text-violet-300',
      icon: Timer,
      action: () => onNavigate('focus'),
    },
    {
      id: 'savings-vaults',
      label: 'قلک پس‌انداز',
      sub: 'مدیریت اهداف مالی',
      tileClass: 'clay-tile-sky',
      iconColor: 'text-sky-600 dark:text-sky-300',
      icon: PiggyBank,
      action: () => onNavigate('savings'),
    },
  ];

  return (
    <div className="axis-dashboard space-y-6">
      <section className="axis-welcome flex flex-col sm:flex-row sm:items-end justify-between gap-3 px-1 pt-1">
        <div>
          <div className="axis-eyebrow mb-2">AXIS / YOUR FINANCIAL SPACE</div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">نمای کلی وضعیت مالی</h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">تصویر روشن‌تری از پول، برنامه‌ها و قدم بعدی‌ات داشته باش.</p>
        </div>
        <div className="axis-live-pill"><span className="axis-live-dot" /> نمای زنده حساب‌ها</div>
      </section>
      {/* Premium balance hero and financial indicators */}
      <section aria-label="شاخص‌های کلیدی مالی" className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Hero Clay Banner (Purple gradient like reference screen 1 streak banner) */}
        <div className="lg:col-span-5 clay-hero-violet axis-balance-hero p-6 sm:p-7 flex flex-col justify-between relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-10 -bottom-10 w-40 h-40 rounded-full bg-white/15 blur-xl"
          />
          <div className="flex items-start justify-between gap-3 relative z-10">
            <div>
              <span className="text-xs font-semibold text-violet-100/90">
                موجودی کل حساب‌ها
              </span>
              <div
                data-testid="kpi-total-balance"
                className="mt-3 text-3xl sm:text-4xl lg:text-[2.65rem] font-extrabold tabular-nums text-white tracking-tight"
              >
                {formatToman(kpis.totalBalance)}
              </div>
            </div>
            <div className="w-14 h-14 rounded-[20px] bg-white/10 border border-white/15 backdrop-blur-md flex items-center justify-center shadow-inner shrink-0">
              <Wallet className="w-6 h-6 text-white" />
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-white/20 flex flex-wrap items-center justify-between gap-3 relative z-10">
            <div className="space-y-1">
              <div className="text-xs text-violet-100/90 flex items-center gap-1.5">
                <span>تراز این ماه:</span>
                <strong className="tabular-nums font-extrabold text-white">
                  {formatToman(netThisMonth, { signed: true })}
                </strong>
              </div>
              <div className="text-xs text-violet-100/90 flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-amber-300" />
                <span className="tabular-nums">
                  {toPersianDigits(todayFocus.minutes)} دقیقه تمرکز امروز
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenQuickTransaction()}
              className="px-4 py-2 rounded-2xl clay-btn-white text-xs font-extrabold whitespace-nowrap"
            >
              ثبت سریع تراکنش
            </button>
          </div>
        </div>

        {/* 4 Compact Clay KPI Tiles */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* KPI: Monthly Income */}
          <div className="clay-card p-5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                مجموع دریافتی این ماه
              </span>
              <div
                data-testid="kpi-monthly-income"
                className="mt-2 text-xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400 tracking-tight"
              >
                {formatToman(kpis.monthlyIncome)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                حقوق، فریلنس و واریزی‌ها
              </div>
            </div>
            <div className="w-12 h-12 rounded-2xl clay-tile-mint text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <ArrowDownLeft className="w-5 h-5" />
            </div>
          </div>

          {/* KPI: Monthly Expense */}
          <div className="clay-card p-5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                مجموع پرداختی این ماه
              </span>
              <div
                data-testid="kpi-monthly-expense"
                className="mt-2 text-xl font-extrabold tabular-nums text-rose-600 dark:text-rose-400 tracking-tight"
              >
                {formatToman(kpis.monthlyExpense)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {kpis.monthlyIncome > 0
                  ? `${toPersianDigits(
                      Math.min(999, Math.round((kpis.monthlyExpense / kpis.monthlyIncome) * 100))
                    )}٪ از دریافتی ماه جاری`
                  : 'هزینه‌های ماه جاری'}
              </div>
            </div>
            <div className="w-12 h-12 rounded-2xl clay-tile-rose text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
              <ArrowUpRight className="w-5 h-5" />
            </div>
          </div>

          {/* KPI: Remaining Installments */}
          <div className="clay-card p-5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                اقساط باقی‌مانده این ماه
              </span>
              <div
                data-testid="kpi-remaining-installments"
                className="mt-2 text-xl font-extrabold tabular-nums text-amber-600 dark:text-amber-400 tracking-tight"
              >
                {formatToman(kpis.remainingInstallmentsThisMonth)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {kpis.remainingInstallmentsThisMonth > 0
                  ? `${toPersianDigits(
                      installments.filter((i) => {
                        const st = getInstallmentStatus(i, now);
                        return !st.isCompleted && !st.isPaidThisMonth;
                      }).length
                    )} قسط در انتظار پرداخت`
                  : 'همه اقساط این ماه تسویه شد'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('installments')}
              aria-label="مشاهده بخش اقساط"
              className="w-12 h-12 rounded-2xl clay-tile-butter text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0"
            >
              <CalendarClock className="w-5 h-5" />
            </button>
          </div>

          {/* KPI: Total Savings */}
          <div className="clay-card p-5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                کل پس‌انداز و قلک‌ها
              </span>
              <div
                data-testid="kpi-total-savings"
                className="mt-2 text-xl font-extrabold tabular-nums text-violet-600 dark:text-violet-400 tracking-tight"
              >
                {formatToman(kpis.totalSavings)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                در {toPersianDigits(savings.length)} قلک فعال
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('savings')}
              aria-label="مشاهده بخش پس‌انداز"
              className="w-12 h-12 rounded-2xl clay-tile-lavender text-violet-600 dark:text-violet-300 flex items-center justify-center shrink-0"
            >
              <PiggyBank className="w-5 h-5" />
            </button>
          </div>
        </div>
      </section>

      {/* Row 2: Pastel Clay Quick Access Tiles (matching Popular Subjects 3x2 / 6-tile grid in reference) */}
      <section aria-label="دسترسی سریع">
        <div className="flex items-center justify-between gap-2 mb-3 px-1">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">دسترسی سریع</h2>
          <button
            type="button"
            onClick={() => onNavigate('transactions')}
            className="inline-flex items-center gap-1 text-xs font-bold text-violet-600 dark:text-violet-400 hover:underline"
          >
            مشاهده همه
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5 axis-quick-grid">
          {quickTiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.id}
                type="button"
                onClick={tile.action}
                className={`${tile.tileClass} axis-quick-tile rounded-[22px] p-4 flex flex-col items-center justify-center text-center gap-2`}
              >
                <span
                  className={`w-11 h-11 rounded-2xl bg-white/70 dark:bg-slate-900/50 shadow-sm flex items-center justify-center ${tile.iconColor}`}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <div>
                  <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                    {tile.label}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                    {tile.sub}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Row 3: Charts Bento */}
      <section aria-label="نمودارهای تحلیلی" className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Monthly Income vs Expense Bar Chart */}
        <div className="xl:col-span-7 clay-card axis-chart-card p-5 sm:p-6 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                مقایسه دریافتی و پرداختی ماهانه
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                روند ۶ ماه اخیر بر حسب تومان
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-md bg-emerald-500 inline-block shadow-sm" />
                دریافتی
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-md bg-rose-500 inline-block shadow-sm" />
                پرداختی
              </span>
            </div>
          </div>

          {transactions.length === 0 ? (
            <div className="h-[260px] flex flex-col items-center justify-center text-center px-4">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                هنوز تراکنشی برای رسم نمودار ماهانه ثبت نشده است.
              </p>
              <button
                type="button"
                onClick={() => onOpenQuickTransaction()}
                className="mt-3 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl clay-btn-emerald text-xs font-bold"
              >
                <Plus className="w-4 h-4" />
                ثبت اولین تراکنش
              </button>
            </div>
          ) : (
            <div dir="ltr" className="h-[260px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={monthlyData}
                  margin={{ top: 8, right: 8, left: 4, bottom: 0 }}
                  barGap={6}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStrokeColor} />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: axisTickColor, fontSize: 12, fontFamily: 'Vazirmatn' }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    width={74}
                    tick={<CustomYAxisTick fill={axisTickColor} />}
                  />
                  <Tooltip
                    content={<CustomBarTooltip />}
                    cursor={{
                      fill: theme === 'dark' ? 'rgba(139,92,246,0.08)' : 'rgba(139,92,246,0.06)',
                    }}
                  />
                  <Bar
                    dataKey="income"
                    name="دریافتی"
                    fill="#22C55E"
                    radius={[8, 8, 4, 4]}
                    maxBarSize={26}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="expense"
                    name="پرداختی"
                    fill="#FB7185"
                    radius={[8, 8, 4, 4]}
                    maxBarSize={26}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Category Expense Donut Chart */}
        <div className="xl:col-span-5 clay-card p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                تفکیک هزینه‌های این ماه
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                بر اساس دسته‌بندی پرداختی‌ها
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="inline-flex items-center gap-1 text-xs font-bold text-violet-600 dark:text-violet-400 hover:underline whitespace-nowrap shrink-0"
            >
              همه تراکنش‌ها
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          {categoryBreakdown.length === 0 ? (
            <div className="h-[260px] flex flex-col items-center justify-center text-center px-4">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                در ماه جاری هنوز هزینه‌ای ثبت نشده است.
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 flex-1">
              <div dir="ltr" className="relative w-44 h-44 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryBreakdown}
                      dataKey="amount"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={54}
                      outerRadius={78}
                      paddingAngle={4}
                      cornerRadius={6}
                      stroke="none"
                      isAnimationActive={false}
                    >
                      {categoryBreakdown.map((entry) => (
                        <Cell key={entry.category} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomPieTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div
                  dir="rtl"
                  className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-2"
                >
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">جمع هزینه</span>
                  <span className="text-xs font-extrabold tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {formatToman(kpis.monthlyExpense, { compact: true })}
                  </span>
                </div>
              </div>

              <div className="w-full space-y-2">
                {categoryBreakdown.map((item) => (
                  <div
                    key={item.category}
                    className="clay-row px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="text-slate-700 dark:text-slate-200 font-semibold truncate">
                        {item.label}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {toPersianDigits(item.percentage)}٪
                      </span>
                    </div>
                    <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                      {formatToman(item.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Row 4: Quick Actionable Clay Lists (Lessons / Collections style) */}
      <section aria-label="ویجت‌های سریع" className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Upcoming Installments Widget */}
        <div className="lg:col-span-6 clay-card p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              اقساط نزدیک به سررسید
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('installments')}
              className="inline-flex items-center gap-1 text-xs font-bold text-violet-600 dark:text-violet-400 hover:underline whitespace-nowrap shrink-0"
            >
              مدیریت اقساط
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          {upcomingInstallments.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              قسط فعالی برای نمایش وجود ندارد.
            </div>
          ) : (
            <div className="space-y-3">
              {upcomingInstallments.map(({ inst, status }) => {
                const isAlert = status.urgency === 'overdue' || status.urgency === 'due_soon';
                return (
                  <div
                    key={inst.id}
                    className="clay-row p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          status.isPaidThisMonth
                            ? 'clay-tile-mint text-emerald-600 dark:text-emerald-300'
                            : isAlert
                            ? 'clay-tile-butter text-amber-600 dark:text-amber-300'
                            : 'clay-tile-lavender text-violet-600 dark:text-violet-300'
                        }`}
                      >
                        <CalendarClock className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-sm text-slate-900 dark:text-slate-100 leading-snug">
                          {inst.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {formatToman(inst.amount)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="whitespace-nowrap">روز {toPersianDigits(inst.dueDay)} ماه</span>
                          <span aria-hidden="true">·</span>
                          {status.isPaidThisMonth ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold inline-flex items-center gap-1 whitespace-nowrap">
                              <Check className="w-3.5 h-3.5" />
                              پرداخت‌شده
                            </span>
                          ) : status.urgency === 'overdue' ? (
                            <span className="text-rose-600 dark:text-rose-400 font-bold inline-flex items-center gap-1 whitespace-nowrap">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {toPersianDigits(Math.abs(status.daysUntilDue))} روز تأخیر
                            </span>
                          ) : isAlert ? (
                            <span className="text-amber-600 dark:text-amber-400 font-bold inline-flex items-center gap-1 whitespace-nowrap">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {status.daysUntilDue === 0
                                ? 'سررسید امروز'
                                : `${toPersianDigits(status.daysUntilDue)} روز مانده`}
                            </span>
                          ) : (
                            <span className="whitespace-nowrap">{toPersianDigits(status.daysUntilDue)} روز مانده</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {status.isPaidThisMonth ? (
                      <span className="w-8 h-8 rounded-full clay-tile-mint text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0 self-end sm:self-center">
                        <Check className="w-4 h-4" />
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onPayInstallment(inst.id)}
                        className="px-3.5 py-2 rounded-xl clay-btn-emerald text-xs font-bold whitespace-nowrap shrink-0 self-end sm:self-center"
                      >
                        ثبت پرداخت
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Today's Goals & Focus Progress Widget */}
        <div className="lg:col-span-6 clay-card p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              پیشرفت اهداف و تمرکز امروز
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('focus')}
              className="inline-flex items-center gap-1 text-xs font-bold text-violet-600 dark:text-violet-400 hover:underline whitespace-nowrap shrink-0"
            >
              تایمر و اهداف
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="clay-row p-3.5 flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl clay-tile-lavender text-violet-600 dark:text-violet-300 flex items-center justify-center shrink-0">
                <Timer className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {toPersianDigits(todayFocus.minutes)} دقیقه تمرکز امروز
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {toPersianDigits(todayFocus.sessionCount)} جلسه پومودورو تکمیل شده
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('focus')}
              className="px-4 py-2 rounded-xl clay-btn-violet text-xs font-bold whitespace-nowrap shrink-0"
            >
              شروع تمرکز
            </button>
          </div>

          {goals.length === 0 ? (
            <div className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
              هنوز هدفی تعریف نشده است. از بخش تمرکز و اهداف، اولین هدف خود را ثبت کنید.
            </div>
          ) : (
            <div className="space-y-3">
              {goals.slice(0, 3).map((goal) => {
                const progress = computeGoalProgress(goal);
                return (
                  <div key={goal.id} className="clay-row p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <Target className="w-4 h-4 text-violet-500 shrink-0" />
                        <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                          {goal.title}
                        </span>
                      </div>
                      <span className="text-xs font-extrabold tabular-nums text-violet-600 dark:text-violet-400 shrink-0">
                        {toPersianDigits(progress.percentage)}٪
                      </span>
                    </div>
                    <div className="h-2.5 w-full clay-inset p-0.5 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-l from-violet-500 to-indigo-500 transition-all duration-300"
                        style={{ width: `${progress.percentage}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {toPersianDigits(progress.completed)} از {toPersianDigits(progress.total)}{' '}
                      زیرکار تکمیل شده · {goal.horizon === 'short' ? 'کوتاه‌مدت' : 'بلندمدت'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
