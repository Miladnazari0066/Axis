import {
  ArrowLeftRight,
  Ellipsis,
  UserRound,
  CalendarClock,
  LayoutDashboard,
  Moon,
  PiggyBank,
  Plus,
  Settings,
  Sun,
  Target,
  Timer,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { NavTab, ThemeMode } from '../types/finance';
import { formatJalaliDate, formatTimerClock, getTodayIso } from '../utils/format';

interface NavItem {
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'داشبورد هوشمند', shortLabel: 'داشبورد', icon: LayoutDashboard },
  { id: 'transactions', label: 'دریافتی و پرداختی', shortLabel: 'تراکنش‌ها', icon: ArrowLeftRight },
  { id: 'installments', label: 'اقساط ماهیانه', shortLabel: 'اقساط', icon: CalendarClock },
  { id: 'savings', label: 'پس‌انداز و قلک‌ها', shortLabel: 'پس‌انداز', icon: PiggyBank },
  { id: 'focus', label: 'تمرکز و اهداف', shortLabel: 'تمرکز', icon: Target },
  { id: 'settings', label: 'تنظیمات و پشتیبان', shortLabel: 'تنظیمات', icon: Settings },
  { id: 'profile', label: 'پروفایل کاربر', shortLabel: 'پروفایل', icon: UserRound },
];

const PAGE_TITLES: Record<NavTab, string> = {
  dashboard: 'داشبورد هوشمند',
  transactions: 'مدیریت دریافتی و پرداختی',
  installments: 'اقساط ماهیانه',
  savings: 'پس‌انداز و قلک‌ها',
  focus: 'تمرکز و اهداف',
  settings: 'تنظیمات و پشتیبان‌گیری',
  profile: 'پروفایل کاربر',
};

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenQuickTransaction: () => void;
  activeTimerSeconds: number | null;
  children: ReactNode;
}

export function Layout({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
  onOpenQuickTransaction,
  activeTimerSeconds,
  children,
}: LayoutProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const todayLabel = formatJalaliDate(getTodayIso());

  return (
    <div className="axis-shell min-h-screen text-slate-800 dark:text-slate-100 transition-colors duration-200 flex relative overflow-x-hidden">
      {/* Subtle 3D Clay Spheres Backdrop matching reference Claymorphism style */}
      <div aria-hidden="true" className="axis-atmosphere pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="clay-orb-violet absolute -top-12 -left-12 w-44 h-44 rounded-full opacity-25 dark:opacity-20 blur-[1px]" />
        <div className="clay-orb-sky absolute top-1/3 -right-14 w-36 h-36 rounded-full opacity-25 dark:opacity-15 blur-[1px]" />
        <div className="clay-orb-amber absolute bottom-12 left-10 w-24 h-24 rounded-full opacity-25 dark:opacity-15 blur-[1px]" />
      </div>

      {/* Desktop Floating Clay Sidebar (Right side in RTL) */}
      <aside className="axis-sidebar hidden lg:flex lg:flex-col lg:w-68 lg:fixed lg:inset-y-4 lg:right-4 z-30 clay-card p-3">
        <div className="px-3.5 py-4 flex items-center gap-3">
          <div className="axis-brand-mark w-11 h-11 rounded-2xl clay-btn-violet flex items-center justify-center font-extrabold text-xl shrink-0">
            A
          </div>
          <div className="min-w-0">
            <div className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white leading-none" dir="ltr">
              AXIS
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 truncate">
              مالی، تمرکز و اهداف
            </div>
          </div>
        </div>

        <nav aria-label="منوی اصلی" className="flex-1 px-1.5 py-3 space-y-2 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-sm font-semibold whitespace-nowrap ${
                  isActive
                    ? 'clay-row text-violet-700 dark:text-violet-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-white/60 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-all ${
                    isActive
                      ? 'clay-btn-violet text-white'
                      : 'clay-inset text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="pt-3 px-1.5 space-y-2.5">
          {activeTimerSeconds !== null && (
            <button
              type="button"
              onClick={() => onSelectTab('focus')}
              className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl clay-tile-lavender text-violet-800 dark:text-violet-200 text-xs font-bold"
            >
              <span className="flex items-center gap-2">
                <Timer className="w-4 h-4" />
                تایمر فعال
              </span>
              <span className="tabular-nums font-extrabold">
                {formatTimerClock(activeTimerSeconds)}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl clay-row text-slate-700 dark:text-slate-200 text-xs font-semibold"
          >
            <span>{theme === 'dark' ? 'حالت روشن' : 'حالت تاریک'}</span>
            <span className="w-7 h-7 rounded-xl clay-inset flex items-center justify-center">
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-violet-600" />
              )}
            </span>
          </button>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex-1 flex flex-col min-w-0 lg:pr-76 relative z-10">
        {/* Top Clay Header Bar */}
        <header className="axis-topbar sticky top-0 z-20 px-3 sm:px-6 lg:px-8 pt-3 sm:pt-4 pb-2">
          <div className="clay-card px-3 sm:px-6 py-2.5 sm:py-3.5 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <div className="axis-brand-mark lg:hidden w-8 h-8 sm:w-9 sm:h-9 rounded-xl clay-btn-violet flex items-center justify-center font-extrabold text-sm sm:text-base shrink-0">
                A
              </div>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-xl font-extrabold text-slate-900 dark:text-white truncate">
                  {PAGE_TITLES[activeTab]}
                </h1>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {todayLabel}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
              {activeTimerSeconds !== null && activeTab !== 'focus' && (
                <button
                  type="button"
                  onClick={() => onSelectTab('focus')}
                  aria-label="مشاهده تایمر تمرکز فعال"
                  className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl clay-tile-lavender text-violet-800 dark:text-violet-200 text-xs font-bold tabular-nums"
                >
                  <Timer className="w-3.5 h-3.5" />
                  {formatTimerClock(activeTimerSeconds)}
                </button>
              )}

              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
                className="lg:hidden p-2 sm:p-2.5 rounded-xl sm:rounded-2xl clay-row text-slate-700 dark:text-slate-200"
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4 text-violet-600" />
                )}
              </button>

              <button
                type="button"
                onClick={() => onOpenQuickTransaction()}
                className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 sm:py-2.5 rounded-xl sm:rounded-2xl clay-btn-violet text-xs sm:text-sm font-bold whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>ثبت تراکنش</span>
              </button>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-24 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile floating navigation — five primary destinations + compact More menu */}
      {moreOpen && (
        <button
          type="button"
          aria-label="بستن منوی بیشتر"
          className="fixed inset-0 z-30 bg-slate-950/10 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMoreOpen(false)}
        />
      )}
      {moreOpen && (
        <div className="fixed bottom-[82px] left-4 z-40 w-48 clay-card p-2 space-y-1 lg:hidden">
          {NAV_ITEMS.filter((item) => item.id === 'profile' || item.id === 'settings').map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { onSelectTab(item.id); setMoreOpen(false); }}
                className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-bold text-slate-700 dark:text-slate-100 hover:bg-violet-500/10"
              >
                <Icon className="w-4 h-4 text-violet-600 dark:text-violet-300" />
                {item.label}
              </button>
            );
          })}
        </div>
      )}
      <nav
        aria-label="ناوبری موبایل"
        className="axis-mobile-nav lg:hidden fixed bottom-2 inset-x-3 z-40 clay-card rounded-[26px] px-2 py-2"
      >
        <div className="grid grid-cols-6 gap-1 max-w-xl mx-auto">
          {NAV_ITEMS.filter((item) => !['profile', 'settings'].includes(item.id)).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { onSelectTab(item.id); setMoreOpen(false); }}
                aria-current={isActive ? 'page' : undefined}
                className={`flex flex-col items-center justify-center py-1 px-1 rounded-2xl min-h-[54px] transition-all ${
                  isActive
                    ? 'text-violet-700 dark:text-violet-200'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <span className={`w-8 h-8 rounded-xl flex items-center justify-center mb-0.5 transition-all ${
                  isActive ? 'clay-btn-violet text-white shadow-md' : ''
                }`}>
                  <Icon className="w-[18px] h-[18px] shrink-0" />
                </span>
                <span className="text-[10px] font-bold truncate max-w-full leading-tight">{item.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            aria-expanded={moreOpen}
            aria-label="بیشتر"
            onClick={() => setMoreOpen((open) => !open)}
            className={`flex flex-col items-center justify-center py-1 px-1 rounded-2xl min-h-[54px] ${
              moreOpen || activeTab === 'profile' || activeTab === 'settings'
                ? 'text-violet-700 dark:text-violet-200'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <span className={`w-8 h-8 rounded-xl flex items-center justify-center mb-0.5 ${
              moreOpen || activeTab === 'profile' || activeTab === 'settings' ? 'clay-btn-violet text-white' : ''
            }`}>
              <Ellipsis className="w-[18px] h-[18px]" />
            </span>
            <span className="text-[10px] font-bold leading-tight">بیشتر</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
