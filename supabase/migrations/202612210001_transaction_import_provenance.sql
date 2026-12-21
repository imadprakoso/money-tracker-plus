-- Migration 202612210001: Additive transaction import provenance and idempotency guard
-- Preserves all existing transactions, RLS policies, void/reversal invariants, and audit logs.
-- Enables owner-scoped deduplication by (owner_id, source_system, source_external_id) with
-- SHA-256 source_checksum drift detection and posted immutability protection.

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS source_system text,
  ADD COLUMN IF NOT EXISTS source_external_id text,
  ADD COLUMN IF NOT EXISTS migration_batch_id text,
  ADD COLUMN IF NOT EXISTS source_checksum text;

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS chk_transactions_provenance_pair,
  ADD CONSTRAINT chk_transactions_provenance_pair
    CHECK ((source_system IS NULL) = (source_external_id IS NULL));

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS chk_transactions_source_system_format,
  ADD CONSTRAINT chk_transactions_source_system_format
    CHECK (
      source_system IS NULL
      OR (length(trim(source_system)) BETWEEN 1 AND 64 AND source_system = trim(source_system))
    );

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS chk_transactions_source_external_id_format,
  ADD CONSTRAINT chk_transactions_source_external_id_format
    CHECK (
      source_external_id IS NULL
      OR (length(trim(source_external_id)) BETWEEN 1 AND 255 AND source_external_id = trim(source_external_id))
    );

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS chk_transactions_migration_batch_id_format,
  ADD CONSTRAINT chk_transactions_migration_batch_id_format
    CHECK (
      migration_batch_id IS NULL
      OR (length(trim(migration_batch_id)) BETWEEN 1 AND 128 AND migration_batch_id = trim(migration_batch_id))
    );

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS chk_transactions_source_checksum_format,
  ADD CONSTRAINT chk_transactions_source_checksum_format
    CHECK (
      source_checksum IS NULL
      OR source_checksum ~ '^[0-9a-f]{64}$'
    );

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS chk_transactions_provenance_checksum_required,
  ADD CONSTRAINT chk_transactions_provenance_checksum_required
    CHECK (
      (source_system IS NULL AND source_external_id IS NULL AND source_checksum IS NULL)
      OR (source_system IS NOT NULL AND source_external_id IS NOT NULL AND source_checksum IS NOT NULL)
    );

ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS chk_transactions_provenance_metadata_requires_source,
  ADD CONSTRAINT chk_transactions_provenance_metadata_requires_source
    CHECK (
      migration_batch_id IS NULL
      OR (source_system IS NOT NULL AND source_external_id IS NOT NULL AND source_checksum IS NOT NULL)
    );

CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_owner_source_provenance
  ON public.transactions (owner_id, source_system, source_external_id)
  WHERE source_system IS NOT NULL
    AND source_external_id IS NOT NULL
    AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_owner_migration_batch
  ON public.transactions (owner_id, migration_batch_id)
  WHERE migration_batch_id IS NOT NULL
    AND deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.guard_posted_transaction_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_in_void boolean := (COALESCE(current_setting('app.void_in_progress', true), '') = '1');
  v_jwt_role text := COALESCE(auth.jwt() ->> 'role', '');
  v_db_role text := COALESCE(current_setting('role', true), '');
  v_is_end_user_context boolean := (
    (auth.uid() IS NOT NULL AND v_jwt_role <> 'service_role')
    OR (v_jwt_role <> '' AND v_jwt_role <> 'service_role')
    OR v_db_role IN ('authenticated', 'anon')
  );
BEGIN
  -- Allow teardown only when the owning Auth user has been deleted
  IF TG_OP IN ('UPDATE', 'DELETE') AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.owner_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_is_end_user_context AND (
      NEW.source_system IS NOT NULL
      OR NEW.source_external_id IS NOT NULL
      OR NEW.migration_batch_id IS NOT NULL
      OR NEW.source_checksum IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'PROVENANCE_WRITE_FORBIDDEN: import provenance is restricted to trusted server workers';
    END IF;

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

  IF v_is_end_user_context AND (
    NEW.source_system IS DISTINCT FROM OLD.source_system
    OR NEW.source_external_id IS DISTINCT FROM OLD.source_external_id
    OR NEW.migration_batch_id IS DISTINCT FROM OLD.migration_batch_id
    OR NEW.source_checksum IS DISTINCT FROM OLD.source_checksum
  ) THEN
    RAISE EXCEPTION 'PROVENANCE_WRITE_FORBIDDEN: import provenance is restricted to trusted server workers';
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
      OR NEW.source_system IS DISTINCT FROM OLD.source_system
      OR NEW.source_external_id IS DISTINCT FROM OLD.source_external_id
      OR NEW.migration_batch_id IS DISTINCT FROM OLD.migration_batch_id
      OR NEW.source_checksum IS DISTINCT FROM OLD.source_checksum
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

CREATE OR REPLACE FUNCTION public.create_transaction_atomic(p_payload jsonb, p_splits jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, auth
AS $$
DECLARE
  v_owner_id uuid := COALESCE((p_payload ->> 'owner_id')::uuid, auth.uid());
  v_jwt_role text := COALESCE(auth.jwt() ->> 'role', '');
  v_db_role text := COALESCE(current_setting('role', true), '');
  v_is_end_user_context boolean := (
    (auth.uid() IS NOT NULL AND v_jwt_role <> 'service_role')
    OR (v_jwt_role <> '' AND v_jwt_role <> 'service_role')
    OR v_db_role IN ('authenticated', 'anon')
  );
  v_idem_key text := NULLIF(trim(COALESCE(p_payload ->> 'idempotency_key', '')), '');
  v_source_system text := NULLIF(trim(COALESCE(p_payload ->> 'source_system', '')), '');
  v_source_external_id text := NULLIF(trim(COALESCE(p_payload ->> 'source_external_id', '')), '');
  v_migration_batch_id text := NULLIF(trim(COALESCE(p_payload ->> 'migration_batch_id', '')), '');
  v_source_checksum text := NULLIF(lower(trim(COALESCE(p_payload ->> 'source_checksum', ''))), '');
  v_has_provenance boolean := (
    v_source_system IS NOT NULL
    OR v_source_external_id IS NOT NULL
    OR v_migration_batch_id IS NOT NULL
    OR v_source_checksum IS NOT NULL
  );
  v_type text := p_payload ->> 'type';
  v_amount bigint := (p_payload ->> 'amount_minor')::bigint;
  v_account_id uuid := (p_payload ->> 'account_id')::uuid;
  v_dest_id uuid := NULLIF(p_payload ->> 'destination_account_id', '')::uuid;
  v_transfer_group_id uuid := NULL;
  v_category_id uuid := NULLIF(p_payload ->> 'category_id', '')::uuid;
  v_cat_name text := NULL;
  v_tx_id uuid;
  v_existing_checksum text;
  v_split_sum bigint := 0;
  v_split jsonb;
BEGIN
  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized transaction owner';
  END IF;

  IF v_has_provenance AND v_is_end_user_context THEN
    RAISE EXCEPTION 'PROVENANCE_WRITE_FORBIDDEN: import provenance is restricted to trusted server workers';
  END IF;

  IF (v_source_system IS NULL) <> (v_source_external_id IS NULL) THEN
    RAISE EXCEPTION 'PROVENANCE_PAIR_REQUIRED: source_system and source_external_id must be provided together';
  END IF;

  IF (v_migration_batch_id IS NOT NULL OR v_source_checksum IS NOT NULL)
    AND (v_source_system IS NULL OR v_source_external_id IS NULL) THEN
    RAISE EXCEPTION 'PROVENANCE_REQUIRED: migration_batch_id and source_checksum require source_system and source_external_id';
  END IF;

  IF (v_source_system IS NOT NULL OR v_source_external_id IS NOT NULL)
    AND v_source_checksum IS NULL THEN
    RAISE EXCEPTION 'PROVENANCE_CHECKSUM_REQUIRED: source_checksum is required whenever source_system and source_external_id are provided';
  END IF;

  IF v_source_checksum IS NOT NULL AND v_source_checksum !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'PROVENANCE_CHECKSUM_INVALID: source_checksum must be a 64-character lowercase SHA-256 hex digest';
  END IF;

  IF v_type = 'transfer' THEN
    IF v_dest_id IS NULL OR v_dest_id = v_account_id THEN
      RAISE EXCEPTION 'Transfer requires a distinct destination_account_id';
    END IF;
    v_transfer_group_id := COALESCE(NULLIF(p_payload ->> 'transfer_group_id', '')::uuid, gen_random_uuid());
    v_category_id := NULL;
  END IF;

  IF v_category_id IS NOT NULL THEN
    SELECT name INTO v_cat_name
    FROM public.categories
    WHERE id = v_category_id AND owner_id = v_owner_id;
  END IF;

  IF jsonb_array_length(COALESCE(p_splits, '[]'::jsonb)) > 0 THEN
    SELECT COALESCE(SUM((elem ->> 'amount_minor')::bigint), 0)
    INTO v_split_sum
    FROM jsonb_array_elements(p_splits) AS elem;

    IF v_split_sum <> v_amount THEN
      RAISE EXCEPTION 'Split amounts (%) must equal transaction amount (%)', v_split_sum, v_amount;
    END IF;
  END IF;

  IF v_source_system IS NOT NULL AND v_source_external_id IS NOT NULL THEN
    SELECT id, source_checksum INTO v_tx_id, v_existing_checksum
    FROM public.transactions
    WHERE owner_id = v_owner_id
      AND source_system = v_source_system
      AND source_external_id = v_source_external_id
      AND deleted_at IS NULL
    LIMIT 1;

    IF v_tx_id IS NOT NULL THEN
      IF v_existing_checksum IS DISTINCT FROM v_source_checksum THEN
        RAISE EXCEPTION 'PROVENANCE_CHECKSUM_MISMATCH: Existing imported transaction has a different source_checksum';
      END IF;
      RETURN jsonb_build_object('transaction_id', v_tx_id, 'deduplicated', true);
    END IF;
  END IF;

  IF v_idem_key IS NOT NULL THEN
    SELECT id INTO v_tx_id
    FROM public.transactions
    WHERE owner_id = v_owner_id
      AND idempotency_key = v_idem_key
      AND deleted_at IS NULL
    LIMIT 1;

    IF v_tx_id IS NOT NULL THEN
      RETURN jsonb_build_object('transaction_id', v_tx_id, 'deduplicated', true);
    END IF;
  END IF;

  BEGIN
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
      ai_confidence,
      ai_field_confidence,
      receipt_id,
      external_id,
      idempotency_key,
      source_system,
      source_external_id,
      migration_batch_id,
      source_checksum
    ) VALUES (
      v_owner_id,
      COALESCE((p_payload ->> 'occurred_at')::timestamptz, now()),
      (p_payload ->> 'local_date')::date,
      v_type,
      COALESCE(p_payload ->> 'status', 'posted'),
      COALESCE((p_payload ->> 'is_expected')::boolean, false),
      COALESCE((p_payload ->> 'is_refund')::boolean, false),
      CASE WHEN v_type = 'adjustment' THEN COALESCE(p_payload ->> 'adjustment_direction', 'credit') ELSE NULL END,
      v_account_id,
      v_dest_id,
      v_transfer_group_id,
      v_amount,
      COALESCE(p_payload ->> 'currency', 'IDR'),
      v_category_id,
      v_cat_name,
      NULLIF(p_payload ->> 'merchant', ''),
      COALESCE(p_payload ->> 'description', ''),
      COALESCE(p_payload ->> 'notes', ''),
      COALESCE(p_payload ->> 'input_source', 'manual'),
      NULLIF(p_payload ->> 'ai_confidence', '')::numeric,
      p_payload -> 'ai_field_confidence',
      NULLIF(p_payload ->> 'receipt_id', '')::uuid,
      NULLIF(p_payload ->> 'external_id', ''),
      v_idem_key,
      v_source_system,
      v_source_external_id,
      v_migration_batch_id,
      v_source_checksum
    )
    RETURNING id INTO v_tx_id;
  EXCEPTION WHEN unique_violation THEN
    IF v_source_system IS NOT NULL AND v_source_external_id IS NOT NULL THEN
      SELECT id, source_checksum INTO v_tx_id, v_existing_checksum
      FROM public.transactions
      WHERE owner_id = v_owner_id
        AND source_system = v_source_system
        AND source_external_id = v_source_external_id
        AND deleted_at IS NULL
      LIMIT 1;
      IF v_tx_id IS NOT NULL THEN
        IF v_existing_checksum IS DISTINCT FROM v_source_checksum THEN
          RAISE EXCEPTION 'PROVENANCE_CHECKSUM_MISMATCH: Existing imported transaction has a different source_checksum';
        END IF;
        RETURN jsonb_build_object('transaction_id', v_tx_id, 'deduplicated', true);
      END IF;
    END IF;
    IF v_idem_key IS NOT NULL THEN
      SELECT id INTO v_tx_id
      FROM public.transactions
      WHERE owner_id = v_owner_id
        AND idempotency_key = v_idem_key
        AND deleted_at IS NULL
      LIMIT 1;
      IF v_tx_id IS NOT NULL THEN
        RETURN jsonb_build_object('transaction_id', v_tx_id, 'deduplicated', true);
      END IF;
    END IF;
    RAISE;
  END;

  PERFORM set_config('app.creating_tx_splits', '1', true);
  FOR v_split IN SELECT * FROM jsonb_array_elements(COALESCE(p_splits, '[]'::jsonb))
  LOOP
    INSERT INTO public.transaction_splits (owner_id, transaction_id, category_id, amount_minor, description)
    VALUES (
      v_owner_id,
      v_tx_id,
      NULLIF(v_split ->> 'category_id', '')::uuid,
      (v_split ->> 'amount_minor')::bigint,
      COALESCE(v_split ->> 'description', '')
    );
  END LOOP;
  PERFORM set_config('app.creating_tx_splits', '0', true);

  RETURN jsonb_build_object('transaction_id', v_tx_id, 'deduplicated', false);
END;
$$;

REVOKE ALL ON FUNCTION public.create_transaction_atomic(jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_transaction_atomic(jsonb, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_transaction_atomic(jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_transaction_atomic(jsonb, jsonb) TO service_role;
