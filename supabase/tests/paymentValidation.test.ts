import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validatePaymentRequestPayload } from '../functions/_shared/paymentValidation.ts';

const validFields = {
  planCode: 'sub_90d',
  trackingNumber: 'TRK_1234',
  receiptMimeType: 'image/png',
};

function expectErrorCode(input: Record<string, unknown>, code: string) {
  const result = validatePaymentRequestPayload(input);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, code);
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    ...validFields,
    receiptBase64: 'iVBORw0KGgo=', // PNG signature
    ...overrides,
  };
}

describe('Payment request payload validation', () => {
  it('accepts a valid PNG and normalizes user-provided fields', () => {
    const result = validatePaymentRequestPayload(payload({
      planCode: ' sub_90d ',
      trackingNumber: ' TRK_1234 ',
      receiptMimeType: 'IMAGE/PNG',
    }));
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.value.planCode, 'sub_90d');
    assert.equal(result.value.trackingNumber, 'TRK_1234');
    assert.deepEqual([...result.value.receiptBytes], [137, 80, 78, 71, 13, 10, 26, 10]);
  });

  it('rejects malformed plan codes and tracking numbers', () => {
    expectErrorCode(payload({ planCode: '../admin' }), 'INVALID_PLAN');
    expectErrorCode(payload({ trackingNumber: '۱۲۳۴' }), 'INVALID_TRACKING_NUMBER');
    expectErrorCode(payload({ trackingNumber: 'abc' }), 'INVALID_TRACKING_NUMBER');
  });

  it('allows only supported receipt MIME types', () => {
    const result = validatePaymentRequestPayload(payload({ receiptMimeType: 'image/gif' }));
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, 'INVALID_RECEIPT_TYPE');
  });

  it('rejects malformed base64 and empty files', () => {
    for (const receiptBase64 of ['', 'not base64!', '====']) {
      const result = validatePaymentRequestPayload(payload({ receiptBase64 }));
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, 'INVALID_RECEIPT');
    }
  });

  it('rejects content whose magic bytes do not match the declared MIME type', () => {
    const result = validatePaymentRequestPayload(payload({
      receiptMimeType: 'application/pdf',
      receiptBase64: 'iVBORw0KGgo=',
    }));
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, 'INVALID_RECEIPT_CONTENT');
  });

  it('accepts supported JPEG, WebP, and PDF signatures', () => {
    const cases = [
      ['image/jpeg', '/9j/'],
      ['image/webp', 'UklGRgAAAAhXRUJQ'],
      ['application/pdf', 'JVBERi0xLjQ='],
    ] as const;
    for (const [receiptMimeType, receiptBase64] of cases) {
      const result = validatePaymentRequestPayload(payload({ receiptMimeType, receiptBase64 }));
      assert.equal(result.ok, true, receiptMimeType);
    }
  });

  it('rejects decoded receipts larger than 5 MiB', () => {
    const bytes = new Uint8Array(5 * 1024 * 1024 + 1);
    bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    const result = validatePaymentRequestPayload(payload({ receiptBase64: btoa(binary) }));
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, 'INVALID_RECEIPT');
      assert.equal(result.status, 413);
    }
  });
});
