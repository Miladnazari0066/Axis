import { subscriptionRepo } from '../lib/subscriptionRepo.js';

export default async function () {
  return subscriptionRepo.expireAllOverdueSubscriptions(Date.now());
}
