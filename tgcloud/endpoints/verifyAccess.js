import { requireInitDataUser } from '../lib/authGuard.js';
import { subscriptionRepo } from '../lib/subscriptionRepo.js';

export default async function (input, ctx) {
  const tgUser = requireInitDataUser(ctx);
  const action = input && typeof input.action === 'string' ? input.action : 'general';
  return subscriptionRepo.verifyAccess(tgUser, action, Date.now());
}
