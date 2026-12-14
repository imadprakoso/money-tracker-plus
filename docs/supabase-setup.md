# Supabase Setup, Database, RLS & Storage Guide

## Option A: Local Supabase (Docker Desktop + Supabase CLI)

1. Start Docker Desktop.
2. Inside the repository root, initialize and start local Supabase:
   ```bash
   supabase start
   supabase db reset
   ```
3. Copy the printed `API URL`, `anon key`, and `service_role key` into `.env.local` and set `DATA_PROVIDER=supabase`.

## Option B: Remote Supabase Free Tier (When Ready)

1. Create a Supabase project in the dashboard.
2. Apply migrations in order:
   - `supabase/migrations/202612140001_initial_schema.sql`
   - `supabase/migrations/202612140002_rls_and_storage.sql`
   Or via CLI: `supabase db push`
3. Deploy the Apple Shortcut Edge Function:
   ```bash
   supabase functions deploy shortcut-ingest --no-verify-jwt
   ```
   (JWT verification is intentionally handled via revocable personal Bearer tokens in `personal_api_tokens`, never anonymous JWTs or service-role keys on the client.)

## How Row Level Security (RLS) & Private Storage Work

- **Every private table** (`profiles`, `accounts`, `categories`, `transactions`, `transaction_splits`, `tags`, `transaction_tags`, `budgets`, `recurring_rules`, `savings_goals`, `receipt_uploads`, `ai_extraction_jobs`, `import_jobs`, `personal_api_tokens`, `api_rate_limits`, `audit_logs`) has both `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`.
- **`transactions` policies** verify both `owner_id = auth.uid()` AND ownership of referenced `account_id`, `destination_account_id`, and `category_id`.
- **Private Storage Bucket (`receipts`)**: `public = false`, 5 MiB limit, restricted to `image/jpeg`, `image/png`, `image/webp`, and `application/pdf`. Storage policies verify `(storage.foldername(name))[1] = auth.uid()::text` so User B can never download or list User A's receipts.
