import { handleSubscriptionStatus } from '../_shared/handlers.ts';
import { createSupabaseSubscriptionStore, denoEnvReader } from '../_shared/supabaseAdmin.ts';

Deno.serve((req: Request): Promise<Response> =>
  handleSubscriptionStatus(req, {
    env: denoEnvReader,
    getStore: () => createSupabaseSubscriptionStore(denoEnvReader),
  })
);
