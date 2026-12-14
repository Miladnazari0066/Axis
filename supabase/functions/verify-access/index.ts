import { handleVerifyAccess } from '../_shared/handlers.ts';
import { createSupabaseSubscriptionStore, denoEnvReader } from '../_shared/supabaseAdmin.ts';

Deno.serve((req: Request): Promise<Response> =>
  handleVerifyAccess(req, {
    env: denoEnvReader,
    getStore: () => createSupabaseSubscriptionStore(denoEnvReader),
  })
);
