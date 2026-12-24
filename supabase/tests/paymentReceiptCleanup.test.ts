import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { handleCleanupExpiredPaymentReceipts } from '../functions/_shared/paymentReceiptCleanup.ts';
import type { EnvReader } from '../functions/_shared/envConfig.ts';

const SECRET = 'synthetic-cleanup-cron-secret';
const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);

function env(secret = SECRET): EnvReader {
  return { get: (name) => name === 'CRON_SECRET' ? secret : undefined };
}

function deps(overrides: Partial<Parameters<typeof handleCleanupExpiredPaymentReceipts>[1]> = {}) {
  const calls: Array<{ status: string; cutoff: string }> = [];
  const removed: string[][] = [];
  return {
    calls,
    removed,
    value: {
      env: env(),
      nowMs: () => NOW,
      async listExpiredReceipts(status: 'approved' | 'rejected', reviewedBefore: string) {
        calls.push({ status, cutoff: reviewedBefore });
        return status === 'approved'
          ? [{ id: 1, receipt_file_id: 'user-a/approved.jpg' }]
          : [{ id: 2, receipt_file_id: 'user-b/rejected.png' }];
      },
      async removeReceiptFiles(paths: string[]) { removed.push(paths); },
      ...overrides,
    },
  };
}

describe('cleanup-expired-payment-receipts', () => {
  it('rejects requests without a valid cron bearer token', async () => {
    const d = deps();
    const response = await handleCleanupExpiredPaymentReceipts(
      new Request('https://local.test/cleanup', { method: 'POST' }),
      d.value
    );
    assert.equal(response.status, 401);
    assert.equal(d.calls.length, 0);
    assert.equal(d.removed.length, 0);
  });

  it('uses 90-day approved and 30-day rejected cutoffs, removes only receipt files, and preserves DB rows', async () => {
    const d = deps();
    const response = await handleCleanupExpiredPaymentReceipts(
      new Request('https://local.test/cleanup', {
        method: 'POST',
        headers: { authorization: `Bearer ${SECRET}` },
      }),
      d.value
    );
    assert.equal(response.status, 200);
    assert.deepEqual(d.calls, [
      { status: 'approved', cutoff: new Date(NOW - 90 * 86400000).toISOString() },
      { status: 'rejected', cutoff: new Date(NOW - 30 * 86400000).toISOString() },
    ]);
    assert.deepEqual(d.removed, [['user-a/approved.jpg', 'user-b/rejected.png']]);
    const body = await response.json() as { data: Record<string, number> };
    assert.equal(body.data.uniqueFilesProcessed, 2);
    assert.equal(body.data.databaseRowsDeleted, 0);
  });

  it('does not call storage when there are no eligible receipt files', async () => {
    const d = deps({
      async listExpiredReceipts() { return []; },
    });
    const response = await handleCleanupExpiredPaymentReceipts(
      new Request('https://local.test/cleanup', {
        method: 'POST',
        headers: { authorization: `Bearer ${SECRET}` },
      }),
      d.value
    );
    assert.equal(response.status, 200);
    assert.equal(d.removed.length, 0);
  });

  it('returns a failure if storage deletion fails', async () => {
    const d = deps({
      async removeReceiptFiles() { throw new Error('storage unavailable'); },
    });
    const response = await handleCleanupExpiredPaymentReceipts(
      new Request('https://local.test/cleanup', {
        method: 'POST',
        headers: { authorization: `Bearer ${SECRET}` },
      }),
      d.value
    );
    assert.equal(response.status, 500);
  });
});
