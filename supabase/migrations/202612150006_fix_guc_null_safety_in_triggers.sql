-- Migration 202612150006: Fix GUC NULL-safety in trigger guards
-- In PL/pgSQL, current_setting('app.*', true) returns NULL when unset.
-- (NULL = '1') and (NULL <> '1') both evaluate to NULL, bypassing NOT boolean and <> checks.
-- Wrapping with COALESCE(..., '') ensures strict boolean FALSE/TRUE when GUC is unset.

CREATE OR REPLACE FUNCTION public.guard_posted_transaction_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_in_void boolean := (COALESCE(current_setting('app.void_in_progress', true), '') = '1');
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
  v_in_void boolean := (COALESCE(current_setting('app.void_in_progress', true), '') = '1');
  v_in_create boolean := (COALESCE(current_setting('app.creating_tx_splits', true), '') = '1');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_owner_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'INSERT' AND (v_in_void OR v_in_create) THEN
    RETURN NEW;
  END IF;

  SELECT status INTO v_tx_status FROM public.transactions WHERE id = v_tx_id;
  IF v_tx_status = 'posted' THEN
    RAISE EXCEPTION 'POSTED_IMMUTABLE: Splits on posted transactions cannot be modified';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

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
    AND COALESCE(current_setting('app.opening_balance_adjustment_in_progress', true), '') <> '1' THEN
    RAISE EXCEPTION 'OPENING_BALANCE_REASON_REQUIRED: Opening balance must be updated via adjust_account_opening_balance';
  END IF;

  RETURN NEW;
END;
$$;
