-- Migration 202612220001: Account Reconciliation (Hardened Separate Immutable Snapshot/Event Model)
-- Additive & backward-compatible. Does NOT alter existing rows or transaction/goal lifecycle guards.
-- Adds a transaction ledger-lock trigger so every ledger writer shares the reconciliation account mutex.
-- Does NOT modify public.audit_row_change().
--
-- Global lock order across all reconciliation RPCs (deadlock prevention):
--   1. public.accounts (FOR UPDATE)
--   2. public.account_reconciliations (FOR UPDATE)
--   3. Dependent reversal rows if needed

-- 1. User-scoped account reconciliation table
CREATE TABLE IF NOT EXISTS public.account_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  cutoff_at timestamptz NOT NULL,
  business_timezone text NOT NULL DEFAULT 'Asia/Jakarta'
    CHECK (business_timezone = 'Asia/Jakarta'),
  ledger_balance_minor bigint NOT NULL,
  real_balance_minor bigint NOT NULL,
  difference_minor bigint NOT NULL,
  ledger_transaction_count integer NOT NULL CHECK (ledger_transaction_count >= 0),
  ledger_fingerprint text NOT NULL CHECK (length(trim(ledger_fingerprint)) > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted', 'reversed')),
  reason_code text NOT NULL CHECK (
    reason_code IN (
      'opening_gap',
      'missing_transactions',
      'bank_fee_or_interest',
      'statement_sync',
      'liability_statement_sync',
      'other',
      'reversal'
    )
  ),
  note text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz,
  reversed_at timestamptz,
  reversal_of uuid REFERENCES public.account_reconciliations(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  reversed_by_id uuid REFERENCES public.account_reconciliations(id) ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  posted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reversed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT chk_account_reconciliations_diff
    CHECK (difference_minor = real_balance_minor - ledger_balance_minor),
  CONSTRAINT chk_account_reconciliations_no_self_reversal
    CHECK (reversal_of IS NULL OR reversal_of <> id),
  CONSTRAINT chk_account_reconciliations_reason_vs_reversal
    CHECK (
      (reversal_of IS NULL AND reason_code <> 'reversal')
      OR (reversal_of IS NOT NULL AND reason_code = 'reversal')
    ),
  CONSTRAINT chk_account_reconciliations_actor_lifecycle
    CHECK (
      (status = 'draft' AND posted_by IS NULL AND reversed_by IS NULL)
      OR (status = 'posted' AND reversed_by IS NULL)
      OR (status = 'reversed')
    ),
  CONSTRAINT chk_account_reconciliations_status_timestamps
    CHECK (
      (status = 'draft' AND posted_at IS NULL AND reversed_at IS NULL AND reversal_of IS NULL AND reversed_by_id IS NULL)
      OR (status = 'posted' AND posted_at IS NOT NULL AND reversed_at IS NULL AND reversed_by_id IS NULL)
      OR (status = 'reversed' AND posted_at IS NOT NULL AND reversed_at IS NOT NULL AND reversed_by_id IS NOT NULL AND reversal_of IS NULL)
    )
);

-- One active (unreversed) reconciliation per account and exact millisecond cutoff
CREATE UNIQUE INDEX IF NOT EXISTS uq_account_reconciliations_active_cutoff
  ON public.account_reconciliations (owner_id, account_id, cutoff_at)
  WHERE status = 'posted' AND reversal_of IS NULL;

-- One and only one reversal per posted reconciliation
CREATE UNIQUE INDEX IF NOT EXISTS uq_account_reconciliations_reversal_of
  ON public.account_reconciliations (reversal_of)
  WHERE reversal_of IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_account_reconciliations_reversed_by
  ON public.account_reconciliations (reversed_by_id)
  WHERE reversed_by_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_account_reconciliations_owner_account_cutoff
  ON public.account_reconciliations (owner_id, account_id, cutoff_at DESC);

-- 2. Row Level Security: FORCE RLS, owner SELECT ONLY (all mutations must go through hardened RPCs)
ALTER TABLE public.account_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_reconciliations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS account_reconciliations_select_own ON public.account_reconciliations;
CREATE POLICY account_reconciliations_select_own
  ON public.account_reconciliations
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS account_reconciliations_insert_own_draft ON public.account_reconciliations;
DROP POLICY IF EXISTS account_reconciliations_update_own_draft ON public.account_reconciliations;

REVOKE ALL ON TABLE public.account_reconciliations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.account_reconciliations TO authenticated;
GRANT ALL ON TABLE public.account_reconciliations TO service_role;

-- 3. Ledger-write serialization.
-- Every transaction mutation locks all affected account rows before changing ledger-visible state.
-- Reconciliation RPCs lock the same account rows before computing their authoritative cutoff state,
-- so a concurrent writer is ordered wholly before or wholly after reconciliation posting.
CREATE OR REPLACE FUNCTION public.lock_transaction_ledger_accounts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_owner_id uuid;
  v_account_ids uuid[];
  v_account_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_owner_id := NEW.owner_id;
    v_account_ids := ARRAY[NEW.account_id, NEW.destination_account_id];
  ELSIF TG_OP = 'DELETE' THEN
    v_owner_id := OLD.owner_id;
    v_account_ids := ARRAY[OLD.account_id, OLD.destination_account_id];
  ELSE
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
      RAISE EXCEPTION 'TX_OWNER_IMMUTABLE: Transaction owner cannot change';
    END IF;
    v_owner_id := NEW.owner_id;
    v_account_ids := ARRAY[OLD.account_id, OLD.destination_account_id, NEW.account_id, NEW.destination_account_id];
  END IF;

  SELECT COALESCE(array_agg(account_id ORDER BY account_id), ARRAY[]::uuid[])
  INTO v_account_ids
  FROM (
    SELECT DISTINCT account_id
    FROM unnest(v_account_ids) AS affected(account_id)
    WHERE account_id IS NOT NULL
  ) AS deduplicated;

  FOREACH v_account_id IN ARRAY v_account_ids
  LOOP
    PERFORM 1
    FROM public.accounts
    WHERE owner_id = v_owner_id AND id = v_account_id
    ORDER BY id
    FOR UPDATE;

    -- Account/owner integrity is mandatory for INSERT/UPDATE. During an account or owner cascade,
    -- the referenced account can already be disappearing; DELETE must remain cascade-safe.
    IF NOT FOUND AND TG_OP <> 'DELETE' THEN
      RAISE EXCEPTION 'TX_ACCOUNT_NOT_FOUND: Account not found for transaction owner';
    END IF;
  END LOOP;

  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.lock_transaction_ledger_accounts() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_transactions_ledger_lock ON public.transactions;
CREATE TRIGGER trg_transactions_ledger_lock
  BEFORE INSERT OR UPDATE OR DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.lock_transaction_ledger_accounts();

-- 4. Hardened immutability & lifecycle guard trigger (GUC NULL-safe)
CREATE OR REPLACE FUNCTION public.guard_account_reconciliation_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_in_post boolean := (COALESCE(current_setting('app.reconciliation_post_in_progress', true), '') = '1');
  v_in_reverse boolean := (COALESCE(current_setting('app.reconciliation_reverse_in_progress', true), '') = '1');
  v_in_draft boolean := (COALESCE(current_setting('app.reconciliation_draft_in_progress', true), '') = '1');
  v_caller uuid := auth.uid();
  v_orig public.account_reconciliations;
  v_rev public.account_reconciliations;
  v_only_actor_nulled boolean := false;
BEGIN
  -- Allow whole-owner cascade teardown ONLY when owning auth.users record no longer exists
  IF TG_OP IN ('UPDATE', 'DELETE') AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.owner_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Allow strictly FK-driven ON DELETE SET NULL on actor columns when referenced auth.users row no longer exists
  IF TG_OP = 'UPDATE' THEN
    v_only_actor_nulled := (
      NEW.id IS NOT DISTINCT FROM OLD.id
      AND NEW.owner_id IS NOT DISTINCT FROM OLD.owner_id
      AND NEW.account_id IS NOT DISTINCT FROM OLD.account_id
      AND NEW.cutoff_at IS NOT DISTINCT FROM OLD.cutoff_at
      AND NEW.business_timezone IS NOT DISTINCT FROM OLD.business_timezone
      AND NEW.ledger_balance_minor IS NOT DISTINCT FROM OLD.ledger_balance_minor
      AND NEW.real_balance_minor IS NOT DISTINCT FROM OLD.real_balance_minor
      AND NEW.difference_minor IS NOT DISTINCT FROM OLD.difference_minor
      AND NEW.ledger_transaction_count IS NOT DISTINCT FROM OLD.ledger_transaction_count
      AND NEW.ledger_fingerprint IS NOT DISTINCT FROM OLD.ledger_fingerprint
      AND NEW.status IS NOT DISTINCT FROM OLD.status
      AND NEW.reason_code IS NOT DISTINCT FROM OLD.reason_code
      AND NEW.note IS NOT DISTINCT FROM OLD.note
      AND NEW.version IS NOT DISTINCT FROM OLD.version
      AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
      AND NEW.updated_at IS NOT DISTINCT FROM OLD.updated_at
      AND NEW.posted_at IS NOT DISTINCT FROM OLD.posted_at
      AND NEW.reversed_at IS NOT DISTINCT FROM OLD.reversed_at
      AND NEW.reversal_of IS NOT DISTINCT FROM OLD.reversal_of
      AND NEW.reversed_by_id IS NOT DISTINCT FROM OLD.reversed_by_id
      AND (
        NEW.created_by IS DISTINCT FROM OLD.created_by
        OR NEW.posted_by IS DISTINCT FROM OLD.posted_by
        OR NEW.reversed_by IS DISTINCT FROM OLD.reversed_by
      )
      AND (NEW.created_by IS NOT DISTINCT FROM OLD.created_by OR (NEW.created_by IS NULL AND OLD.created_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.created_by)))
      AND (NEW.posted_by IS NOT DISTINCT FROM OLD.posted_by OR (NEW.posted_by IS NULL AND OLD.posted_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.posted_by)))
      AND (NEW.reversed_by IS NOT DISTINCT FROM OLD.reversed_by OR (NEW.reversed_by IS NULL AND OLD.reversed_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.reversed_by)))
    );
    IF v_only_actor_nulled THEN
      RETURN NEW;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RECONCILIATION_DELETE_FORBIDDEN: Account reconciliations cannot be deleted';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'draft' AND v_in_draft AND NOT v_in_reverse AND NOT v_in_post THEN
      IF NEW.reason_code = 'reversal'
        OR NEW.reversal_of IS NOT NULL
        OR NEW.reversed_by_id IS NOT NULL
        OR NEW.posted_at IS NOT NULL
        OR NEW.reversed_at IS NOT NULL
        OR NEW.posted_by IS NOT NULL
        OR NEW.reversed_by IS NOT NULL
        OR NEW.created_by IS DISTINCT FROM NEW.owner_id
        OR (v_caller IS NOT NULL AND NEW.owner_id IS DISTINCT FROM v_caller)
      THEN
        RAISE EXCEPTION 'RECONCILIATION_DIRECT_MUTATION_FORBIDDEN: Invalid draft metadata';
      END IF;
      RETURN NEW;
    END IF;

    IF NEW.status = 'posted' AND NEW.reversal_of IS NOT NULL AND v_in_reverse AND NOT v_in_draft AND NOT v_in_post THEN
      IF NEW.reason_code <> 'reversal'
        OR NEW.created_by IS DISTINCT FROM NEW.owner_id
        OR NEW.posted_by IS DISTINCT FROM NEW.owner_id
        OR NEW.reversed_by IS NOT NULL
        OR NEW.reversed_by_id IS NOT NULL
        OR NEW.reversed_at IS NOT NULL
        OR (v_caller IS NOT NULL AND NEW.owner_id IS DISTINCT FROM v_caller)
      THEN
        RAISE EXCEPTION 'RECONCILIATION_DIRECT_MUTATION_FORBIDDEN: Invalid reversal metadata';
      END IF;
      SELECT * INTO v_orig FROM public.account_reconciliations WHERE id = NEW.reversal_of;
      IF NOT FOUND
        OR v_orig.owner_id IS DISTINCT FROM NEW.owner_id
        OR v_orig.account_id IS DISTINCT FROM NEW.account_id
        OR v_orig.status <> 'posted'
        OR v_orig.reversal_of IS NOT NULL
        OR NEW.difference_minor <> -v_orig.difference_minor
      THEN
        RAISE EXCEPTION 'RECONCILIATION_DIRECT_MUTATION_FORBIDDEN: Reversal does not match original reconciliation';
      END IF;
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'RECONCILIATION_DIRECT_MUTATION_FORBIDDEN: Reconciliations must be created via approved RPCs';
  END IF;

  -- TG_OP = 'UPDATE'
  IF OLD.status = 'reversed' THEN
    RAISE EXCEPTION 'RECONCILIATION_IMMUTABLE: Reversed reconciliations are strictly immutable';
  END IF;

  IF OLD.status = 'posted' THEN
    IF OLD.reversal_of IS NOT NULL THEN
      RAISE EXCEPTION 'RECONCILIATION_IMMUTABLE: Reversal reconciliations are strictly immutable';
    END IF;
    IF NOT v_in_reverse THEN
      RAISE EXCEPTION 'RECONCILIATION_DIRECT_MUTATION_FORBIDDEN: Posted reconciliations are immutable; use reverse_reconciliation_atomic';
    END IF;
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id
      OR NEW.account_id IS DISTINCT FROM OLD.account_id
      OR NEW.cutoff_at IS DISTINCT FROM OLD.cutoff_at
      OR NEW.business_timezone IS DISTINCT FROM OLD.business_timezone
      OR NEW.ledger_balance_minor IS DISTINCT FROM OLD.ledger_balance_minor
      OR NEW.real_balance_minor IS DISTINCT FROM OLD.real_balance_minor
      OR NEW.difference_minor IS DISTINCT FROM OLD.difference_minor
      OR NEW.ledger_transaction_count IS DISTINCT FROM OLD.ledger_transaction_count
      OR NEW.ledger_fingerprint IS DISTINCT FROM OLD.ledger_fingerprint
      OR NEW.reason_code IS DISTINCT FROM OLD.reason_code
      OR NEW.note IS DISTINCT FROM OLD.note
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
      OR NEW.created_by IS DISTINCT FROM OLD.created_by
      OR NEW.posted_at IS DISTINCT FROM OLD.posted_at
      OR NEW.posted_by IS DISTINCT FROM OLD.posted_by
      OR NEW.reversal_of IS DISTINCT FROM OLD.reversal_of
      OR NEW.status IS DISTINCT FROM 'reversed'
      OR NEW.reversed_at IS NULL
      OR NEW.reversed_by_id IS NULL
      OR NEW.reversed_by IS DISTINCT FROM COALESCE(v_caller, OLD.owner_id)
    THEN
      RAISE EXCEPTION 'RECONCILIATION_IMMUTABLE: Invalid transition from posted reconciliation';
    END IF;
    SELECT * INTO v_rev FROM public.account_reconciliations WHERE id = NEW.reversed_by_id;
    IF NOT FOUND
      OR v_rev.owner_id IS DISTINCT FROM OLD.owner_id
      OR v_rev.account_id IS DISTINCT FROM OLD.account_id
      OR v_rev.status <> 'posted'
      OR v_rev.reason_code <> 'reversal'
      OR v_rev.reversal_of IS DISTINCT FROM OLD.id
    THEN
      RAISE EXCEPTION 'RECONCILIATION_IMMUTABLE: Invalid reversal link on posted reconciliation';
    END IF;
    RETURN NEW;
  END IF;

  -- OLD.status = 'draft'
  IF NEW.status = 'posted' AND v_in_post AND NOT v_in_reverse AND NOT v_in_draft THEN
    IF OLD.reason_code = 'reversal'
      OR OLD.reversal_of IS NOT NULL
      OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
      OR NEW.account_id IS DISTINCT FROM OLD.account_id
      OR NEW.cutoff_at IS DISTINCT FROM OLD.cutoff_at
      OR NEW.business_timezone IS DISTINCT FROM OLD.business_timezone
      OR NEW.ledger_balance_minor IS DISTINCT FROM OLD.ledger_balance_minor
      OR NEW.real_balance_minor IS DISTINCT FROM OLD.real_balance_minor
      OR NEW.difference_minor IS DISTINCT FROM OLD.difference_minor
      OR NEW.ledger_transaction_count IS DISTINCT FROM OLD.ledger_transaction_count
      OR NEW.ledger_fingerprint IS DISTINCT FROM OLD.ledger_fingerprint
      OR NEW.reason_code IS DISTINCT FROM OLD.reason_code
      OR NEW.note IS DISTINCT FROM OLD.note
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
      OR NEW.created_by IS DISTINCT FROM OLD.created_by
      OR NEW.reversal_of IS NOT NULL
      OR NEW.reversed_at IS NOT NULL
      OR NEW.reversed_by_id IS NOT NULL
      OR NEW.reversed_by IS NOT NULL
      OR NEW.posted_at IS NULL
      OR NEW.posted_by IS DISTINCT FROM COALESCE(v_caller, OLD.owner_id)
    THEN
      RAISE EXCEPTION 'RECONCILIATION_IMMUTABLE: Invalid transition from draft reconciliation';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'RECONCILIATION_DIRECT_MUTATION_FORBIDDEN: Draft reconciliations must be updated via approved RPCs';
END;
$$;

REVOKE ALL ON FUNCTION public.guard_account_reconciliation_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_account_reconciliations_guard ON public.account_reconciliations;
CREATE TRIGGER trg_account_reconciliations_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.account_reconciliations
  FOR EACH ROW EXECUTE FUNCTION public.guard_account_reconciliation_mutation();

-- 4. Dedicated audit trigger for account_reconciliations (does NOT touch shared audit_row_change)
CREATE OR REPLACE FUNCTION public.audit_reconciliation_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_action text;
  v_actor text := COALESCE(auth.uid()::text, NULLIF(trim(COALESCE(current_setting('app.actor', true), '')), ''), 'system');
  v_reason text := NULLIF(trim(COALESCE(current_setting('app.audit_reason', true), '')), '');
  v_before jsonb := NULL;
  v_after jsonb := NULL;
  v_meta jsonb := jsonb_build_object('op', TG_OP, 'table', TG_TABLE_NAME);
BEGIN
  -- Skip audit emission during whole-owner cascade teardown
  IF TG_OP IN ('UPDATE', 'DELETE') AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.owner_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Skip audit noise for FK-driven ON DELETE SET NULL actor clearing when no other field changed
  IF TG_OP = 'UPDATE'
    AND NEW.status IS NOT DISTINCT FROM OLD.status
    AND NEW.version IS NOT DISTINCT FROM OLD.version
    AND NEW.updated_at IS NOT DISTINCT FROM OLD.updated_at
    AND (
      NEW.created_by IS DISTINCT FROM OLD.created_by
      OR NEW.posted_by IS DISTINCT FROM OLD.posted_by
      OR NEW.reversed_by IS DISTINCT FROM OLD.reversed_by
    )
  THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_after := to_jsonb(NEW);
    IF NEW.status = 'posted' AND NEW.reversal_of IS NOT NULL THEN
      v_action := 'post';
      v_meta := v_meta || jsonb_build_object('reversal_of', NEW.reversal_of);
    ELSE
      v_action := 'create';
    END IF;
    v_reason := COALESCE(v_reason, NULLIF(trim(NEW.note), ''), NEW.reason_code);
  ELSIF TG_OP = 'UPDATE' THEN
    v_before := to_jsonb(OLD);
    v_after := to_jsonb(NEW);
    IF OLD.status = 'draft' AND NEW.status = 'posted' THEN
      v_action := 'post';
      v_reason := COALESCE(v_reason, NULLIF(trim(NEW.note), ''), NEW.reason_code);
    ELSIF OLD.status = 'posted' AND NEW.status = 'reversed' THEN
      v_action := 'void';
      v_meta := v_meta || jsonb_build_object('reversed_by_id', NEW.reversed_by_id);
    ELSE
      v_action := 'edit';
    END IF;
  ELSE
    RETURN OLD;
  END IF;

  INSERT INTO public.audit_logs (owner_id, entity_type, entity_id, action, actor, reason, before_state, after_state, metadata)
  VALUES (
    COALESCE(NEW.owner_id, OLD.owner_id),
    'account_reconciliations',
    COALESCE(NEW.id, OLD.id),
    v_action,
    v_actor,
    v_reason,
    v_before,
    v_after,
    v_meta
  );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.audit_reconciliation_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit_account_reconciliations ON public.account_reconciliations;
CREATE TRIGGER trg_audit_account_reconciliations
  AFTER INSERT OR UPDATE ON public.account_reconciliations
  FOR EACH ROW EXECUTE FUNCTION public.audit_reconciliation_change();

-- 5. Canonical cutoff-state RPC (exact millisecond truncation & SHA-256 parity with src/domain/reconciliation.ts)
CREATE OR REPLACE FUNCTION public.compute_account_cutoff_state(
  p_account_id uuid,
  p_cutoff_at timestamptz,
  p_business_timezone text DEFAULT 'Asia/Jakarta',
  p_before_posted_at timestamptz DEFAULT NULL,
  p_exclude_reconciliation_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_is_service boolean := (COALESCE(current_setting('role', true), '') = 'service_role');
  v_acct public.accounts;
  v_cutoff_ms bigint;
  v_before_posted_ms bigint;
  v_cutoff_iso timestamptz;
  v_tx_cnt integer := 0;
  v_tx_net bigint := 0;
  v_tx_lines text := '';
  v_tx_hash text;
  v_rec_cnt integer := 0;
  v_rec_net bigint := 0;
  v_rec_lines text := '';
  v_rec_hash text;
  v_ledger_balance bigint;
  v_fingerprint text;
BEGIN
  IF p_business_timezone IS DISTINCT FROM 'Asia/Jakarta' THEN
    RAISE EXCEPTION 'RECONCILIATION_UNSUPPORTED_TIMEZONE: Only Asia/Jakarta is currently supported';
  END IF;
  IF p_cutoff_at IS NULL THEN
    RAISE EXCEPTION 'RECONCILIATION_INVALID_CUTOFF: cutoff_at is required';
  END IF;

  -- Strictly non-spoofable authorization check BEFORE reading account existence (anti-oracle)
  IF v_is_service THEN
    SELECT * INTO v_acct FROM public.accounts WHERE id = p_account_id;
  ELSE
    IF v_caller IS NULL THEN
      RAISE EXCEPTION 'RECONCILIATION_UNAUTHENTICATED: Authentication required';
    END IF;
    SELECT * INTO v_acct FROM public.accounts WHERE id = p_account_id AND owner_id = v_caller;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECONCILIATION_ACCOUNT_NOT_FOUND: Account not found';
  END IF;

  -- Truncate to exact milliseconds to match JS Date.parse / Date.toISOString precision
  v_cutoff_ms := floor(extract(epoch FROM p_cutoff_at) * 1000)::bigint;
  v_cutoff_iso := to_timestamp(v_cutoff_ms / 1000.0);
  v_before_posted_ms := CASE
    WHEN p_before_posted_at IS NULL THEN NULL
    ELSE floor(extract(epoch FROM p_before_posted_at) * 1000)::bigint
  END;

  WITH tx_deltas AS (
    SELECT
      t.id::text AS id_txt,
      (
        CASE
          WHEN t.type = 'income' AND t.account_id = p_account_id THEN
            (CASE WHEN t.reverses_transaction_id IS NOT NULL THEN -1 ELSE 1 END) * t.amount_minor
          WHEN t.type = 'expense' AND t.account_id = p_account_id THEN
            (CASE WHEN t.reverses_transaction_id IS NOT NULL THEN -1 ELSE 1 END)
            * (CASE WHEN t.is_refund THEN t.amount_minor ELSE -t.amount_minor END)
          WHEN t.type = 'transfer' THEN
            (CASE WHEN t.account_id = p_account_id THEN -t.amount_minor ELSE 0 END)
            + (CASE WHEN t.destination_account_id = p_account_id THEN t.amount_minor ELSE 0 END)
          WHEN t.type = 'adjustment' AND t.account_id = p_account_id THEN
            (CASE WHEN t.reverses_transaction_id IS NOT NULL THEN -1 ELSE 1 END)
            * (CASE WHEN t.adjustment_direction = 'debit' THEN -t.amount_minor ELSE t.amount_minor END)
          ELSE 0
        END
      )::bigint AS delta
    FROM public.transactions t
    LEFT JOIN public.transactions orig
      ON orig.id = t.reverses_transaction_id
     AND orig.owner_id = t.owner_id
     AND orig.deleted_at IS NULL
    WHERE t.owner_id = v_acct.owner_id
      AND t.deleted_at IS NULL
      AND t.status = 'posted'
      AND t.is_expected = false
      AND (t.account_id = p_account_id OR t.destination_account_id = p_account_id)
      -- Include linked reversals whose original occurred at/before cutoff so post-cutoff voids never double-count
      AND floor(
            extract(
              epoch FROM LEAST(
                t.occurred_at,
                CASE WHEN t.reverses_transaction_id IS NOT NULL THEN COALESCE(orig.occurred_at, t.occurred_at) ELSE t.occurred_at END
              )
            ) * 1000
          )::bigint <= v_cutoff_ms
  )
  SELECT
    count(*)::integer,
    COALESCE(sum(delta), 0)::bigint,
    COALESCE(string_agg(id_txt || ':' || delta::text, E'\n' ORDER BY id_txt COLLATE "C"), '')
  INTO v_tx_cnt, v_tx_net, v_tx_lines
  FROM tx_deltas;

  WITH rec_deltas AS (
    SELECT
      r.id::text AS id_txt,
      r.difference_minor::bigint AS delta
    FROM public.account_reconciliations r
    WHERE r.owner_id = v_acct.owner_id
      AND r.account_id = p_account_id
      AND r.status IN ('posted', 'reversed')
      AND floor(extract(epoch FROM r.cutoff_at) * 1000)::bigint <= v_cutoff_ms
      AND (p_exclude_reconciliation_id IS NULL OR r.id <> p_exclude_reconciliation_id)
      AND (
        v_before_posted_ms IS NULL
        OR r.posted_at IS NULL
        OR floor(extract(epoch FROM r.posted_at) * 1000)::bigint < v_before_posted_ms
      )
  )
  SELECT
    count(*)::integer,
    COALESCE(sum(delta), 0)::bigint,
    COALESCE(string_agg(id_txt || ':' || delta::text, E'\n' ORDER BY id_txt COLLATE "C"), '')
  INTO v_rec_cnt, v_rec_net, v_rec_lines
  FROM rec_deltas;

  v_tx_hash := encode(sha256(convert_to(v_tx_lines, 'UTF8')), 'hex');
  v_rec_hash := encode(sha256(convert_to(v_rec_lines, 'UTF8')), 'hex');
  v_ledger_balance := v_acct.opening_balance_minor + v_tx_net + v_rec_net;

  v_fingerprint := format(
    'v1|acct=%s|open=%s|cutoff=%s|tx=%s:%s:%s|rec=%s:%s:%s',
    p_account_id::text,
    v_acct.opening_balance_minor::text,
    v_cutoff_ms::text,
    v_tx_cnt::text,
    v_tx_net::text,
    v_tx_hash,
    v_rec_cnt::text,
    v_rec_net::text,
    v_rec_hash
  );

  RETURN jsonb_build_object(
    'account_id', p_account_id,
    'cutoff_at', v_cutoff_iso,
    'business_timezone', p_business_timezone,
    'opening_balance_minor', v_acct.opening_balance_minor,
    'transaction_net_minor', v_tx_net,
    'reconciliation_adjustment_minor', v_rec_net,
    'ledger_balance_minor', v_ledger_balance,
    'ledger_transaction_count', v_tx_cnt,
    'posted_reconciliation_count', v_rec_cnt,
    'ledger_fingerprint', v_fingerprint
  );
END;
$$;

REVOKE ALL ON FUNCTION public.compute_account_cutoff_state(uuid, timestamptz, text, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_account_cutoff_state(uuid, timestamptz, text, timestamptz, uuid) TO authenticated, service_role;

-- 6. Atomic draft creation RPC (Lock order: accounts -> account_reconciliations; GUC save/restore)
CREATE OR REPLACE FUNCTION public.create_reconciliation_draft_atomic(
  p_account_id uuid,
  p_cutoff_at timestamptz,
  p_business_timezone text,
  p_real_balance_minor bigint,
  p_reason_code text,
  p_note text DEFAULT ''
)
RETURNS public.account_reconciliations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_acct public.accounts;
  v_state jsonb;
  v_cutoff_iso timestamptz;
  v_ledger bigint;
  v_tx_cnt integer;
  v_fp text;
  v_row public.account_reconciliations;
  v_prev_draft_guc text := COALESCE(current_setting('app.reconciliation_draft_in_progress', true), '');
  v_prev_actor_guc text := COALESCE(current_setting('app.actor', true), '');
  v_prev_reason_guc text := COALESCE(current_setting('app.audit_reason', true), '');
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'RECONCILIATION_UNAUTHENTICATED: Authentication required';
  END IF;
  IF p_reason_code IS NULL OR p_reason_code NOT IN (
    'opening_gap', 'missing_transactions', 'bank_fee_or_interest', 'statement_sync', 'liability_statement_sync', 'other'
  ) THEN
    RAISE EXCEPTION 'RECONCILIATION_INVALID_REASON: Invalid reason_code';
  END IF;
  IF p_cutoff_at IS NULL THEN
    RAISE EXCEPTION 'RECONCILIATION_INVALID_CUTOFF: cutoff_at is required';
  END IF;

  -- Lock 1: public.accounts
  SELECT * INTO v_acct
  FROM public.accounts
  WHERE id = p_account_id AND owner_id = v_caller
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECONCILIATION_ACCOUNT_NOT_FOUND: Account not found';
  END IF;

  v_cutoff_iso := to_timestamp(floor(extract(epoch FROM p_cutoff_at) * 1000)::bigint / 1000.0);
  v_state := public.compute_account_cutoff_state(p_account_id, v_cutoff_iso, p_business_timezone, NULL, NULL);
  v_ledger := (v_state ->> 'ledger_balance_minor')::bigint;
  v_tx_cnt := (v_state ->> 'ledger_transaction_count')::integer;
  v_fp := v_state ->> 'ledger_fingerprint';

  BEGIN
    PERFORM set_config('app.reconciliation_draft_in_progress', '1', true);
    PERFORM set_config('app.actor', v_caller::text, true);
    PERFORM set_config('app.audit_reason', COALESCE(NULLIF(trim(p_note), ''), p_reason_code), true);

    INSERT INTO public.account_reconciliations (
      owner_id,
      account_id,
      cutoff_at,
      business_timezone,
      ledger_balance_minor,
      real_balance_minor,
      difference_minor,
      ledger_transaction_count,
      ledger_fingerprint,
      status,
      reason_code,
      note,
      version,
      created_by
    ) VALUES (
      v_caller,
      p_account_id,
      v_cutoff_iso,
      p_business_timezone,
      v_ledger,
      p_real_balance_minor,
      p_real_balance_minor - v_ledger,
      v_tx_cnt,
      v_fp,
      'draft',
      p_reason_code,
      COALESCE(trim(p_note), ''),
      1,
      v_caller
    )
    RETURNING * INTO v_row;

    PERFORM set_config('app.reconciliation_draft_in_progress', v_prev_draft_guc, true);
    PERFORM set_config('app.actor', v_prev_actor_guc, true);
    PERFORM set_config('app.audit_reason', v_prev_reason_guc, true);
    RETURN v_row;
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.reconciliation_draft_in_progress', v_prev_draft_guc, true);
    PERFORM set_config('app.actor', v_prev_actor_guc, true);
    PERFORM set_config('app.audit_reason', v_prev_reason_guc, true);
    RAISE;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.create_reconciliation_draft_atomic(uuid, timestamptz, text, bigint, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.create_reconciliation_draft_atomic(uuid, timestamptz, text, bigint, text, text) TO authenticated;

-- 7. Guarded atomic posting RPC (Global lock order: accounts -> account_reconciliations; GUC save/restore)
CREATE OR REPLACE FUNCTION public.post_reconciliation_atomic(
  p_reconciliation_id uuid,
  p_expected_ledger_balance_minor bigint,
  p_expected_real_balance_minor bigint,
  p_expected_version integer,
  p_expected_fingerprint text
)
RETURNS public.account_reconciliations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_account_id uuid;
  v_acct public.accounts;
  v_draft public.account_reconciliations;
  v_state jsonb;
  v_live_ledger bigint;
  v_live_cnt integer;
  v_live_fp text;
  v_posted public.account_reconciliations;
  v_constraint text;
  v_prev_post_guc text := COALESCE(current_setting('app.reconciliation_post_in_progress', true), '');
  v_prev_actor_guc text := COALESCE(current_setting('app.actor', true), '');
  v_prev_reason_guc text := COALESCE(current_setting('app.audit_reason', true), '');
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'RECONCILIATION_UNAUTHENTICATED: Authentication required';
  END IF;

  -- Non-locking owner-scoped lookup to discover account_id for global lock ordering
  SELECT r.account_id INTO v_account_id
  FROM public.account_reconciliations r
  WHERE r.id = p_reconciliation_id AND r.owner_id = v_caller;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECONCILIATION_NOT_FOUND: Reconciliation not found';
  END IF;

  -- Lock 1: public.accounts
  SELECT * INTO v_acct
  FROM public.accounts
  WHERE id = v_account_id AND owner_id = v_caller
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECONCILIATION_ACCOUNT_NOT_FOUND: Account not found';
  END IF;

  -- Lock 2: public.account_reconciliations
  SELECT * INTO v_draft
  FROM public.account_reconciliations
  WHERE id = p_reconciliation_id AND owner_id = v_caller AND account_id = v_account_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECONCILIATION_NOT_FOUND: Reconciliation not found';
  END IF;

  IF v_draft.reversal_of IS NOT NULL OR v_draft.reason_code = 'reversal' OR v_draft.reversed_by_id IS NOT NULL OR v_draft.reversed_at IS NOT NULL THEN
    RAISE EXCEPTION 'RECONCILIATION_DIRECT_MUTATION_FORBIDDEN: Malformed reversal draft cannot be posted';
  END IF;
  IF v_draft.status <> 'draft' THEN
    RAISE EXCEPTION 'RECONCILIATION_NOT_DRAFT: Only draft reconciliations can be posted';
  END IF;

  IF v_draft.version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'RECONCILIATION_STALE_PREVIEW: Draft version changed';
  END IF;
  IF v_draft.real_balance_minor IS DISTINCT FROM p_expected_real_balance_minor THEN
    RAISE EXCEPTION 'RECONCILIATION_STALE_PREVIEW: Real balance differs from reviewed preview';
  END IF;

  -- Enforce one active posted reconciliation per account and cutoff
  IF EXISTS (
    SELECT 1 FROM public.account_reconciliations r
    WHERE r.owner_id = v_caller
      AND r.account_id = v_draft.account_id
      AND r.cutoff_at = v_draft.cutoff_at
      AND r.status = 'posted'
      AND r.reversal_of IS NULL
  ) THEN
    RAISE EXCEPTION 'RECONCILIATION_DUPLICATE_CUTOFF: Active posted reconciliation already exists for this account and cutoff';
  END IF;

  -- Recompute authoritative cutoff state under account lock
  v_state := public.compute_account_cutoff_state(
    v_draft.account_id,
    v_draft.cutoff_at,
    v_draft.business_timezone,
    NULL,
    v_draft.id
  );
  v_live_ledger := (v_state ->> 'ledger_balance_minor')::bigint;
  v_live_cnt := (v_state ->> 'ledger_transaction_count')::integer;
  v_live_fp := v_state ->> 'ledger_fingerprint';

  IF v_live_ledger IS DISTINCT FROM p_expected_ledger_balance_minor
    OR v_live_ledger IS DISTINCT FROM v_draft.ledger_balance_minor
    OR v_live_cnt IS DISTINCT FROM v_draft.ledger_transaction_count
    OR v_live_fp IS DISTINCT FROM p_expected_fingerprint
    OR v_live_fp IS DISTINCT FROM v_draft.ledger_fingerprint
  THEN
    RAISE EXCEPTION 'RECONCILIATION_STALE_PREVIEW: Ledger state changed since preview; refresh preview before posting';
  END IF;

  BEGIN
    PERFORM set_config('app.reconciliation_post_in_progress', '1', true);
    PERFORM set_config('app.actor', v_caller::text, true);
    PERFORM set_config('app.audit_reason', COALESCE(NULLIF(trim(v_draft.note), ''), v_draft.reason_code), true);

    UPDATE public.account_reconciliations
    SET
      status = 'posted',
      posted_at = now(),
      posted_by = v_caller,
      version = v_draft.version + 1,
      updated_at = now()
    WHERE id = v_draft.id
    RETURNING * INTO v_posted;

    PERFORM set_config('app.reconciliation_post_in_progress', v_prev_post_guc, true);
    PERFORM set_config('app.actor', v_prev_actor_guc, true);
    PERFORM set_config('app.audit_reason', v_prev_reason_guc, true);
    RETURN v_posted;
  EXCEPTION
    WHEN unique_violation THEN
      PERFORM set_config('app.reconciliation_post_in_progress', v_prev_post_guc, true);
      PERFORM set_config('app.actor', v_prev_actor_guc, true);
      PERFORM set_config('app.audit_reason', v_prev_reason_guc, true);
      GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
      IF v_constraint = 'uq_account_reconciliations_active_cutoff' THEN
        RAISE EXCEPTION 'RECONCILIATION_DUPLICATE_CUTOFF: Active posted reconciliation already exists for this account and cutoff';
      END IF;
      RAISE;
    WHEN OTHERS THEN
      PERFORM set_config('app.reconciliation_post_in_progress', v_prev_post_guc, true);
      PERFORM set_config('app.actor', v_prev_actor_guc, true);
      PERFORM set_config('app.audit_reason', v_prev_reason_guc, true);
      RAISE;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.post_reconciliation_atomic(uuid, bigint, bigint, integer, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.post_reconciliation_atomic(uuid, bigint, bigint, integer, text) TO authenticated;

-- 8. Guarded atomic reversal RPC (Global lock order: accounts -> account_reconciliations; GUC save/restore)
CREATE OR REPLACE FUNCTION public.reverse_reconciliation_atomic(
  p_reconciliation_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_reason text := trim(COALESCE(p_reason, ''));
  v_account_id uuid;
  v_acct public.accounts;
  v_orig public.account_reconciliations;
  v_rev public.account_reconciliations;
  v_updated_orig public.account_reconciliations;
  v_now timestamptz := now();
  v_constraint text;
  v_prev_rev_guc text := COALESCE(current_setting('app.reconciliation_reverse_in_progress', true), '');
  v_prev_actor_guc text := COALESCE(current_setting('app.actor', true), '');
  v_prev_reason_guc text := COALESCE(current_setting('app.audit_reason', true), '');
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'RECONCILIATION_UNAUTHENTICATED: Authentication required';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'RECONCILIATION_REASON_REQUIRED: Reversal reason is required';
  END IF;

  -- Non-locking owner-scoped lookup to discover account_id for global lock ordering
  SELECT r.account_id INTO v_account_id
  FROM public.account_reconciliations r
  WHERE r.id = p_reconciliation_id AND r.owner_id = v_caller;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECONCILIATION_NOT_FOUND: Reconciliation not found';
  END IF;

  -- Lock 1: public.accounts
  SELECT * INTO v_acct
  FROM public.accounts
  WHERE id = v_account_id AND owner_id = v_caller
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECONCILIATION_ACCOUNT_NOT_FOUND: Account not found';
  END IF;

  -- Lock 2: public.account_reconciliations
  SELECT * INTO v_orig
  FROM public.account_reconciliations
  WHERE id = p_reconciliation_id AND owner_id = v_caller AND account_id = v_account_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RECONCILIATION_NOT_FOUND: Reconciliation not found';
  END IF;

  IF v_orig.reversal_of IS NOT NULL OR v_orig.reason_code = 'reversal' THEN
    RAISE EXCEPTION 'RECONCILIATION_CANNOT_REVERSE_REVERSAL: Reversal rows cannot be reversed';
  END IF;
  IF v_orig.status = 'reversed' OR v_orig.reversed_at IS NOT NULL OR v_orig.reversed_by_id IS NOT NULL THEN
    RAISE EXCEPTION 'RECONCILIATION_ALREADY_REVERSED: Reconciliation already reversed';
  END IF;
  IF v_orig.status <> 'posted' THEN
    RAISE EXCEPTION 'RECONCILIATION_NOT_POSTED: Only posted reconciliations can be reversed';
  END IF;

  BEGIN
    PERFORM set_config('app.reconciliation_reverse_in_progress', '1', true);
    PERFORM set_config('app.actor', v_caller::text, true);
    PERFORM set_config('app.audit_reason', v_reason, true);

    INSERT INTO public.account_reconciliations (
      owner_id,
      account_id,
      cutoff_at,
      business_timezone,
      ledger_balance_minor,
      real_balance_minor,
      difference_minor,
      ledger_transaction_count,
      ledger_fingerprint,
      status,
      reason_code,
      note,
      version,
      posted_at,
      reversal_of,
      created_by,
      posted_by
    ) VALUES (
      v_caller,
      v_orig.account_id,
      v_orig.cutoff_at,
      v_orig.business_timezone,
      v_orig.real_balance_minor,
      v_orig.ledger_balance_minor,
      -v_orig.difference_minor,
      v_orig.ledger_transaction_count,
      v_orig.ledger_fingerprint,
      'posted',
      'reversal',
      v_reason,
      1,
      v_now,
      v_orig.id,
      v_caller,
      v_caller
    )
    RETURNING * INTO v_rev;

    UPDATE public.account_reconciliations
    SET
      status = 'reversed',
      reversed_at = v_now,
      reversed_by_id = v_rev.id,
      reversed_by = v_caller,
      version = v_orig.version + 1,
      updated_at = v_now
    WHERE id = v_orig.id
    RETURNING * INTO v_updated_orig;

    PERFORM set_config('app.reconciliation_reverse_in_progress', v_prev_rev_guc, true);
    PERFORM set_config('app.actor', v_prev_actor_guc, true);
    PERFORM set_config('app.audit_reason', v_prev_reason_guc, true);

    RETURN jsonb_build_object(
      'original', to_jsonb(v_updated_orig),
      'reversal', to_jsonb(v_rev)
    );
  EXCEPTION
    WHEN unique_violation THEN
      PERFORM set_config('app.reconciliation_reverse_in_progress', v_prev_rev_guc, true);
      PERFORM set_config('app.actor', v_prev_actor_guc, true);
      PERFORM set_config('app.audit_reason', v_prev_reason_guc, true);
      GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
      IF v_constraint IN ('uq_account_reconciliations_reversal_of', 'uq_account_reconciliations_reversed_by') THEN
        RAISE EXCEPTION 'RECONCILIATION_ALREADY_REVERSED: Reconciliation already reversed';
      END IF;
      RAISE;
    WHEN OTHERS THEN
      PERFORM set_config('app.reconciliation_reverse_in_progress', v_prev_rev_guc, true);
      PERFORM set_config('app.actor', v_prev_actor_guc, true);
      PERFORM set_config('app.audit_reason', v_prev_reason_guc, true);
      RAISE;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.reverse_reconciliation_atomic(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.reverse_reconciliation_atomic(uuid, text) TO authenticated;
