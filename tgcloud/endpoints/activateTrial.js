import { requireInitDataUser } from '../lib/authGuard.js';
import { subscriptionRepo } from '../lib/subscriptionRepo.js';

export default async function (input, ctx) {
  const tgUser = requireInitDataUser(ctx);
  return subscriptionRepo.activateTrial(tgUser, Date.now());
}
