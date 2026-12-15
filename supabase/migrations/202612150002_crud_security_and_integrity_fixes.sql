-- Migration 202612150002: Security, Authorization, Trigger, Receipt & Goal Lifecycle Hardening
-- Strictly additive/hardening & backward-compatible. Never alters migrations 202612140001..202612150001.

-- 1. Tighten chk_void_consistency so voided_at cannot be set without reversal_transaction_id and void_reason
ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS chk_void_consistency;
ALTER TABLE public.transactions
  ADD CONSTRAINT chk_void_consistency
  CHECK (
    (voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL AND reversal_transaction_id IS NULL)
    OR (
      voided_at IS NOT NULL
      AND reversal_transaction_id IS NOT NULL
      AND length(trim(COALESCE(void_reason, ''))) > 0
    )
  );

-- 2. Harden guard_posted_transaction_mutation() across BEFORE INSERT OR UPDATE OR DELETE
CREATE OR REPLACE FUNCTION public.guard_posted_transaction_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_in_void boolean := (current_setting('app.void_in_progress', true) = '1');
BEGIN
  -- Allow teardown only when the owning Auth user has been deleted
  IF TG_OP IN ('UPDATE', 'DELETE') AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.owner_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.voided_at IS NOT NULL
      OR NEW.voided_by IS NOT NULL
      OR NEW.void_reason IS NOT NULL
      OR NEW.reversal_transaction_id IS NOT NULL THEN
      RAISE EXCEPTION 'VOID_DIRECT_MUTATION_FORBIDDEN: Void metadata cannot be inserted directly';
    END IF;

    IF NEW.reverses_transaction_id IS NOT NULL THEN
      IF NOT v_in_void THEN
        RAISE EXCEPTION 'VOID_DIRECT_MUTATION_FORBIDDEN: Reversal rows must be created via void_transaction_atomic';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.transactions o
        WHERE o.id = NEW.reverses_transaction_id AND o.owner_id = NEW.owner_id
      ) THEN
        RAISE EXCEPTION 'TX_NOT_FOUND: Original transaction for reversal not owned by caller';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.reverses_transaction_id IS NOT NULL THEN
      RAISE EXCEPTION 'REVERSAL_IMMUTABLE: Reversal transactions cannot be deleted';
    END IF;
    IF OLD.status = 'posted' THEN
      RAISE EXCEPTION 'POSTED_DELETE_FORBIDDEN: Posted transactions cannot be deleted; use void instead';
    END IF;
    RETURN OLD;
  END IF;

  -- TG_OP = 'UPDATE'
  IF OLD.reverses_transaction_id IS NOT NULL THEN
    RAISE EXCEPTION 'REVERSAL_IMMUTABLE: Reversal transactions are strictly immutable';
  END IF;

  IF OLD.status = 'draft' THEN
    IF NEW.voided_at IS NOT NULL
      OR NEW.voided_by IS NOT NULL
      OR NEW.void_reason IS NOT NULL
      OR NEW.reversal_transaction_id IS NOT NULL
      OR NEW.reverses_transaction_id IS NOT NULL THEN
      RAISE EXCEPTION 'VOID_DIRECT_MUTATION_FORBIDDEN: Draft rows cannot carry void or reversal metadata';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'posted' THEN
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'POSTED_DELETE_FORBIDDEN: Posted transactions cannot be soft-deleted; use void instead';
    END IF;

    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id
      OR NEW.occurred_at IS DISTINCT FROM OLD.occurred_at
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
      OR NEW.category_name_snapshot IS DISTINCT FROM OLD.category_name_snapshot
      OR NEW.merchant IS DISTINCT FROM OLD.merchant
      OR NEW.description IS DISTINCT FROM OLD.description
      OR NEW.notes IS DISTINCT FROM OLD.notes
      OR NEW.input_source IS DISTINCT FROM OLD.input_source
      OR NEW.ai_confidence IS DISTINCT FROM OLD.ai_confidence
      OR NEW.ai_field_confidence IS DISTINCT FROM OLD.ai_field_confidence
      OR NEW.receipt_id IS DISTINCT FROM OLD.receipt_id
      OR NEW.external_id IS DISTINCT FROM OLD.external_id
      OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
      OR NEW.reverses_transaction_id IS DISTINCT FROM OLD.reverses_transaction_id
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'POSTED_IMMUTABLE: Posted transactions are strictly immutable';
    END IF;

    IF NEW.voided_at IS DISTINCT FROM OLD.voided_at
      OR NEW.voided_by IS DISTINCT FROM OLD.voided_by
      OR NEW.void_reason IS DISTINCT FROM OLD.void_reason
      OR NEW.reversal_transaction_id IS DISTINCT FROM OLD.reversal_transaction_id THEN
      IF OLD.voided_at IS NOT NULL THEN
        RAISE EXCEPTION 'VOID_IMMUTABLE: Void metadata cannot be altered once set';
      END IF;
      IF NOT v_in_void THEN
        RAISE EXCEPTION 'VOID_DIRECT_MUTATION_FORBIDDEN: Posted transactions must be voided through void_transaction_atomic';
      END IF;
      IF NEW.voided_at IS NULL
        OR NEW.reversal_transaction_id IS NULL
        OR length(trim(COALESCE(NEW.void_reason, ''))) = 0
        OR NEW.voided_by IS DISTINCT FROM auth.uid()
        OR NOT EXISTS (
          SELECT 1 FROM public.transactions r
          WHERE r.id = NEW.reversal_transaction_id
            AND r.owner_id = OLD.owner_id
            AND r.reverses_transaction_id = OLD.id
        ) THEN
        RAISE EXCEPTION 'VOID_INVARIANT_VIOLATION: Invalid void link or metadata';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_posted_immutable ON public.transactions;
CREATE TRIGGER trg_transactions_posted_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_posted_transaction_mutation();

-- 3. Strengthen RLS on transactions for reverses_transaction_id / reversal_transaction_id
DROP POLICY IF EXISTS "transactions_insert_own" ON public.transactions;
CREATE POLICY "transactions_insert_own" ON public.transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = account_id AND a.owner_id = (SELECT auth.uid()))
    AND (
      destination_account_id IS NULL
      OR EXISTS (SELECT 1 FROM public.accounts d WHERE d.id = destination_account_id AND d.owner_id = (SELECT auth.uid()))
    )
    AND (
      category_id IS NULL
      OR EXISTS (SELECT 1 FROM public.categories c WHERE c.id = category_id AND c.owner_id = (SELECT auth.uid()))
    )
    AND (
      receipt_id IS NULL
      OR EXISTS (SELECT 1 FROM public.receipt_uploads r WHERE r.id = receipt_id AND r.owner_id = (SELECT auth.uid()))
    )
    AND (
      reverses_transaction_id IS NULL
      OR EXISTS (SELECT 1 FROM public.transactions o WHERE o.id = reverses_transaction_id AND o.owner_id = (SELECT auth.uid()))
    )
    AND (
      reversal_transaction_id IS NULL
      OR EXISTS (SELECT 1 FROM public.transactions rv WHERE rv.id = reversal_transaction_id AND rv.owner_id = (SELECT auth.uid()))
    )
  );

DROP POLICY IF EXISTS "transactions_update_own" ON public.transactions;
CREATE POLICY "transactions_update_own" ON public.transactions
  FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()) AND deleted_at IS NULL)
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = account_id AND a.owner_id = (SELECT auth.uid()))
    AND (
      destination_account_id IS NULL
      OR EXISTS (SELECT 1 FROM public.accounts d WHERE d.id = destination_account_id AND d.owner_id = (SELECT auth.uid()))
    )
    AND (
      category_id IS NULL
      OR EXISTS (SELECT 1 FROM public.categories c WHERE c.id = category_id AND c.owner_id = (SELECT auth.uid()))
    )
    AND (
      receipt_id IS NULL
      OR EXISTS (SELECT 1 FROM public.receipt_uploads r WHERE r.id = receipt_id AND r.owner_id = (SELECT auth.uid()))
    )
    AND (
      reverses_transaction_id IS NULL
      OR EXISTS (SELECT 1 FROM public.transactions o WHERE o.id = reverses_transaction_id AND o.owner_id = (SELECT auth.uid()))
    )
    AND (
      reversal_transaction_id IS NULL
      OR EXISTS (SELECT 1 FROM public.transactions rv WHERE rv.id = reversal_transaction_id AND rv.owner_id = (SELECT auth.uid()))
    )
  );

-- 4. Protect transaction_splits on posted transactions from direct PostgREST mutation
CREATE OR REPLACE FUNCTION public.guard_posted_split_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_owner_id uuid := COALESCE(NEW.owner_id, OLD.owner_id);
  v_tx_id uuid := COALESCE(NEW.transaction_id, OLD.transaction_id);
  v_tx_status text;
  v_in_void boolean := (current_setting('app.void_in_progress', true) = '1');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_owner_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'INSERT' AND v_in_void THEN
    RETURN NEW;
  END IF;

  SELECT status INTO v_tx_status FROM public.transactions WHERE id = v_tx_id;
  IF v_tx_status = 'posted' THEN
    RAISE EXCEPTION 'POSTED_IMMUTABLE: Splits on posted transactions cannot be modified';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_splits_posted_immutable ON public.transaction_splits;
CREATE TRIGGER trg_splits_posted_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.transaction_splits
  FOR EACH ROW EXECUTE FUNCTION public.guard_posted_split_mutation();

-- 5. Enforce categories.parent_id ownership via RLS
DROP POLICY IF EXISTS "categories_all_own" ON public.categories;
CREATE POLICY "categories_all_own" ON public.categories
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND (
      parent_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.categories p
        WHERE p.id = parent_id AND p.owner_id = (SELECT auth.uid())
      )
    )
  );

-- 6. Guard accounts.opening_balance_minor against direct un-audited UPDATE bypassing RPC
CREATE OR REPLACE FUNCTION public.guard_account_opening_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.owner_id) THEN
    RETURN NEW;
  END IF;

  IF NEW.opening_balance_minor IS DISTINCT FROM OLD.opening_balance_minor
    AND current_setting('app.opening_balance_adjustment_in_progress', true) <> '1' THEN
    RAISE EXCEPTION 'OPENING_BALANCE_REASON_REQUIRED: Opening balance must be updated via adjust_account_opening_balance';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_accounts_opening_balance_guard ON public.accounts;
CREATE TRIGGER trg_accounts_opening_balance_guard
  BEFORE UPDATE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION public.guard_account_opening_balance();

-- 7. Protect receipt_uploads referenced by posted transactions from direct DELETE
CREATE OR REPLACE FUNCTION public.guard_receipt_delete_if_posted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.owner_id) THEN
    RETURN OLD;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.receipt_id = OLD.id
      AND t.owner_id = OLD.owner_id
      AND t.deleted_at IS NULL
      AND t.status = 'posted'
  ) THEN
    RAISE EXCEPTION 'RECEIPT_LINKED_TO_POSTED: Struk terhubung ke transaksi posted dan tidak dapat dihapus';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_receipt_uploads_protect_posted ON public.receipt_uploads;
CREATE TRIGGER trg_receipt_uploads_protect_posted
  BEFORE DELETE ON public.receipt_uploads
  FOR EACH ROW EXECUTE FUNCTION public.guard_receipt_delete_if_posted();

-- 8. Tighten void_transaction_atomic (auth check, GUC guard, copy tags) & adjust_account_opening_balance
CREATE OR REPLACE FUNCTION public.void_transaction_atomic(p_tx_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reason text := trim(COALESCE(p_reason, ''));
  v_orig public.transactions;
  v_rev_id uuid;
  v_now timestamptz := now();
  v_rev_acc uuid;
  v_rev_dest uuid;
  v_desc text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required';
  END IF;

  IF v_reason = '' THEN
    RAISE EXCEPTION 'VOID_REASON_REQUIRED: Alasan pembatalan wajib diisi';
  END IF;

  SELECT * INTO v_orig
  FROM public.transactions
  WHERE id = p_tx_id
    AND owner_id = v_uid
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

  PERFORM set_config('app.void_in_progress', '1', true);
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

  INSERT INTO public.transaction_tags (owner_id, transaction_id, tag_id)
  SELECT owner_id, v_rev_id, tag_id
  FROM public.transaction_tags
  WHERE transaction_id = v_orig.id AND owner_id = v_orig.owner_id
  ON CONFLICT DO NOTHING;

  UPDATE public.transactions
  SET
    voided_at = v_now,
    voided_by = v_uid,
    void_reason = v_reason,
    reversal_transaction_id = v_rev_id
  WHERE id = v_orig.id AND owner_id = v_orig.owner_id;

  PERFORM set_config('app.void_in_progress', '0', true);

  RETURN jsonb_build_object(
    'original_id', v_orig.id,
    'reversal_id', v_rev_id,
    'already_voided', false
  );
END;
$$;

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
  v_uid uuid := auth.uid();
  v_reason text := trim(COALESCE(p_reason, ''));
  v_acc public.accounts;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required';
  END IF;

  IF v_reason = '' THEN
    RAISE EXCEPTION 'OPENING_BALANCE_REASON_REQUIRED: Alasan koreksi saldo awal wajib diisi';
  END IF;

  PERFORM set_config('app.opening_balance_adjustment_in_progress', '1', true);
  PERFORM set_config('app.audit_reason', v_reason, true);

  UPDATE public.accounts
  SET opening_balance_minor = p_new_opening_balance_minor
  WHERE id = p_account_id AND owner_id = v_uid
  RETURNING * INTO v_acc;

  PERFORM set_config('app.opening_balance_adjustment_in_progress', '0', true);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: Akun tidak ditemukan';
  END IF;

  RETURN v_acc;
END;
$$;

REVOKE ALL ON FUNCTION public.void_transaction_atomic(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.void_transaction_atomic(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.adjust_account_opening_balance(uuid, bigint, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.adjust_account_opening_balance(uuid, bigint, text) TO authenticated;

-- 9. Add audit triggers on budgets and savings_goals
DROP TRIGGER IF EXISTS trg_audit_budgets ON public.budgets;
CREATE TRIGGER trg_audit_budgets
  AFTER INSERT OR UPDATE OR DELETE ON public.budgets
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

DROP TRIGGER IF EXISTS trg_audit_savings_goals ON public.savings_goals;
CREATE TRIGGER trg_audit_savings_goals
  AFTER INSERT OR UPDATE OR DELETE ON public.savings_goals
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

-- 10. Savings goals lifecycle consistency constraint and transition/delete guard trigger
UPDATE public.savings_goals
SET status = 'archived'
WHERE is_archived = true AND status = 'active';

ALTER TABLE public.savings_goals DROP CONSTRAINT IF EXISTS chk_savings_goal_lifecycle_consistency;
ALTER TABLE public.savings_goals
  ADD CONSTRAINT chk_savings_goal_lifecycle_consistency
  CHECK (
    (status = 'archived' AND is_archived = true)
    OR (status <> 'archived' AND is_archived = false)
  );

CREATE OR REPLACE FUNCTION public.guard_savings_goal_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.owner_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.current_saved_minor > 0
      OR OLD.linked_account_id IS NOT NULL
      OR OLD.status IN ('completed', 'cancelled')
      OR OLD.completed_at IS NOT NULL
      OR OLD.cancelled_at IS NOT NULL THEN
      RAISE EXCEPTION 'GOAL_DELETE_FORBIDDEN: Target tabungan dengan progres, akun tertaut, atau riwayat selesai/batal tidak dapat dihapus permanen';
    END IF;
    RETURN OLD;
  END IF;

  -- TG_OP = 'UPDATE'
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('completed', 'cancelled') AND NEW.status <> 'archived' THEN
      RAISE EXCEPTION 'INVALID_GOAL_TRANSITION: Target selesai/batal hanya dapat diarsipkan';
    END IF;
    IF OLD.status = 'archived' THEN
      IF OLD.completed_at IS NOT NULL OR OLD.cancelled_at IS NOT NULL THEN
        RAISE EXCEPTION 'INVALID_GOAL_TRANSITION: Target selesai/batal tidak dapat dibuka kembali dari arsip';
      END IF;
      IF NEW.status <> 'active' THEN
        RAISE EXCEPTION 'INVALID_GOAL_TRANSITION: Target arsip hanya dapat diaktifkan kembali ke status active';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_savings_goals_lifecycle_guard ON public.savings_goals;
CREATE TRIGGER trg_savings_goals_lifecycle_guard
  BEFORE UPDATE OR DELETE ON public.savings_goals
  FOR EACH ROW EXECUTE FUNCTION public.guard_savings_goal_lifecycle();
