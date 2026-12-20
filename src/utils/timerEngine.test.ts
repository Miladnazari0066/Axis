import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_TIMER_SECONDS,
  MIN_TIMER_SECONDS,
  clampTotalSeconds,
  computeRemainingSeconds,
  formatDurationLabelFa,
  parseModeDurations,
  parseTimerRuntime,
  reconcileTimerRuntime,
  splitDurationSeconds,
  toTotalSeconds,
} from './timerEngine';

const DEFAULT_SETTINGS = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
};

test('toTotalSeconds and splitDurationSeconds handle arbitrary minutes and seconds accurately', () => {
  assert.equal(toTotalSeconds(0, 10), 10);
  assert.equal(toTotalSeconds(2, 45), 165);
  assert.equal(toTotalSeconds(0, 0), MIN_TIMER_SECONDS);
  assert.equal(toTotalSeconds(999, 99), MAX_TIMER_SECONDS);
  assert.equal(clampTotalSeconds(-50), MIN_TIMER_SECONDS);

  assert.deepEqual(splitDurationSeconds(0), { minutes: 0, seconds: 0 });
  assert.deepEqual(splitDurationSeconds(45), { minutes: 0, seconds: 45 });
  assert.deepEqual(splitDurationSeconds(165), { minutes: 2, seconds: 45 });
  assert.deepEqual(splitDurationSeconds(1500), { minutes: 25, seconds: 0 });
});

test('formatDurationLabelFa formats seconds-only, minutes-only, and mixed durations in Persian', () => {
  assert.equal(formatDurationLabelFa(30), '۳۰ ثانیه');
  assert.equal(formatDurationLabelFa(300), '۵ دقیقه');
  assert.equal(formatDurationLabelFa(1500), '۲۵ دقیقه');
  assert.equal(formatDurationLabelFa(95), '۱ دقیقه و ۳۵ ثانیه');
});

test('computeRemainingSeconds calculates wall-clock countdown without drift', () => {
  const now = 1_700_000_000_000;
  assert.equal(computeRemainingSeconds(now + 10_000, now), 10);
  assert.equal(computeRemainingSeconds(now + 1_200, now), 2);
  assert.equal(computeRemainingSeconds(now + 1, now), 1);
  assert.equal(computeRemainingSeconds(now, now), 0);
  assert.equal(computeRemainingSeconds(now - 5_000, now), 0);
});

test('parseModeDurations falls back safely and preserves custom sub-minute durations', () => {
  assert.deepEqual(parseModeDurations(null, DEFAULT_SETTINGS), {
    focus: 1500,
    shortBreak: 300,
    longBreak: 900,
  });
  assert.deepEqual(parseModeDurations('{invalid', DEFAULT_SETTINGS), {
    focus: 1500,
    shortBreak: 300,
    longBreak: 900,
  });
  assert.deepEqual(
    parseModeDurations(JSON.stringify({ focus: 45, shortBreak: 90 }), DEFAULT_SETTINGS),
    {
      focus: 45,
      shortBreak: 90,
      longBreak: 900,
    }
  );
});

test('reconcileTimerRuntime resumes active timers and detects timers that expired while closed', () => {
  const durations = { focus: 1500, shortBreak: 300, longBreak: 900 };
  const now = 1_700_000_100_000;

  // Still running after reopening app
  const activeRuntime = parseTimerRuntime(
    JSON.stringify({
      mode: 'focus',
      totalSeconds: 120,
      remainingSeconds: 120,
      isRunning: true,
      endsAtMs: now + 42_300,
      linkedGoalId: 'goal-1',
    })
  );
  const resumed = reconcileTimerRuntime(activeRuntime, durations, now);
  assert.equal(resumed.isRunning, true);
  assert.equal(resumed.remainingSeconds, 43);
  assert.equal(resumed.completedWhileClosed, false);
  assert.equal(resumed.linkedGoalId, 'goal-1');

  // Expired while app was closed
  const expiredRuntime = parseTimerRuntime(
    JSON.stringify({
      mode: 'shortBreak',
      totalSeconds: 15,
      remainingSeconds: 12,
      isRunning: true,
      endsAtMs: now - 3_000,
      linkedGoalId: '',
    })
  );
  const completed = reconcileTimerRuntime(expiredRuntime, durations, now);
  assert.equal(completed.isRunning, false);
  assert.equal(completed.remainingSeconds, 0);
  assert.equal(completed.completedWhileClosed, true);
  assert.equal(completed.completedDurationSeconds, 15);
  assert.equal(completed.mode, 'shortBreak');

  // Paused mid-session
  const pausedRuntime = parseTimerRuntime(
    JSON.stringify({
      mode: 'focus',
      totalSeconds: 300,
      remainingSeconds: 185,
      isRunning: false,
      endsAtMs: null,
      linkedGoalId: '',
    })
  );
  const paused = reconcileTimerRuntime(pausedRuntime, durations, now);
  assert.equal(paused.isRunning, false);
  assert.equal(paused.remainingSeconds, 185);
  assert.equal(paused.completedWhileClosed, false);
});
