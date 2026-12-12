import { useEffect, useState } from 'react';
import type { ThemeMode } from '../types/finance';

interface SplashScreenProps {
  theme: ThemeMode;
  onFinish: () => void;
}

export function SplashScreen({ theme, onFinish }: SplashScreenProps) {
  const [phase, setPhase] = useState<'loading' | 'exiting'>('loading');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      onFinish();
      return;
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const holdMs = reducedMotion ? 450 : 1450;
    const exitMs = reducedMotion ? 160 : 380;

    const exitTimer = window.setTimeout(() => {
      setPhase('exiting');
    }, holdMs);

    const finishTimer = window.setTimeout(() => {
      onFinish();
    }, holdMs + exitMs);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(finishTimer);
    };
  }, [onFinish]);

  const isDark = theme === 'dark';

  return (
    <div
      role="status"
      aria-label="در حال بارگذاری AXIS"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center select-none transition-opacity duration-300 ${
        isDark ? 'bg-[#13172B] text-white' : 'bg-[#EFF1FA] text-slate-900'
      } ${phase === 'exiting' ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
    >
      <div
        className={`flex flex-col items-center gap-6 transition-transform duration-300 ease-out ${
          phase === 'exiting' ? 'scale-125' : 'scale-100'
        }`}
      >
        {/* Centered X-style AXIS Logo Mark */}
        <div className="axis-splash-logo w-24 h-24 sm:w-28 sm:h-28 rounded-[30px] clay-btn-violet flex items-center justify-center">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 512 512"
            className="w-14 h-14 sm:w-16 sm:h-16"
            aria-hidden="true"
          >
            <path
              fill="#FFFFFF"
              d="M228 110C244 82 268 82 284 110L396 386C404 406 392 422 370 422H356C340 422 330 414 324 396L262 214C258 202 254 202 250 214L232 268C230 274 233 278 240 278H254C260 278 264 282 266 288L276 314C278 320 274 326 266 326H216C211 326 208 329 206 335L188 396C182 414 172 422 156 422H142C120 422 108 406 116 386Z"
            />
          </svg>
        </div>

        {/* Minimal Brand & Loading Progress Track */}
        <div className="flex flex-col items-center gap-3">
          <span
            dir="ltr"
            className="text-lg font-extrabold tracking-[0.22em] text-slate-800 dark:text-slate-100"
          >
            AXIS
          </span>
          <div className="w-32 h-1.5 rounded-full clay-inset overflow-hidden">
            <div className="axis-splash-bar h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-500" />
          </div>
        </div>
      </div>
    </div>
  );
}
