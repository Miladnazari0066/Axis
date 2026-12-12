import assert from 'node:assert/strict';
import test from 'node:test';
import { createSampleData } from '../data/seedData.ts';
import {
  applySavingsAdjustment,
  computeCategoryBreakdown,
  computeDashboardKpis,
  computeGoalProgress,
  computeMonthlyComparison,
  computeTodayFocusMinutes,
  recordInstallmentPayment,
  validateImportedBackup,
} from './calculations.ts';
import { formatToman, parseNumericInput, toPersianDigits } from './format.ts';

test('format utilities parse Persian and Latin digits and format Toman properly', () => {
  assert.equal(toPersianDigits('12345'), '۱۲۳۴۵');
  assert.equal(parseNumericInput('۴۵۰٬۰۰۰'), 450000);
  assert.equal(parseNumericInput('1,250,000'), 1250000);
  assert.equal(Number.isNaN(parseNumericInput('abc')), true);
  assert.equal(formatToman(1250000), '۱٬۲۵۰٬۰۰۰ تومان');
  assert.equal(formatToman(-500000, { signed: true }), '\u2066−۵۰۰٬۰۰۰\u2069 تومان');
});

test('computeDashboardKpis calculates total balance, monthly flows, unpaid installments, and savings', () => {
  const ref = new Date(2026, 5, 10, 12, 0, 0);
  const sample = createSampleData(ref);
  const kpis = computeDashboardKpis(sample.transactions, sample.installments, sample.savings, ref);

  assert.equal(kpis.monthlyIncome, 46_300_000);
  assert.equal(kpis.monthlyExpense, 22_100_000);
  assert.equal(kpis.remainingInstallmentsThisMonth, 9_600_000);
  assert.equal(kpis.totalSavings, 111_000_000);
  assert.ok(kpis.totalBalance > 0);
});

test('recordInstallmentPayment increments paidCount, marks month paid, and logs synced expense transaction', () => {
  const ref = new Date(2026, 5, 10, 12, 0, 0);
  const sample = createSampleData(ref);
  const beforeCount = sample.transactions.length;
  const targetBefore = sample.installments.find((i) => i.id === 'inst-1')!;

  const result = recordInstallmentPayment(sample.installments, sample.transactions, 'inst-1', ref);
  assert.ok(result.createdTransaction);
  assert.equal(result.transactions.length, beforeCount + 1);
  assert.equal(result.createdTransaction.category, 'installment');
  assert.equal(result.createdTransaction.amount, targetBefore.amount);

  const targetAfter = result.installments.find((i) => i.id === 'inst-1')!;
  assert.equal(targetAfter.paidCount, targetBefore.paidCount + 1);

  // Repeating payment in the same month is a no-op
  const repeat = recordInstallmentPayment(result.installments, result.transactions, 'inst-1', ref);
  assert.equal(repeat.createdTransaction, null);
  assert.equal(repeat.transactions.length, result.transactions.length);
});

test('applySavingsAdjustment handles deposits and guards against overdraft withdrawals', () => {
  const sample = createSampleData();
  const dep = applySavingsAdjustment(sample.savings, 'sav-1', 'deposit', 1_500_000);
  assert.equal(dep.error, undefined);
  assert.equal(dep.vaults.find((v) => v.id === 'sav-1')?.currentAmount, 70_000_000);

  const badWithdraw = applySavingsAdjustment(dep.vaults, 'sav-1', 'withdraw', 999_000_000);
  assert.ok(badWithdraw.error);
  assert.equal(badWithdraw.vaults.find((v) => v.id === 'sav-1')?.currentAmount, 70_000_000);
});

test('computeGoalProgress, monthly comparison, category breakdown, and backup validation work accurately', () => {
  const ref = new Date(2026, 5, 10, 12, 0, 0);
  const sample = createSampleData(ref);

  const goalProg = computeGoalProgress(sample.goals[0]);
  assert.equal(goalProg.completed, 2);
  assert.equal(goalProg.total, 4);
  assert.equal(goalProg.percentage, 50);

  const monthly = computeMonthlyComparison(sample.transactions, 6, ref);
  assert.equal(monthly.length, 6);

  const breakdown = computeCategoryBreakdown(sample.transactions, '2026-06');
  assert.ok(breakdown.length >= 5);

  const focusToday = computeTodayFocusMinutes(sample.focusSessions, ref);
  assert.equal(focusToday.minutes, 50);
  assert.equal(focusToday.sessionCount, 2);

  assert.equal(validateImportedBackup(sample).valid, true);
  assert.equal(validateImportedBackup({ broken: true }).valid, false);
});
