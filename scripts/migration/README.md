# Import legacy Tgcloud snapshot into Supabase

This tool imports a version-2 snapshot produced by \`npm run tgcloud:export-db\`.
It is intentionally separate from deployment and never connects to Tgcloud.

## Safety model

- Default mode is **dry-run**. It only parses and validates the local JSON file.
- \`--apply\` is required before any write.
- It preserves primary IDs and converts legacy epoch-millisecond timestamps to PostgreSQL ISO timestamps.
- It imports users, payment requests, subscriptions, subscription history, and admin audit logs in foreign-key order.
- Subscription plans are **not overwritten or imported**. The target database must already contain every referenced plan code. This protects the Supabase plan configuration (including intentionally unset paid-plan prices).
- Existing rows are skipped only when every imported field matches. Different existing data causes a hard stop; the importer never updates or deletes target rows.
- A partial run can be safely resumed: identical rows are skipped on the next run.
- It validates foreign keys and important legacy uniqueness rules before connecting.
- It does not import rate-limit buckets or admin replay tokens; these are transient security state and must start fresh.

## Commands

Export a snapshot using the existing Tgcloud task, then run a local dry-run:

\`\`\`bash
npm run tgcloud:export-db
node scripts/migration/import-tgcloud-snapshot.mjs --snapshot tgcloud/backups/<snapshot-file>.json
\`\`\`

For an actual import, first use a dedicated, backed-up Supabase project that has already had the migrations applied. Set the project URL and **service-role key only in your local shell or secret manager** (never commit them), then run:

\`\`\`bash
SUPABASE_URL="https://YOUR-PROJECT.supabase.co" \\
SUPABASE_SERVICE_ROLE_KEY="YOUR_SERVICE_ROLE_KEY" \\
node scripts/migration/import-tgcloud-snapshot.mjs --snapshot tgcloud/backups/<snapshot-file>.json --apply
\`\`\`

The importer uses the Supabase REST API. It does not deploy Edge Functions, run migrations, change plan prices, or switch the app to Supabase.

## Important mapping note

The legacy schema does not store a payment-request foreign key on subscription rows. The importer therefore leaves \`subscriptions.payment_request_id\` as \`NULL\` and preserves the legacy \`payment_reference\` text. It does not guess a relationship from tracking numbers.
