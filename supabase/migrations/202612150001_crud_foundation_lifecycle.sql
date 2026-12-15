-- Migration 202612150001: Additive CRUD Foundation Lifecycle, Void/Reversal, Savings Goal Status & Immutability Guards
-- Strictly additive & backward-compatible for existing production UI. Does NOT alter 202612140001..202612140004.

-- 1. Additive void/reversal columns on public.transactions
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS void_reason text,
  ADD COLUMN IF NOT EXISTS reversal_transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS reverses_transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_reverses_tx
  ON public.transactions (reverses_transaction_id)
  WHERE reverses_transaction_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_reversal_tx
  ON public.transactions (reversal_transaction_id)
  WHERE reversal_transaction_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.transactions'::regclass AND conname = 'chk_no_self_reversal'
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT chk_no_self_reversal
      CHECK (reverses_transaction_id IS NULL OR reverses_transaction_id <> id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.transactions'::regclass AND conname = 'chk_void_consistency'
  ) THEN
    ALTER TABLE public.transactions
      ADD CONSTRAINT chk_void_consistency
      CHECK ((voided_at IS NULL AND reversal_transaction_id IS NULL) OR voided_at IS NOT NULL);
  END IF;
END
$$;

-- 2. Additive lifecycle columns on public.savings_goals (default 'active' preserves legacy rows)
ALTER TABLE public.savings_goals
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'completed', 'cancelled', 'archived')),
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;

-- 3. Additive reason & action values on public.audit_logs
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS reason text;

ALTER TABLE public.audit_logs DROP CONSTRAINT IF EXISTS audit_logs_action_check;
ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_action_check
  CHECK (action IN ('create', 'edit', 'post', 'void', 'archive', 'unarchive', 'delete', 'revoke', 'rotate', 'import'));

-- 4. Update audit_row_change() preserving table-agnostic jsonb accessors and auth.users cascade teardown
CREATE OR REPLACE FUNCTION public.audit_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_new jsonb := NULL;
  v_old jsonb := NULL;
  v_row jsonb;
  v_owner_id uuid;
  v_entity_id uuid;
  v_action text;
  v_actor text;
  v_reason text := NULL;
  v_meta jsonb;
  v_before jsonb := NULL;
  v_after jsonb := NULL;
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new := to_jsonb(NEW);
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old := to_jsonb(OLD);
  END IF;
  v_row := COALESCE(v_new, v_old);
  v_actor := COALESCE(auth.uid()::text, current_setting('app.actor', true), 'system');

  IF TG_TABLE_NAME = 'profiles' THEN
    v_owner_id := (v_row ->> 'id')::uuid;
  ELSE
    v_owner_id := (v_row ->> 'owner_id')::uuid;
  END IF;

  v_entity_id := (v_row ->> 'id')::uuid;

  -- Allow cascade deletion when owning auth.users record no longer exists
  IF TG_OP IN ('UPDATE', 'DELETE') AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_owner_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_reason := NULLIF(trim(COALESCE(current_setting('app.audit_reason', true), '')), '');
  v_meta := jsonb_build_object('op', TG_OP, 'table', TG_TABLE_NAME);

  IF TG_OP = 'INSERT' THEN
    v_after := public.sanitize_audit_payload(v_new);
    IF TG_TABLE_NAME = 'transactions' AND (v_new ->> 'status') = 'posted' THEN
      v_action := 'post';
      IF (v_new ->> 'reverses_transaction_id') IS NOT NULL THEN
        v_meta := v_meta || jsonb_build_object('reverses_transaction_id', v_new ->> 'reverses_transaction_id');
      END IF;
    ELSIF TG_TABLE_NAME = 'import_jobs' THEN
      v_action := 'import';
    ELSE
      v_action := 'create';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    v_before := public.sanitize_audit_payload(v_old);
    v_after := public.sanitize_audit_payload(v_new);
    IF TG_TABLE_NAME = 'transactions' AND (v_old ->> 'voided_at') IS NULL AND (v_new ->> 'voided_at') IS NOT NULL THEN
      v_action := 'void';
      v_reason := COALESCE(NULLIF(trim(COALESCE(v_new ->> 'void_reason', '')), ''), v_reason);
      v_meta := v_meta || jsonb_build_object(
        'original_transaction_id', v_entity_id,
        'reversal_transaction_id', v_new ->> 'reversal_transaction_id',
        'void_reason', v_reason
      );
    ELSIF TG_TABLE_NAME = 'transactions' AND (v_old ->> 'deleted_at') IS NULL AND (v_new ->> 'deleted_at') IS NOT NULL THEN
      v_action := 'delete';
    ELSIF TG_TABLE_NAME = 'transactions' AND (v_old ->> 'status') = 'draft' AND (v_new ->> 'status') = 'posted' THEN
      v_action := 'post';
    ELSIF TG_TABLE_NAME IN ('accounts', 'categories', 'savings_goals')
      AND COALESCE((v_old ->> 'is_archived')::boolean, false) = false
      AND COALESCE((v_new ->> 'is_archived')::boolean, false) = true THEN
      v_action := 'archive';
    ELSIF TG_TABLE_NAME IN ('accounts', 'categories', 'savings_goals')
      AND COALESCE((v_old ->> 'is_archived')::boolean, false) = true
      AND COALESCE((v_new ->> 'is_archived')::boolean, false) = false THEN
      v_action := 'unarchive';
    ELSIF TG_TABLE_NAME = 'personal_api_tokens' AND (v_old ->> 'revoked_at') IS NULL AND (v_new ->> 'revoked_at') IS NOT NULL THEN
      v_action := 'revoke';
    ELSE
      v_action := 'edit';
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    v_before := public.sanitize_audit_payload(v_old);
    v_action := 'delete';
  END IF;

  INSERT INTO public.audit_logs (owner_id, entity_type, entity_id, action, actor, reason, before_state, after_state, metadata)
  VALUES (
    v_owner_id,
    TG_TABLE_NAME,
    v_entity_id,
    v_action,
    v_actor,
    v_reason,
    v_before,
    v_after,
    v_meta
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

-- 5. Posted transactions immutability guard trigger
CREATE OR REPLACE FUNCTION public.guard_posted_transaction_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  -- Allow teardown only when the owning Auth user has been deleted
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.owner_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'posted' THEN
      RAISE EXCEPTION 'POSTED_DELETE_FORBIDDEN: Posted transactions cannot be deleted; use void instead';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'posted' THEN
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'POSTED_DELETE_FORBIDDEN: Posted transactions cannot be soft-deleted; use void instead';
    END IF;

    IF NEW.occurred_at IS DISTINCT FROM OLD.occurred_at
      OR NEW.local_date IS DISTINCT FROM OLD.local_date
      OR NEW.type IS DISTINCT FROM OLD.type
      OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.is_expected IS DISTINCT FROM OLD.is_expected
      OR NEW.is_refund IS DISTINCT FROM OLD.is_refund
      OR NEW.adjustment_direction IS DISTINCT FROM OLD.adjustment_direction
      OR NEW.account_id IS DISTINCT FROM OLD.account_id
      OR NEW.destination_account_id IS DISTINCT FROM OLD.destination_account_id
      OR NEW.transfer_group_id IS DISTINCT FROM OLD.transfer_group_id
      OR NEW.amount_minor IS DISTINCT FROM OLD.amount_minor
      OR NEW.currency IS DISTINCT FROM OLD.currency
      OR NEW.category_id IS DISTINCT FROM OLD.category_id
      OR NEW.reverses_transaction_id IS DISTINCT FROM OLD.reverses_transaction_id
    THEN
      RAISE EXCEPTION 'POSTED_IMMUTABLE: Posted transactions are financially immutable';
    END IF;

    IF OLD.voided_at IS NOT NULL AND (
      NEW.voided_at IS DISTINCT FROM OLD.voided_at
      OR NEW.void_reason IS DISTINCT FROM OLD.void_reason
      OR NEW.reversal_transaction_id IS DISTINCT FROM OLD.reversal_transaction_id
    ) THEN
      RAISE EXCEPTION 'VOID_IMMUTABLE: Void metadata cannot be altered once set';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_posted_immutable ON public.transactions;
CREATE TRIGGER trg_transactions_posted_immutable
  BEFORE UPDATE OR DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_posted_transaction_mutation();

-- 6. Atomic Void & Reversal RPC
CREATE OR REPLACE FUNCTION public.void_transaction_atomic(p_tx_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, auth
AS $$
DECLARE
  v_reason text := trim(COALESCE(p_reason, ''));
  v_orig public.transactions;
  v_rev_id uuid;
  v_now timestamptz := now();
  v_rev_acc uuid;
  v_rev_dest uuid;
  v_desc text;
BEGIN
  IF v_reason = '' THEN
    RAISE EXCEPTION 'VOID_REASON_REQUIRED: Alasan pembatalan wajib diisi';
  END IF;

  SELECT * INTO v_orig
  FROM public.transactions
  WHERE id = p_tx_id
    AND owner_id = auth.uid()
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'TX_NOT_FOUND: Transaksi tidak ditemukan';
  END IF;

  IF v_orig.reverses_transaction_id IS NOT NULL THEN
    RAISE EXCEPTION 'CANNOT_VOID_REVERSAL: Transaksi reversal tidak dapat di-void ulang';
  END IF;

  IF v_orig.voided_at IS NOT NULL OR v_orig.reversal_transaction_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'original_id', v_orig.id,
      'reversal_id', v_orig.reversal_transaction_id,
      'already_voided', true
    );
  END IF;

  IF v_orig.status <> 'posted' THEN
    RAISE EXCEPTION 'TX_NOT_POSTED: Hanya transaksi berstatus posted yang dapat di-void';
  END IF;

  PERFORM set_config('app.audit_reason', v_reason, true);

  IF v_orig.type = 'transfer' THEN
    v_rev_acc := v_orig.destination_account_id;
    v_rev_dest := v_orig.account_id;
  ELSE
    v_rev_acc := v_orig.account_id;
    v_rev_dest := NULL;
  END IF;

  v_desc := left('Reversal: ' || COALESCE(NULLIF(v_orig.description, ''), NULLIF(v_orig.merchant, ''), v_orig.type), 240);

  INSERT INTO public.transactions (
    owner_id,
    occurred_at,
    local_date,
    type,
    status,
    is_expected,
    is_refund,
    adjustment_direction,
    account_id,
    destination_account_id,
    transfer_group_id,
    amount_minor,
    currency,
    category_id,
    category_name_snapshot,
    merchant,
    description,
    notes,
    input_source,
    receipt_id,
    reverses_transaction_id
  ) VALUES (
    v_orig.owner_id,
    v_now,
    v_orig.local_date,
    v_orig.type,
    'posted',
    v_orig.is_expected,
    v_orig.is_refund,
    v_orig.adjustment_direction,
    v_rev_acc,
    v_rev_dest,
    v_orig.transfer_group_id,
    v_orig.amount_minor,
    v_orig.currency,
    CASE WHEN v_orig.type = 'transfer' THEN NULL ELSE v_orig.category_id END,
    CASE WHEN v_orig.type = 'transfer' THEN NULL ELSE v_orig.category_name_snapshot END,
    v_orig.merchant,
    v_desc,
    left('Void reason: ' || v_reason, 1000),
    'system',
    NULL,
    v_orig.id
  )
  RETURNING id INTO v_rev_id;

  INSERT INTO public.transaction_splits (owner_id, transaction_id, category_id, amount_minor, description)
  SELECT owner_id, v_rev_id, category_id, amount_minor, description
  FROM public.transaction_splits
  WHERE transaction_id = v_orig.id AND owner_id = v_orig.owner_id;

  UPDATE public.transactions
  SET
    voided_at = v_now,
    voided_by = auth.uid(),
    void_reason = v_reason,
    reversal_transaction_id = v_rev_id
  WHERE id = v_orig.id AND owner_id = v_orig.owner_id;

  RETURN jsonb_build_object(
    'original_id', v_orig.id,
    'reversal_id', v_rev_id,
    'already_voided', false
  );
END;
$$;

-- 7. Explicit audited Opening Balance Adjustment RPC
CREATE OR REPLACE FUNCTION public.adjust_account_opening_balance(
  p_account_id uuid,
  p_new_opening_balance_minor bigint,
  p_reason text
)
RETURNS public.accounts
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, auth
AS $$
DECLARE
  v_reason text := trim(COALESCE(p_reason, ''));
  v_acc public.accounts;
BEGIN
  IF v_reason = '' THEN
    RAISE EXCEPTION 'OPENING_BALANCE_REASON_REQUIRED: Alasan koreksi saldo awal wajib diisi';
  END IF;

  PERFORM set_config('app.audit_reason', v_reason, true);

  UPDATE public.accounts
  SET opening_balance_minor = p_new_opening_balance_minor
  WHERE id = p_account_id AND owner_id = auth.uid()
  RETURNING * INTO v_acc;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: Akun tidak ditemukan';
  END IF;

  RETURN v_acc;
END;
$$;

REVOKE ALL ON FUNCTION public.void_transaction_atomic(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.void_transaction_atomic(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.adjust_account_opening_balance(uuid, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.adjust_account_opening_balance(uuid, bigint, text) TO authenticated;
