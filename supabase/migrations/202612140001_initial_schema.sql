-- Money Tracker+ Initial PostgreSQL Schema
-- Stores money strictly as BIGINT integer minor units (IDR exponent = 0).
-- Default timezone is Asia/Jakarta.
-- Balances are derived from accounts.opening_balance_minor + posted ledger transactions.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Shared updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. Profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT 'Owner',
  default_currency text NOT NULL DEFAULT 'IDR',
  timezone text NOT NULL DEFAULT 'Asia/Jakarta',
  monthly_cycle_type text NOT NULL DEFAULT 'calendar' CHECK (monthly_cycle_type IN ('calendar', 'payday')),
  payday_day integer NOT NULL DEFAULT 25 CHECK (payday_day BETWEEN 1 AND 31),
  monthly_savings_target_minor bigint NOT NULL DEFAULT 0 CHECK (monthly_savings_target_minor >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Auto-create profile on Supabase user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data ->> 'display_name', split_part(NEW.email, '@', 1), 'Owner'))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 2. Accounts
CREATE TABLE IF NOT EXISTS public.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('cash', 'bank', 'ewallet', 'savings', 'credit_card', 'other')),
  currency text NOT NULL DEFAULT 'IDR',
  opening_balance_minor bigint NOT NULL DEFAULT 0,
  institution text,
  icon text NOT NULL DEFAULT 'wallet',
  color text NOT NULL DEFAULT '#0f766e',
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_accounts_owner_active ON public.accounts (owner_id, is_archived);
CREATE TRIGGER trg_accounts_updated_at
  BEFORE UPDATE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Categories
CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('income', 'expense')),
  parent_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  icon text NOT NULL DEFAULT 'tag',
  color text NOT NULL DEFAULT '#334155',
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_categories_owner_kind ON public.categories (owner_id, kind, is_archived);
CREATE TRIGGER trg_categories_updated_at
  BEFORE UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Receipt Uploads (referenced by transactions)
CREATE TABLE IF NOT EXISTS public.receipt_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_path text,
  mime_type text NOT NULL,
  file_size_bytes integer NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),
  original_filename text NOT NULL,
  retention_policy text NOT NULL DEFAULT 'keep' CHECK (retention_policy IN ('keep', 'delete_after_extraction', 'delete_after_confirm')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'extracted', 'confirmed', 'deleted', 'failed')),
  extracted_payload jsonb,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_receipt_uploads_owner ON public.receipt_uploads (owner_id, status);
CREATE TRIGGER trg_receipt_uploads_updated_at
  BEFORE UPDATE ON public.receipt_uploads
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. Transactions (Canonical Ledger)
CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL,
  local_date date NOT NULL, -- Derived in Asia/Jakarta
  type text NOT NULL CHECK (type IN ('income', 'expense', 'transfer', 'adjustment')),
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('draft', 'posted')),
  is_expected boolean NOT NULL DEFAULT false,
  is_refund boolean NOT NULL DEFAULT false,
  adjustment_direction text CHECK (adjustment_direction IN ('credit', 'debit') OR adjustment_direction IS NULL),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  destination_account_id uuid REFERENCES public.accounts(id) ON DELETE RESTRICT,
  transfer_group_id uuid,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL DEFAULT 'IDR',
  category_id uuid REFERENCES public.categories(id) ON DELETE RESTRICT,
  category_name_snapshot text,
  merchant text,
  description text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  input_source text NOT NULL DEFAULT 'manual' CHECK (input_source IN ('manual', 'nlp', 'receipt', 'shortcut_text', 'shortcut_voice', 'shortcut_form', 'shortcut_image', 'csv_import', 'system')),
  ai_confidence numeric(4,3) CHECK (ai_confidence IS NULL OR (ai_confidence >= 0 AND ai_confidence <= 1)),
  ai_field_confidence jsonb,
  receipt_id uuid REFERENCES public.receipt_uploads(id) ON DELETE SET NULL,
  external_id text,
  idempotency_key text,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_transfer_destination CHECK (
    (type = 'transfer' AND destination_account_id IS NOT NULL AND destination_account_id <> account_id AND transfer_group_id IS NOT NULL)
    OR (type <> 'transfer' AND destination_account_id IS NULL)
  ),
  CONSTRAINT chk_adjustment_direction CHECK (
    (type = 'adjustment' AND adjustment_direction IS NOT NULL)
    OR (type <> 'adjustment')
  )
);

CREATE INDEX IF NOT EXISTS idx_transactions_owner_date ON public.transactions (owner_id, local_date DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_owner_status ON public.transactions (owner_id, status, type) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_owner_idempotency
  ON public.transactions (owner_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL AND deleted_at IS NULL;

CREATE TRIGGER trg_transactions_updated_at
  BEFORE UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. Transaction Splits
CREATE TABLE IF NOT EXISTS public.transaction_splits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  category_id uuid REFERENCES public.categories(id) ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_splits_tx ON public.transaction_splits (transaction_id);

-- 7. Tags & 8. Transaction Tags
CREATE TABLE IF NOT EXISTS public.tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  color text NOT NULL DEFAULT '#64748b',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, name)
);

CREATE TABLE IF NOT EXISTS public.transaction_tags (
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES public.tags(id) ON DELETE CASCADE,
  PRIMARY KEY (transaction_id, tag_id)
);

-- 9. Budgets
CREATE TABLE IF NOT EXISTS public.budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  month_key text NOT NULL CHECK (month_key ~ '^\d{4}-\d{2}$'),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL DEFAULT 'IDR',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, category_id, month_key)
);

CREATE TRIGGER trg_budgets_updated_at
  BEFORE UPDATE ON public.budgets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 10. Recurring Transaction Rules
CREATE TABLE IF NOT EXISTS public.recurring_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  destination_account_id uuid REFERENCES public.accounts(id) ON DELETE RESTRICT,
  category_id uuid REFERENCES public.categories(id) ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL DEFAULT 'IDR',
  cadence text NOT NULL CHECK (cadence IN ('weekly', 'monthly', 'yearly')),
  next_run_date date NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_recurring_rules_updated_at
  BEFORE UPDATE ON public.recurring_rules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 11. Savings Goals
CREATE TABLE IF NOT EXISTS public.savings_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  linked_account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL,
  target_amount_minor bigint NOT NULL CHECK (target_amount_minor > 0),
  current_saved_minor bigint NOT NULL DEFAULT 0 CHECK (current_saved_minor >= 0),
  target_date date,
  currency text NOT NULL DEFAULT 'IDR',
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_savings_goals_updated_at
  BEFORE UPDATE ON public.savings_goals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 12. AI Extraction Jobs
CREATE TABLE IF NOT EXISTS public.ai_extraction_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  model text NOT NULL,
  input_kind text NOT NULL CHECK (input_kind IN ('text', 'receipt_image', 'shortcut_text', 'shortcut_voice', 'shortcut_image')),
  status text NOT NULL CHECK (status IN ('succeeded', 'partial', 'failed')),
  confidence numeric(4,3),
  output_json jsonb,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 13. Import Jobs
CREATE TABLE IF NOT EXISTS public.import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_name text NOT NULL DEFAULT 'notion_csv',
  filename text NOT NULL,
  dry_run boolean NOT NULL DEFAULT false,
  total_rows integer NOT NULL DEFAULT 0,
  imported_rows integer NOT NULL DEFAULT 0,
  duplicate_rows integer NOT NULL DEFAULT 0,
  error_rows integer NOT NULL DEFAULT 0,
  error_summary jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 14. Personal API Tokens (Apple Shortcut; stores SHA-256 hash only)
CREATE TABLE IF NOT EXISTS public.personal_api_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  token_prefix text NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tokens_owner_active ON public.personal_api_tokens (owner_id) WHERE revoked_at IS NULL;

-- 15. API Rate Limits (for Shortcut / AI ingestion endpoints)
CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  bucket_key text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 1
);

-- 16. Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('create', 'edit', 'post', 'archive', 'delete', 'revoke', 'rotate', 'import')),
  actor text NOT NULL DEFAULT 'user',
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_owner_created ON public.audit_logs (owner_id, created_at DESC);
