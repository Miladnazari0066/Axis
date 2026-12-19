import { EndpointError } from 'sdk';
import { extractVerifiedUser } from './subscriptionLogic.js';

export function requireInitDataUser(ctx) {
  try {
    return extractVerifiedUser(ctx);
  } catch {
    throw new EndpointError('احراز هویت تلگرام نامعتبر یا منقضی شده است.', {
      code: 'UNAUTHORIZED',
    });
  }
}
