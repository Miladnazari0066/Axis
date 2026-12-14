import type { AppData } from '../types/finance';
import { getMonthKey, getTodayIso } from '../utils/format';
import { getJalaliMonthLength, getJalaliParts } from '../utils/jalali';

function dateOffset(baseDate: Date, monthsAgo: number, dayOfMonth: number): string {
  const target = new Date(baseDate.getFullYear(), baseDate.getMonth() - monthsAgo, 1);
  const maxDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  const safeDay = Math.min(Math.max(1, dayOfMonth), maxDay);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(safeDay).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function createSampleData(referenceDate: Date = new Date()): AppData {
  const todayIso = getTodayIso(referenceDate);
  const currentMonthKey = getMonthKey(todayIso);
  const todayDay = referenceDate.getDate();

  // Pick realistic upcoming Jalali due days relative to today so user immediately sees due-soon warnings
  const todayJalali = getJalaliParts(referenceDate);
  const jalaliDaysInMonth = getJalaliMonthLength(todayJalali.year, todayJalali.month);
  const dueSoonDay = Math.min(jalaliDaysInMonth, todayJalali.day + 2);
  const dueMidDay = Math.min(
    jalaliDaysInMonth,
    Math.max(1, (todayJalali.day + 9) % jalaliDaysInMonth || jalaliDaysInMonth)
  );
  const paidEarlierDay = Math.max(1, todayJalali.day - 4);

  const prevMonthDate = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - 1, 15);
  const prevMonthKey = getMonthKey(getTodayIso(prevMonthDate));

  return {
    version: 1,
    isSampleData: true,
    theme: 'light',
    transactions: [
      // Current month
      {
        id: 'tx-1',
        type: 'income',
        category: 'salary',
        amount: 34_500_000,
        date: dateOffset(referenceDate, 0, Math.max(1, Math.min(todayDay, 2))),
        description: 'حقوق ماهانه شرکت فناوری',
      },
      {
        id: 'tx-2',
        type: 'income',
        category: 'freelance',
        amount: 11_800_000,
        date: dateOffset(referenceDate, 0, Math.max(1, Math.min(todayDay, 7))),
        description: 'پروژه طراحی رابط کاربری فروشگاه آنلاین',
      },
      {
        id: 'tx-3',
        type: 'expense',
        category: 'housing',
        amount: 11_000_000,
        date: dateOffset(referenceDate, 0, Math.max(1, Math.min(todayDay, 3))),
        description: 'اجاره ماهانه و شارژ ساختمان',
      },
      {
        id: 'tx-4',
        type: 'expense',
        category: 'food',
        amount: 3_450_000,
        date: dateOffset(referenceDate, 0, Math.max(1, Math.min(todayDay, 5))),
        description: 'خرید هفتگی سوپرمارکت و میوه',
      },
      {
        id: 'tx-5',
        type: 'expense',
        category: 'bills',
        amount: 1_280_000,
        date: dateOffset(referenceDate, 0, Math.max(1, Math.min(todayDay, 6))),
        description: 'قبض اینترنت فیبر نوری و برق',
      },
      {
        id: 'tx-6',
        type: 'expense',
        category: 'transport',
        amount: 1_650_000,
        date: dateOffset(referenceDate, 0, Math.max(1, Math.min(todayDay, 8))),
        description: 'بنزین و سرویس دوره‌ای خودرو',
      },
      {
        id: 'tx-7',
        type: 'expense',
        category: 'entertainment',
        amount: 1_920_000,
        date: dateOffset(referenceDate, 0, Math.max(1, Math.min(todayDay, 10))),
        description: 'شام با دوستان و بلیت سینما',
      },
      {
        id: 'tx-8',
        type: 'expense',
        category: 'installment',
        amount: 2_800_000,
        date: dateOffset(referenceDate, 0, Math.min(todayDay, paidEarlierDay)),
        description: 'پرداخت قسط بیمه بدنه و ثالث (قسط ۵ از ۶)',
        installmentId: 'inst-3',
      },
      // 1 month ago
      {
        id: 'tx-9',
        type: 'income',
        category: 'salary',
        amount: 34_500_000,
        date: dateOffset(referenceDate, 1, 2),
        description: 'حقوق ماهانه شرکت فناوری',
      },
      {
        id: 'tx-10',
        type: 'income',
        category: 'freelance',
        amount: 8_400_000,
        date: dateOffset(referenceDate, 1, 14),
        description: 'مشاوره فنی اپلیکیشن موبایل',
      },
      {
        id: 'tx-11',
        type: 'expense',
        category: 'housing',
        amount: 11_000_000,
        date: dateOffset(referenceDate, 1, 3),
        description: 'اجاره ماهانه آپارتمان',
      },
      {
        id: 'tx-12',
        type: 'expense',
        category: 'food',
        amount: 5_200_000,
        date: dateOffset(referenceDate, 1, 12),
        description: 'خرید خواربار و رستوران',
      },
      {
        id: 'tx-13',
        type: 'expense',
        category: 'installment',
        amount: 8_900_000,
        date: dateOffset(referenceDate, 1, 18),
        description: 'اقساط ماه گذشته',
      },
      {
        id: 'tx-14',
        type: 'expense',
        category: 'entertainment',
        amount: 2_400_000,
        date: dateOffset(referenceDate, 1, 22),
        description: 'سفر یک‌روزه و کتاب',
      },
      // 2 months ago
      {
        id: 'tx-15',
        type: 'income',
        category: 'salary',
        amount: 33_000_000,
        date: dateOffset(referenceDate, 2, 2),
        description: 'حقوق ماهانه',
      },
      {
        id: 'tx-16',
        type: 'income',
        category: 'freelance',
        amount: 6_500_000,
        date: dateOffset(referenceDate, 2, 19),
        description: 'طراحی داشبورد تحلیلی',
      },
      {
        id: 'tx-17',
        type: 'expense',
        category: 'housing',
        amount: 11_000_000,
        date: dateOffset(referenceDate, 2, 4),
        description: 'اجاره ماهانه',
      },
      {
        id: 'tx-18',
        type: 'expense',
        category: 'food',
        amount: 4_800_000,
        date: dateOffset(referenceDate, 2, 11),
        description: 'هزینه‌های خوراک ماهانه',
      },
      {
        id: 'tx-19',
        type: 'expense',
        category: 'installment',
        amount: 8_900_000,
        date: dateOffset(referenceDate, 2, 16),
        description: 'اقساط بانکی و خرید اقساطی',
      },
      {
        id: 'tx-20',
        type: 'expense',
        category: 'bills',
        amount: 1_500_000,
        date: dateOffset(referenceDate, 2, 21),
        description: 'قبوض آب، برق و موبایل',
      },
      // 3 months ago
      {
        id: 'tx-21',
        type: 'income',
        category: 'salary',
        amount: 33_000_000,
        date: dateOffset(referenceDate, 3, 2),
        description: 'حقوق ماهانه',
      },
      {
        id: 'tx-22',
        type: 'expense',
        category: 'housing',
        amount: 11_000_000,
        date: dateOffset(referenceDate, 3, 3),
        description: 'اجاره ماهانه',
      },
      {
        id: 'tx-23',
        type: 'expense',
        category: 'food',
        amount: 4_600_000,
        date: dateOffset(referenceDate, 3, 15),
        description: 'مواد غذایی و کافه',
      },
      {
        id: 'tx-24',
        type: 'expense',
        category: 'installment',
        amount: 8_900_000,
        date: dateOffset(referenceDate, 3, 18),
        description: 'اقساط ماهانه',
      },
      // 4 months ago
      {
        id: 'tx-25',
        type: 'income',
        category: 'salary',
        amount: 32_000_000,
        date: dateOffset(referenceDate, 4, 2),
        description: 'حقوق ماهانه',
      },
      {
        id: 'tx-26',
        type: 'income',
        category: 'freelance',
        amount: 5_200_000,
        date: dateOffset(referenceDate, 4, 20),
        description: 'پروژه توسعه وب‌سایت',
      },
      {
        id: 'tx-27',
        type: 'expense',
        category: 'housing',
        amount: 10_500_000,
        date: dateOffset(referenceDate, 4, 4),
        description: 'اجاره ماهانه',
      },
      {
        id: 'tx-28',
        type: 'expense',
        category: 'other',
        amount: 14_200_000,
        date: dateOffset(referenceDate, 4, 17),
        description: 'هزینه‌های جاری و اقساط',
      },
      // 5 months ago
      {
        id: 'tx-29',
        type: 'income',
        category: 'salary',
        amount: 32_000_000,
        date: dateOffset(referenceDate, 5, 2),
        description: 'حقوق ماهانه',
      },
      {
        id: 'tx-30',
        type: 'expense',
        category: 'other',
        amount: 23_800_000,
        date: dateOffset(referenceDate, 5, 16),
        description: 'مجموع هزینه‌های ماهانه',
      },
    ],
    installments: [
      {
        id: 'inst-1',
        title: 'وام خرید لپ‌تاپ کاری',
        amount: 4_200_000,
        totalCount: 12,
        paidCount: 8,
        dueDay: dueSoonDay,
        lastPaidMonth: prevMonthKey,
      },
      {
        id: 'inst-2',
        title: 'وام بانکی مرابحه',
        amount: 5_400_000,
        totalCount: 24,
        paidCount: 11,
        dueDay: dueMidDay,
        lastPaidMonth: prevMonthKey,
      },
      {
        id: 'inst-3',
        title: 'قسط بیمه بدنه و ثالث',
        amount: 2_800_000,
        totalCount: 6,
        paidCount: 5,
        dueDay: paidEarlierDay,
        lastPaidMonth: currentMonthKey,
      },
    ],
    savings: [
      {
        id: 'sav-1',
        title: 'صندوق اضطراری',
        targetAmount: 100_000_000,
        currentAmount: 68_500_000,
        color: 'emerald',
        icon: 'shield',
      },
      {
        id: 'sav-2',
        title: 'سفر پاییزی به جزیره کیش',
        targetAmount: 35_000_000,
        currentAmount: 24_000_000,
        color: 'sky',
        icon: 'plane',
      },
      {
        id: 'sav-3',
        title: 'ارتقای مانیتور و میز کار',
        targetAmount: 42_000_000,
        currentAmount: 18_500_000,
        color: 'violet',
        icon: 'laptop',
      },
    ],
    goals: [
      {
        id: 'goal-1',
        title: 'راه‌اندازی پورتفولیو و جذب ۲ مشتری فریلنس جدید',
        horizon: 'short',
        targetDate: dateOffset(referenceDate, -1, 25),
        milestones: [
          { id: 'm-1', title: 'طراحی صفحه معرفی و نمونه کارها', completed: true },
          { id: 'm-2', title: 'تکمیل ۳ مطالعه موردی با جزئیات', completed: true },
          { id: 'm-3', title: 'ارسال پیشنهاد به ۵ استارتاپ هدف', completed: false },
          { id: 'm-4', title: 'برگزاری جلسه معرفی اولیه', completed: false },
        ],
      },
      {
        id: 'goal-2',
        title: 'مطالعه عمیق معماری نرم‌افزار و زبان انگلیسی',
        horizon: 'short',
        targetDate: dateOffset(referenceDate, -2, 10),
        milestones: [
          { id: 'm-5', title: 'اتمام ۴ فصل اول کتاب Designing Data-Intensive', completed: true },
          { id: 'm-6', title: 'تمرین روزانه ۳۰ دقیقه مکالمه تخصصی', completed: false },
          { id: 'm-7', title: 'خلاصه‌نویسی و انتشار یادداشت‌های فنی', completed: false },
        ],
      },
      {
        id: 'goal-3',
        title: 'تکمیل صندوق اضطراری ۶ ماهه و سرمایه‌گذاری منظم',
        horizon: 'long',
        targetDate: dateOffset(referenceDate, -6, 20),
        milestones: [
          { id: 'm-8', title: 'کاهش ۲۰٪ هزینه‌های غیرضروری ماهانه', completed: true },
          { id: 'm-9', title: 'رساندن صندوق اضطراری به ۱۰۰ میلیون تومان', completed: false },
          { id: 'm-10', title: 'شروع خرید ماهانه صندوق درآمد ثابت و طلا', completed: false },
        ],
      },
    ],
    focusSessions: [
      {
        id: 'fs-1',
        date: todayIso,
        minutes: 25,
        goalId: 'goal-1',
        completedAt: referenceDate.toISOString(),
      },
      {
        id: 'fs-2',
        date: todayIso,
        minutes: 25,
        goalId: 'goal-2',
        completedAt: referenceDate.toISOString(),
      },
    ],
    timerSettings: {
      focusMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
    },
  };
}

export function createEmptyData(theme: 'dark' | 'light' = 'light'): AppData {
  return {
    version: 1,
    isSampleData: false,
    theme,
    transactions: [],
    installments: [],
    savings: [],
    goals: [],
    focusSessions: [],
    timerSettings: {
      focusMinutes: 25,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
    },
  };
}
