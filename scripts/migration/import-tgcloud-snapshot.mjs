#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TABLES = [
  { source: 'users', target: 'users', key: 'telegram_user_id' },
  { source: 'payment_requests', target: 'payment_requests', key: 'id' },
  { source: 'subscriptions', target: 'subscriptions', key: 'id' },
  { source: 'subscription_history', target: 'subscription_history', key: 'id' },
  { source: 'admin_audit_logs', target: 'admin_audit_logs', key: 'id' },
];

function fail(message) {
  throw new Error(message);
}

function requiredArray(value, name) {
  if (!Array.isArray(value)) fail(\`Snapshot tables.\${name} must be an array.\`);
  return value;
}

function positiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) fail(\`\${label} must be a positive safe integer.\`);
  return value;
}

function epochMsToIso(value, label, nullable = false) {
  if (nullable && (value === null || value === undefined)) return null;
  if (!Number.isSafeInteger(value)) fail(\`\${label} must be an epoch-millisecond integer.\`);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) fail(\`\${label} is outside the supported date range.\`);
  return date.toISOString();
}

function jsonObject(value, label) {
  let parsed = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch { fail(\`\${label} is not valid JSON.\`); }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail(\`\${label} must contain a JSON object.\`);
  }
  return parsed;
}

function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') fail(\`\${label} must be a non-empty string.\`);
  return value;
}

function nullableText(value, label) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') fail(\`\${label} must be a string or null.\`);
  return value;
}

function booleanValue(value, label) {
  if (typeof value !== 'boolean') fail(\`\${label} must be boolean.\`);
  return value;
}

function assertUnique(rows, key, label) {
  const seen = new Set();
  for (const row of rows) {
    const value = row[key];
    if (seen.has(value)) fail(\`Duplicate \${label}: \${value}\`);
    seen.add(value);
  }
}

export function transformSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) fail('Snapshot root must be an object.');
  if (snapshot.schemaVersion !== 2) fail('Unsupported snapshot schemaVersion; expected 2.');
  if (!snapshot.tables || typeof snapshot.tables !== 'object') fail('Snapshot is missing tables.');

  const source = {
    users: requiredArray(snapshot.tables.users, 'users'),
    subscription_plans: requiredArray(snapshot.tables.subscription_plans, 'subscription_plans'),
    subscriptions: requiredArray(snapshot.tables.subscriptions, 'subscriptions'),
    subscription_history: requiredArray(snapshot.tables.subscription_history, 'subscription_history'),
    payment_requests: requiredArray(snapshot.tables.payment_requests, 'payment_requests'),
    admin_audit_logs: requiredArray(snapshot.tables.admin_audit_logs, 'admin_audit_logs'),
  };

  const users = source.users.map((r, i) => ({
    telegram_user_id: positiveInteger(r.telegramUserId, \`users[\${i}].telegramUserId\`),
    username: nullableText(r.username, \`users[\${i}].username\`),
    first_name: nullableText(r.firstName, \`users[\${i}].firstName\`),
    trial_used: booleanValue(r.trialUsed, \`users[\${i}].trialUsed\`),
    trial_used_at: epochMsToIso(r.trialUsedAt, \`users[\${i}].trialUsedAt\`, true),
    created_at: epochMsToIso(r.createdAt, \`users[\${i}].createdAt\`),
    updated_at: epochMsToIso(r.updatedAt, \`users[\${i}].updatedAt\`),
  }));

  const plans = source.subscription_plans.map((r, i) => ({
    code: requiredText(r.code, \`subscription_plans[\${i}].code\`),
    duration_days: positiveInteger(r.durationDays, \`subscription_plans[\${i}].durationDays\`),
    is_trial: booleanValue(r.isTrial, \`subscription_plans[\${i}].isTrial\`),
  }));

  const payments = source.payment_requests.map((r, i) => ({
    id: positiveInteger(r.id, \`payment_requests[\${i}].id\`),
    telegram_user_id: positiveInteger(r.telegramUserId, \`payment_requests[\${i}].telegramUserId\`),
    plan_code: requiredText(r.planCode, \`payment_requests[\${i}].planCode\`),
    amount_toman: positiveInteger(r.amountToman, \`payment_requests[\${i}].amountToman\`),
    tracking_number: requiredText(r.trackingNumber, \`payment_requests[\${i}].trackingNumber\`),
    receipt_file_id: nullableText(r.receiptFileId, \`payment_requests[\${i}].receiptFileId\`),
    status: requiredText(r.status, \`payment_requests[\${i}].status\`),
    reviewed_by_admin_id: r.reviewedByAdminId == null ? null : positiveInteger(r.reviewedByAdminId, \`payment_requests[\${i}].reviewedByAdminId\`),
    review_note: nullableText(r.reviewNote, \`payment_requests[\${i}].reviewNote\`),
    created_at: epochMsToIso(r.createdAt, \`payment_requests[\${i}].createdAt\`),
    reviewed_at: epochMsToIso(r.reviewedAt, \`payment_requests[\${i}].reviewedAt\`, true),
  }));

  const subscriptions = source.subscriptions.map((r, i) => ({
    id: positiveInteger(r.id, \`subscriptions[\${i}].id\`),
    telegram_user_id: positiveInteger(r.telegramUserId, \`subscriptions[\${i}].telegramUserId\`),
    plan_code: requiredText(r.planCode, \`subscriptions[\${i}].planCode\`),
    subscription_type: requiredText(r.subscriptionType, \`subscriptions[\${i}].subscriptionType\`),
    trial_lock: r.trialLock,
    status: requiredText(r.status, \`subscriptions[\${i}].status\`),
    start_at: epochMsToIso(r.startTimestamp, \`subscriptions[\${i}].startTimestamp\`),
    expires_at: epochMsToIso(r.expirationTimestamp, \`subscriptions[\${i}].expirationTimestamp\`),
    payment_reference: nullableText(r.paymentReference, \`subscriptions[\${i}].paymentReference\`),
    payment_request_id: null,
    granted_by_admin_id: r.grantedByAdminId == null ? null : positiveInteger(r.grantedByAdminId, \`subscriptions[\${i}].grantedByAdminId\`),
    created_at: epochMsToIso(r.createdAt, \`subscriptions[\${i}].createdAt\`),
    updated_at: epochMsToIso(r.updatedAt, \`subscriptions[\${i}].updatedAt\`),
  }));

  const history = source.subscription_history.map((r, i) => ({
    id: positiveInteger(r.id, \`subscription_history[\${i}].id\`),
    telegram_user_id: positiveInteger(r.telegramUserId, \`subscription_history[\${i}].telegramUserId\`),
    subscription_id: r.subscriptionId == null ? null : positiveInteger(r.subscriptionId, \`subscription_history[\${i}].subscriptionId\`),
    dedup_key: requiredText(r.dedupKey, \`subscription_history[\${i}].dedupKey\`),
    event_type: requiredText(r.eventType, \`subscription_history[\${i}].eventType\`),
    plan_code: requiredText(r.planCode, \`subscription_history[\${i}].planCode\`),
    subscription_type: requiredText(r.subscriptionType, \`subscription_history[\${i}].subscriptionType\`),
    start_at: epochMsToIso(r.startTimestamp, \`subscription_history[\${i}].startTimestamp\`),
    expires_at: epochMsToIso(r.expirationTimestamp, \`subscription_history[\${i}].expirationTimestamp\`),
    payment_reference: nullableText(r.paymentReference, \`subscription_history[\${i}].paymentReference\`),
    actor_telegram_id: r.actorTelegramId == null ? null : positiveInteger(r.actorTelegramId, \`subscription_history[\${i}].actorTelegramId\`),
    note: nullableText(r.note, \`subscription_history[\${i}].note\`),
    created_at: epochMsToIso(r.createdAt, \`subscription_history[\${i}].createdAt\`),
  }));

  const audit = source.admin_audit_logs.map((r, i) => ({
    id: positiveInteger(r.id, \`admin_audit_logs[\${i}].id\`),
    admin_telegram_id: positiveInteger(r.adminTelegramId, \`admin_audit_logs[\${i}].adminTelegramId\`),
    command: requiredText(r.command, \`admin_audit_logs[\${i}].command\`),
    target_telegram_id: r.targetTelegramId == null ? null : positiveInteger(r.targetTelegramId, \`admin_audit_logs[\${i}].targetTelegramId\`),
    arguments_json: jsonObject(r.argumentsJson, \`admin_audit_logs[\${i}].argumentsJson\`),
    result_status: requiredText(r.resultStatus, \`admin_audit_logs[\${i}].resultStatus\`),
    result_message: requiredText(r.resultMessage, \`admin_audit_logs[\${i}].resultMessage\`),
    created_at: epochMsToIso(r.createdAt, \`admin_audit_logs[\${i}].createdAt\`),
  }));

  assertUnique(plans, 'code', 'subscription_plans.code');

  const mapped = { users, payment_requests: payments, subscriptions, subscription_history: history, admin_audit_logs: audit };
  for (const [table, rows] of Object.entries(mapped)) {
    const key = table === 'users' ? 'telegram_user_id' : 'id';
    assertUnique(rows, key, \`\${table}.\${key}\`);
  }
  assertUnique(payments, 'tracking_number', 'payment_requests.tracking_number');
  assertUnique(history, 'dedup_key', 'subscription_history.dedup_key');

  const userIds = new Set(users.map(r => r.telegram_user_id));
  const planCodes = new Set(plans.map(r => r.code));
  const paymentIds = new Set(payments.map(r => r.id));
  const subIds = new Set(subscriptions.map(r => r.id));
  for (const [table, rows] of Object.entries(mapped)) {
    for (const row of rows) {
      if ('telegram_user_id' in row && !userIds.has(row.telegram_user_id)) fail(\`\${table} references missing user \${row.telegram_user_id}.\`);
      if ('plan_code' in row && !planCodes.has(row.plan_code)) fail(\`\${table} references missing plan \${row.plan_code}.\`);
    }
  }
  for (const row of payments) {
    if (!['pending', 'approved', 'rejected'].includes(row.status)) fail(\`Invalid payment status for request \${row.id}.\`);
  }
  const pendingByUser = new Set();
  for (const row of payments.filter(r => r.status === 'pending')) {
    if (pendingByUser.has(row.telegram_user_id)) fail(\`Multiple pending payment requests for user \${row.telegram_user_id}; resolve before import.\`);
    pendingByUser.add(row.telegram_user_id);
  }
  const trialUsers = new Set();
  for (const row of subscriptions) {
    if (!['trial', 'paid'].includes(row.subscription_type)) fail(\`Invalid subscription type for row \${row.id}.\`);
    if (!['active', 'expired', 'revoked'].includes(row.status)) fail(\`Invalid subscription status for row \${row.id}.\`);
    if (![0, 1].includes(row.trial_lock)) fail(\`Invalid trial_lock for subscription \${row.id}.\`);
    if ((row.subscription_type === 'trial') !== (row.trial_lock === 1)) fail(\`trial_lock/type mismatch for subscription \${row.id}.\`);
    if (Date.parse(row.expires_at) <= Date.parse(row.start_at)) fail(\`Invalid date range for subscription \${row.id}.\`);
    if (row.trial_lock === 1) {
      if (trialUsers.has(row.telegram_user_id)) fail(\`Multiple trial rows for user \${row.telegram_user_id}.\`);
      trialUsers.add(row.telegram_user_id);
    }
  }
  for (const row of history) {
    if (row.subscription_id !== null && !subIds.has(row.subscription_id)) fail(\`History row \${row.id} references missing subscription \${row.subscription_id}.\`);
  }

  return {
    records: mapped,
    planCodes: [...planCodes],
    counts: Object.fromEntries(Object.entries(mapped).map(([name, rows]) => [name, rows.length])),
    sourceCounts: Object.fromEntries(Object.entries(source).map(([name, rows]) => [name, rows.length])),
    exportedAt: snapshot.exportedAt ?? null,
  };
}

function canonical(value) {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  }
  return value;
}

function rowsEqual(expected, actual) {
  return Object.entries(expected).every(([key, value]) => {
    const got = actual[key];
    if (value === null || got === null) return value === got;
    if (typeof value === 'string' && /_at$/.test(key)) {
      return Date.parse(value) === Date.parse(got);
    }
    return JSON.stringify(canonical(value)) === JSON.stringify(canonical(got));
  });
}

function restUrl(baseUrl, path, query = '') {
  return \`\${baseUrl.replace(/\\/$/, '')}/rest/v1/\${path}\${query}\`;
}

async function requestJson(url, headers, options = {}) {
  const response = await fetch(url, { ...options, headers: { ...headers, ...(options.headers ?? {}) } });
  const body = await response.text();
  let parsed = null;
  if (body) {
    try { parsed = JSON.parse(body); } catch { parsed = body; }
  }
  if (!response.ok) {
    const message = parsed && typeof parsed === 'object' ? (parsed.message ?? parsed.details ?? parsed.hint ?? response.statusText) : String(parsed ?? response.statusText);
    throw new Error(\`Supabase REST \${response.status}: \${message}\`);
  }
  return parsed;
}

export async function importSnapshotToSupabase({ transformed, supabaseUrl, serviceRoleKey, dryRun = true }) {
  if (!dryRun && (!supabaseUrl || !serviceRoleKey)) fail('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for --apply.');
  if (dryRun) return { mode: 'dry-run', counts: transformed.counts, imported: {}, skipped: {} };

  const base = supabaseUrl.replace(/\\/$/, '');
  const headers = {
    apikey: serviceRoleKey,
    Authorization: \`Bearer \${serviceRoleKey}\`,
    'Content-Type': 'application/json',
  };

  const plans = await requestJson(restUrl(base, 'subscription_plans', '?select=code'), headers);
  const targetPlanCodes = new Set((plans ?? []).map(p => p.code));
  const missingPlans = transformed.planCodes.filter(code => !targetPlanCodes.has(code));
  if (missingPlans.length) fail(\`Target Supabase is missing plan codes: \${missingPlans.join(', ')}. No rows were imported.\`);

  const imported = {};
  const skipped = {};
  for (const spec of TABLES) {
    imported[spec.target] = 0;
    skipped[spec.target] = 0;
    for (const row of transformed.records[spec.target]) {
      const keyValue = row[spec.key];
      const existing = await requestJson(
        restUrl(base, spec.target, \`?\${spec.key}=eq.\${encodeURIComponent(String(keyValue))}&select=*\`),
        headers
      );
      if (Array.isArray(existing) && existing.length > 0) {
        if (existing.length !== 1 || !rowsEqual(row, existing[0])) {
          fail(\`Conflict in \${spec.target}.\${spec.key}=\${keyValue}. Existing target data differs; nothing was overwritten. Import can resume after manual reconciliation.\`);
        }
        skipped[spec.target] += 1;
        continue;
      }
      await requestJson(restUrl(base, spec.target), headers, {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(row),
      });
      imported[spec.target] += 1;
    }
  }
  return { mode: 'applied', counts: transformed.counts, imported, skipped };
}

function parseArgs(argv) {
  const args = { snapshotPath: null, apply: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--snapshot') args.snapshotPath = argv[++i] ?? null;
    else if (argv[i] === '--apply') args.apply = true;
    else if (argv[i] === '--help' || argv[i] === '-h') args.help = true;
    else fail(\`Unknown argument: \${argv[i]}\`);
  }
  return args;
}

export async function runCli(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log('Usage: node scripts/migration/import-tgcloud-snapshot.mjs --snapshot <file> [--apply]');
    console.log('Default is dry-run. --apply requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
    return;
  }
  if (!args.snapshotPath) fail('Provide --snapshot <path>.');
  const raw = await fs.readFile(args.snapshotPath, 'utf8');
  const transformed = transformSnapshot(JSON.parse(raw));
  const result = await importSnapshotToSupabase({
    transformed,
    supabaseUrl: env.SUPABASE_URL,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    dryRun: !args.apply,
  });
  console.log(JSON.stringify(result, null, 2));
  if (!args.apply) console.log('Dry-run only: no Supabase data was changed. Add --apply to import.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch(error => {
    console.error(\`Import failed: \${error.message}\`);
    process.exitCode = 1;
  });
}
