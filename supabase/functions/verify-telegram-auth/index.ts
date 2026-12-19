import { handleVerifyTelegramAuth } from '../_shared/handlers.ts';
import { createSupabaseSubscriptionStore, denoEnvReader } from '../_shared/supabaseAdmin.ts';

Deno.serve((req: Request): Promise<Response> =>
  handleVerifyTelegramAuth(req, {
    env: denoEnvReader,
    getStore: () => createSupabaseSubscriptionStore(denoEnvReader),
  })
);
