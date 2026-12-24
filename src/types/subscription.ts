export type SubscriptionEffectiveStatus = 'none' | 'trial' | 'active' | 'expired' | 'revoked';

export type SubscriptionPlanType = 'trial' | 'paid';

export interface SubscriptionPlan {
  code: string;
  name: string;
  durationDays: number;
  priceToman: number | null;
  description: string;
  isTrial: boolean;
}

export interface SubscriptionUserSummary {
  telegramUserId: number;
  username: string | null;
  firstName: string | null;
  trialUsed: boolean;
  isAdmin: boolean;
}

export interface SubscriptionStateSummary {
  status: SubscriptionEffectiveStatus;
  authorized: boolean;
  planCode: string | null;
  planName: string | null;
  subscriptionType: SubscriptionPlanType | null;
  startTimestamp: number | null;
  expirationTimestamp: number | null;
  remainingDays: number;
  paymentReference: string | null;
  trialEligible: boolean;
}

export interface SubscriptionHistoryEntry {
  id: number;
  eventType: string;
  planCode: string;
  subscriptionType: SubscriptionPlanType;
  startTimestamp: number;
  expirationTimestamp: number;
  paymentReference: string | null;
  note: string | null;
  createdAt: number;
}

export interface SubscriptionContextResponse {
  user: SubscriptionUserSummary;
  subscription: SubscriptionStateSummary;
  plans: SubscriptionPlan[];
  history: SubscriptionHistoryEntry[];
  checkedAt: number;
}

export interface VerifyAccessResponse {
  authorized: boolean;
  status: SubscriptionEffectiveStatus;
  planCode: string | null;
  subscriptionType: SubscriptionPlanType | null;
  expirationTimestamp: number | null;
  remainingDays: number;
  readOnlyFallbackAllowed: boolean;
  action: string;
  checkedAt: number;
}

export interface TelegramAuthVerificationResponse {
  authenticated: boolean;
  user: SubscriptionUserSummary;
  verifiedAt: number;
}


export interface CreatePaymentRequestInput {
  planCode: string;
  trackingNumber: string;
  receiptBase64: string;
  receiptMimeType: string;
}

export interface CreatePaymentRequestResponse {
  id: number;
  planCode: string;
  amountToman: number;
  trackingNumber: string;
  status: 'pending';
  createdAt: number;
}

export interface AdminRejectPaymentRequestResponse {
  paymentRequestId: number;
  targetTelegramUserId: number;
  status: 'rejected';
  reviewedAt: number;
}


export interface AdminPaymentRequest {
  id: number;
  telegramUserId: number;
  planCode: string;
  amountToman: number;
  trackingNumber: string;
  receiptFileId: string | null;
  receiptUrl: string | null;
  createdAt: number;
}
