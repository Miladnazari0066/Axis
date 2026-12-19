import { handleAdminActivateSubscription } from '../_shared/handlers.ts';
import { createSupabaseSubscriptionStore, denoEnvReader } from '../_shared/supabaseAdmin.ts';

Deno.serve((req: Request): Promise<Response> =>
  handleAdminActivateSubscription(req, {
    env: denoEnvReader,
    getStore: () => createSupabaseSubscriptionStore(denoEnvReader),
  })
);
