import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getJalaliMonthLength,
  getJalaliMonthStartWeekday,
  gregorianToJalali,
  isoToJalali,
  jalaliToGregorian,
  jalaliToIso,
} from './jalali.ts';

test('gregorianToJalali and jalaliToGregorian round-trip key dates accurately', () => {
  // 2026-12-12 -> 1405-09-21 (21 Azar 1405)
  const j1 = gregorianToJalali(2026, 12, 12);
  assert.deepEqual(j1, { year: 1405, month: 9, day: 21 });
  assert.deepEqual(jalaliToGregorian(1405, 9, 21), { year: 2026, month: 12, day: 12 });

  // Nowruz 1405 -> 2026-03-21
  assert.deepEqual(jalaliToGregorian(1405, 1, 1), { year: 2026, month: 3, day: 21 });
  assert.deepEqual(gregorianToJalali(2026, 3, 21), { year: 1405, month: 1, day: 1 });

  // Leap year 1403 Esfand has 30 days; 1404 Esfand has 29 days
  assert.equal(getJalaliMonthLength(1403, 12), 30);
  assert.equal(getJalaliMonthLength(1404, 12), 29);
  assert.equal(getJalaliMonthLength(1405, 9), 30);
  assert.equal(getJalaliMonthLength(1405, 1), 31);
});

test('isoToJalali and jalaliToIso preserve ISO date strings cleanly', () => {
  const j = isoToJalali('2026-12-12');
  assert.deepEqual(j, { year: 1405, month: 9, day: 21 });
  assert.equal(jalaliToIso(1405, 9, 21), '2026-12-12');
  assert.equal(isoToJalali(''), null);

  // Azar 1, 1405 is 2026-11-22 (Sunday -> index 1 in Sat-start Persian week)
  assert.equal(getJalaliMonthStartWeekday(1405, 9), 1);
});
