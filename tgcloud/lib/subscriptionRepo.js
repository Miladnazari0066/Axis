import { db, EndpointError } from 'sdk';
import { eq, and, lte, desc } from 'sdk/db';
import {
  users,
  subscriptionPlans,
  subscriptions,
  subscriptionHistory,
  paymentRequests,
  adminAuditLogs,
} from '../schema.js';
import { createSubscriptionRepo } from './subscriptionLogic.js';

export const subscriptionRepo = createSubscriptionRepo({
  db,
  tables: {
    users,
    subscriptionPlans,
    subscriptions,
    subscriptionHistory,
    paymentRequests,
    adminAuditLogs,
  },
  ops: { eq, and, lte, desc },
  ErrorClass: EndpointError,
});
