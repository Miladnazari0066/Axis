export interface ValidPaymentRequestPayload {
  planCode: string;
  trackingNumber: string;
  receiptMimeType: string;
  receiptBytes: Uint8Array;
}

export type PaymentPayloadValidation =
  | { ok: true; value: ValidPaymentRequestPayload }
  | { ok: false; code: string; message: string; status: number };

const invalid = (code: string, message: string, status = 400): PaymentPayloadValidation => ({
  ok: false, code, message, status,
});

export function validatePaymentRequestPayload(body: Record<string, unknown>): PaymentPayloadValidation {
  const planCode = typeof body.planCode === 'string' ? body.planCode.trim() : '';
  const trackingNumber = typeof body.trackingNumber === 'string' ? body.trackingNumber.trim() : '';
  const receiptBase64 = typeof body.receiptBase64 === 'string' ? body.receiptBase64 : '';
  const receiptMimeType = typeof body.receiptMimeType === 'string' ? body.receiptMimeType.toLowerCase() : '';

  if (!/^[a-z0-9_]{2,32}$/.test(planCode)) {
    return invalid('INVALID_PLAN', 'طرح اشتراک انتخاب‌شده معتبر نیست.');
  }
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(trackingNumber)) {
    return invalid('INVALID_TRACKING_NUMBER', 'شماره پیگیری باید ۴ تا ۶۴ کاراکتر انگلیسی، عدد یا خط تیره باشد.');
  }
  if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(receiptMimeType)) {
    return invalid('INVALID_RECEIPT_TYPE', 'رسید باید JPG، PNG، WebP یا PDF باشد.');
  }
  if (!receiptBase64 || receiptBase64.length > 7_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(receiptBase64)) {
    return invalid('INVALID_RECEIPT', 'فایل رسید نامعتبر یا بیش از حد بزرگ است.');
  }

  let receiptBytes: Uint8Array;
  try {
    const binary = atob(receiptBase64);
    if (binary.length === 0 || binary.length > 5 * 1024 * 1024) {
      return invalid('INVALID_RECEIPT', 'حجم رسید باید حداکثر ۵ مگابایت باشد.', 413);
    }
    receiptBytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return invalid('INVALID_RECEIPT', 'محتوای فایل رسید قابل خواندن نیست.');
  }

  const startsWith = (bytes: number[]) => bytes.every((value, index) => receiptBytes[index] === value);
  const signatureValid = receiptMimeType === 'image/jpeg'
    ? startsWith([0xff, 0xd8, 0xff])
    : receiptMimeType === 'image/png'
      ? startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      : receiptMimeType === 'image/webp'
        ? startsWith([0x52, 0x49, 0x46, 0x46]) && String.fromCharCode(...receiptBytes.slice(8, 12)) === 'WEBP'
        : String.fromCharCode(...receiptBytes.slice(0, 5)) === '%PDF-';

  if (!signatureValid) {
    return invalid('INVALID_RECEIPT_CONTENT', 'محتوای فایل با نوع اعلام‌شده مطابقت ندارد.');
  }

  return { ok: true, value: { planCode, trackingNumber, receiptMimeType, receiptBytes } };
}
