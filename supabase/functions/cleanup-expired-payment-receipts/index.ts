import { handleCleanupExpiredPaymentReceipts } from '../_shared/paymentReceiptCleanup.ts';
import { createSupabaseAdminClient, denoEnvReader } from '../_shared/supabaseAdmin.ts';

Deno.serve((req: Request): Promise<Response> => {
  let client: ReturnType<typeof createSupabaseAdminClient> | undefined;
  const getClient = () => client ??= createSupabaseAdminClient(denoEnvReader);

  return handleCleanupExpiredPaymentReceipts(req, {
    env: denoEnvReader,
    async listExpiredReceipts(status, reviewedBefore) {
      const client = getClient();
      const { data, error } = await client
        .from('payment_requests')
        .select('id, receipt_file_id')
        .eq('status', status)
        .lte('reviewed_at', reviewedBefore)
        .not('reviewed_at', 'is', null)
        .not('receipt_file_id', 'is', null);

      if (error) {
        throw new Error(`Failed to list expired ${status} payment receipts: ${error.message}`);
      }

      return (data ?? [])
        .filter((row) => typeof row.receipt_file_id === 'string' && row.receipt_file_id.trim().length > 0)
        .map((row) => ({ id: Number(row.id), receipt_file_id: row.receipt_file_id as string }));
    },
    async removeReceiptFiles(paths) {
      if (paths.length === 0) return;
      const client = getClient();
      const { error } = await client.storage.from('payment-receipts').remove(paths);
      if (error) {
        throw new Error(`Failed to remove payment receipt files: ${error.message}`);
      }
    },
  });
});
