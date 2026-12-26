-- Additive migration: Transaction Correction Engine (audited in-place editing of posted transactions)
-- Safe, backward-compatible, non-destructive. Zero existing transaction rows are mutated.

-- 1. Add edit audit columns to public.transactions
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS edited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS edit_count integer NOT NULL DEFAULT 0 CHECK (edit_count >= 0),
  ADD COLUMN IF NOT EXISTS last_correction_key text;

-- 2. Lookup index for per-transaction audit / correction history
CREATE INDEX IF NOT EXISTS idx_audit_logs_owner_entity_created
  ON public.audit_logs (owner_id, entity_id, created_at DESC);

-- 3. Update audit_row_change() to preserve all existing behavior and merge optional correction metadata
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
  v_correction_meta_raw text;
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
      IF TG_TABLE_NAME = 'transactions' THEN
        v_correction_meta_raw := NULLIF(trim(COALESCE(current_setting('app.correction_meta', true), '')), '');
        IF v_correction_meta_raw IS NOT NULL THEN
          v_meta := v_meta || v_correction_meta_raw::jsonb;
        END IF;
      END IF;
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

-- 4. Update guard_posted_transaction_mutation() to allow ONLY controlled edits via correct_transaction_atomic
CREATE OR REPLACE FUNCTION public.guard_posted_transaction_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_in_void boolean := (COALESCE(current_setting('app.void_in_progress', true), '') = '1');
  v_in_correction boolean := (COALESCE(current_setting('app.correction_in_progress', true), '') = '1');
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

    IF NEW.edited_at IS NOT NULL
      OR NEW.edited_by IS NOT NULL
      OR COALESCE(NEW.edit_count, 0) <> 0
      OR NEW.last_correction_key IS NOT NULL THEN
      RAISE EXCEPTION 'CORRECTION_DIRECT_MUTATION_FORBIDDEN: Correction metadata cannot be inserted directly';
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
    IF NEW.edited_at IS NOT NULL
      OR NEW.edited_by IS NOT NULL
      OR COALESCE(NEW.edit_count, 0) <> 0
      OR NEW.last_correction_key IS NOT NULL THEN
      RAISE EXCEPTION 'CORRECTION_DIRECT_MUTATION_FORBIDDEN: Draft rows cannot carry correction metadata';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'posted' THEN
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'POSTED_DELETE_FORBIDDEN: Posted transactions cannot be soft-deleted; use void instead';
    END IF;

    IF v_in_correction THEN
      IF OLD.voided_at IS NOT NULL OR OLD.reversal_transaction_id IS NOT NULL THEN
        RAISE EXCEPTION 'CANNOT_EDIT_VOIDED: Voided transactions cannot be corrected';
      END IF;
      IF OLD.type NOT IN ('income', 'expense', 'transfer') THEN
        RAISE EXCEPTION 'CANNOT_EDIT_ADJUSTMENT: Adjustment transactions cannot be corrected in place';
      END IF;

      -- Immutable columns strictly forbidden even inside correct_transaction_atomic
      IF NEW.owner_id IS DISTINCT FROM OLD.owner_id
        OR NEW.type IS DISTINCT FROM OLD.type
        OR NEW.status IS DISTINCT FROM OLD.status
        OR NEW.is_expected IS DISTINCT FROM OLD.is_expected
        OR NEW.is_refund IS DISTINCT FROM OLD.is_refund
        OR NEW.adjustment_direction IS DISTINCT FROM OLD.adjustment_direction
        OR NEW.transfer_group_id IS DISTINCT FROM OLD.transfer_group_id
        OR NEW.currency IS DISTINCT FROM OLD.currency
        OR NEW.merchant IS DISTINCT FROM OLD.merchant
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
        OR NEW.voided_at IS DISTINCT FROM OLD.voided_at
        OR NEW.voided_by IS DISTINCT FROM OLD.voided_by
        OR NEW.void_reason IS DISTINCT FROM OLD.void_reason
        OR NEW.reversal_transaction_id IS DISTINCT FROM OLD.reversal_transaction_id
        OR NEW.created_at IS DISTINCT FROM OLD.created_at
        OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
      THEN
        RAISE EXCEPTION 'IMMUTABLE_FIELD_FORBIDDEN: Immutable transaction fields cannot be changed during correction';
      END IF;

      IF NEW.edit_count IS DISTINCT FROM (OLD.edit_count + 1)
        OR NEW.edited_at IS NULL
        OR NEW.edited_by IS DISTINCT FROM auth.uid()
      THEN
        RAISE EXCEPTION 'CORRECTION_INVARIANT_VIOLATION: Invalid correction metadata';
      END IF;

      RETURN NEW;
    END IF;

    -- Direct UPDATE outside correct_transaction_atomic remains strictly blocked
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
      OR NEW.edited_at IS DISTINCT FROM OLD.edited_at
      OR NEW.edited_by IS DISTINCT FROM OLD.edited_by
      OR NEW.edit_count IS DISTINCT FROM OLD.edit_count
      OR NEW.last_correction_key IS DISTINCT FROM OLD.last_correction_key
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

-- 5. Atomic posted-transaction correction RPC (SECURITY INVOKER, owner-scoped, idempotent, optimistic concurrency)
CREATE OR REPLACE FUNCTION public.correct_transaction_atomic(
  p_tx_id uuid,
  p_patch jsonb,
  p_expected_edit_count integer DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_orig public.transactions;
  v_now timestamptz := now();
  v_idem_key text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_key text;
  v_allowed_keys text[] := ARRAY[
    'amount_minor',
    'description',
    'account_id',
    'destination_account_id',
    'category_id',
    'local_date',
    'occurred_at'
  ];

  v_next_amount bigint;
  v_next_desc text;
  v_next_acc_id uuid;
  v_next_dest_id uuid;
  v_next_cat_id uuid;
  v_next_cat_snap text;
  v_next_local_date date;
  v_next_occurred_at timestamptz;

  v_src_acc public.accounts;
  v_dest_acc public.accounts;
  v_cat public.categories;
  v_has_splits boolean := false;

  v_changed_fields text[] := ARRAY[]::text[];
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_impact_accounts jsonb := '[]'::jsonb;
  v_has_financial_impact boolean := false;
  v_period_changed boolean := false;
  v_strategy text;
  v_affected_ids uuid[];
  v_acc_id uuid;
  v_old_delta bigint;
  v_new_delta bigint;
  v_net_delta bigint;
  v_sign bigint;
  v_base_old bigint;
  v_base_new bigint;
  v_next_edit_count integer;
  v_meta jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Authentication required';
  END IF;

  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_PATCH: Patch must be a JSON object';
  END IF;

  IF v_idem_key IS NOT NULL AND char_length(v_idem_key) > 128 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY: Idempotency key exceeds 128 characters';
  END IF;

  IF v_reason IS NOT NULL AND char_length(v_reason) > 300 THEN
    RAISE EXCEPTION 'INVALID_REASON: Reason exceeds 300 characters';
  END IF;

  -- Lock target transaction row strictly scoped to authenticated owner
  SELECT * INTO v_orig
  FROM public.transactions
  WHERE id = p_tx_id
    AND owner_id = v_uid
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'TX_NOT_FOUND: Transaksi tidak ditemukan';
  END IF;

  -- Idempotency check BEFORE status/version checks so safe retries always return the original result
  IF v_idem_key IS NOT NULL AND (
    v_orig.last_correction_key = v_idem_key
    OR EXISTS (
      SELECT 1
      FROM public.audit_logs al
      WHERE al.owner_id = v_uid
        AND al.entity_id = v_orig.id
        AND al.entity_type IN ('transactions', 'transaction')
        AND al.action = 'edit'
        AND al.metadata ->> 'correction_idempotency_key' = v_idem_key
    )
  ) THEN
    RETURN jsonb_build_object(
      'transaction_id', v_orig.id,
      'deduplicated', true,
      'no_op', false,
      'strategy', 'idempotent_replay',
      'changed_fields', '[]'::jsonb,
      'edit_count', v_orig.edit_count,
      'edited_at', v_orig.edited_at
    );
  END IF;

  -- Lifecycle & type checks
  IF v_orig.reverses_transaction_id IS NOT NULL THEN
    RAISE EXCEPTION 'CANNOT_EDIT_REVERSAL: Transaksi reversal tidak dapat diubah';
  END IF;
  IF v_orig.voided_at IS NOT NULL OR v_orig.reversal_transaction_id IS NOT NULL THEN
    RAISE EXCEPTION 'CANNOT_EDIT_VOIDED: Transaksi yang sudah dibatalkan tidak dapat diubah';
  END IF;
  IF v_orig.status <> 'posted' THEN
    RAISE EXCEPTION 'TX_NOT_POSTED: Hanya transaksi berstatus posted yang dapat dikoreksi';
  END IF;
  IF v_orig.type NOT IN ('income', 'expense', 'transfer') THEN
    RAISE EXCEPTION 'CANNOT_EDIT_ADJUSTMENT: Transaksi penyesuaian tidak dapat diedit secara langsung';
  END IF;

  -- Optimistic concurrency check
  IF p_expected_edit_count IS NOT NULL AND v_orig.edit_count <> p_expected_edit_count THEN
    RAISE EXCEPTION 'CONCURRENT_EDIT_CONFLICT: Transaksi telah diubah oleh permintaan lain. Muat ulang detail transaksi lalu coba lagi';
  END IF;

  -- Reject any unknown / immutable keys inside p_patch
  FOR v_key IN SELECT jsonb_object_keys(p_patch)
  LOOP
    IF NOT (v_key = ANY(v_allowed_keys)) THEN
      RAISE EXCEPTION 'IMMUTABLE_FIELD_FORBIDDEN: Field % tidak dapat diubah', v_key;
    END IF;
  END LOOP;

  -- Resolve proposed values
  v_next_amount := CASE
    WHEN p_patch ? 'amount_minor' THEN (p_patch ->> 'amount_minor')::bigint
    ELSE v_orig.amount_minor
  END;
  IF v_next_amount IS NULL OR v_next_amount <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT: Nominal harus berupa bilangan bulat positif';
  END IF;

  v_next_desc := CASE
    WHEN p_patch ? 'description' AND p_patch -> 'description' <> 'null'::jsonb THEN p_patch ->> 'description'
    ELSE v_orig.description
  END;
  IF char_length(v_next_desc) > 240 THEN
    RAISE EXCEPTION 'INVALID_DESCRIPTION: Deskripsi maksimal 240 karakter';
  END IF;

  v_next_local_date := CASE
    WHEN p_patch ? 'local_date' AND p_patch -> 'local_date' <> 'null'::jsonb THEN (p_patch ->> 'local_date')::date
    ELSE v_orig.local_date
  END;

  IF p_patch ? 'occurred_at' AND p_patch -> 'occurred_at' <> 'null'::jsonb THEN
    v_next_occurred_at := (p_patch ->> 'occurred_at')::timestamptz;
    IF (v_next_occurred_at AT TIME ZONE 'Asia/Jakarta')::date <> v_next_local_date THEN
      RAISE EXCEPTION 'INVALID_DATE: Tanggal pada occurred_at di zona Asia/Jakarta tidak sesuai dengan local_date';
    END IF;
  ELSIF v_next_local_date <> v_orig.local_date THEN
    v_next_occurred_at := (
      (v_next_local_date::text || ' ' || to_char(v_orig.occurred_at AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS'))::timestamp
      AT TIME ZONE 'Asia/Jakarta'
    );
  ELSE
    v_next_occurred_at := v_orig.occurred_at;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.transaction_splits
    WHERE transaction_id = v_orig.id AND owner_id = v_uid
  ) INTO v_has_splits;

  IF v_has_splits AND v_next_amount <> v_orig.amount_minor THEN
    RAISE EXCEPTION 'SPLIT_FINANCIAL_EDIT_UNSUPPORTED: Transaksi dengan split tidak dapat mengubah nominal secara langsung';
  END IF;

  -- Validate primary account
  v_next_acc_id := CASE
    WHEN p_patch ? 'account_id' AND p_patch -> 'account_id' <> 'null'::jsonb THEN (p_patch ->> 'account_id')::uuid
    ELSE v_orig.account_id
  END;
  SELECT * INTO v_src_acc
  FROM public.accounts
  WHERE id = v_next_acc_id AND owner_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_REFERENCE: Akun tidak ditemukan';
  END IF;
  IF v_src_acc.currency <> v_orig.currency THEN
    RAISE EXCEPTION 'INVALID_REFERENCE: Mata uang akun tidak sesuai dengan transaksi';
  END IF;
  IF v_src_acc.is_archived AND v_src_acc.id <> v_orig.account_id THEN
    RAISE EXCEPTION 'INVALID_REFERENCE: Akun yang diarsipkan tidak dapat dipilih';
  END IF;

  -- Validate destination account (transfer only)
  IF v_orig.type = 'transfer' THEN
    IF p_patch ? 'destination_account_id' THEN
      IF p_patch -> 'destination_account_id' = 'null'::jsonb THEN
        v_next_dest_id := NULL;
      ELSE
        v_next_dest_id := (p_patch ->> 'destination_account_id')::uuid;
      END IF;
    ELSE
      v_next_dest_id := v_orig.destination_account_id;
    END IF;

    IF v_next_dest_id IS NULL OR v_next_dest_id = v_next_acc_id THEN
      RAISE EXCEPTION 'INVALID_REFERENCE: Transfer memerlukan akun asal dan akun tujuan yang berbeda';
    END IF;

    SELECT * INTO v_dest_acc
    FROM public.accounts
    WHERE id = v_next_dest_id AND owner_id = v_uid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'INVALID_REFERENCE: Akun tujuan tidak ditemukan';
    END IF;
    IF v_dest_acc.currency <> v_orig.currency THEN
      RAISE EXCEPTION 'INVALID_REFERENCE: Mata uang akun tujuan tidak sesuai dengan transaksi';
    END IF;
    IF v_dest_acc.is_archived AND v_dest_acc.id <> v_orig.destination_account_id THEN
      RAISE EXCEPTION 'INVALID_REFERENCE: Akun tujuan yang diarsipkan tidak dapat dipilih';
    END IF;

    IF p_patch ? 'category_id' AND p_patch -> 'category_id' <> 'null'::jsonb THEN
      RAISE EXCEPTION 'INVALID_REFERENCE: Transfer tidak dapat memiliki kategori';
    END IF;
    v_next_cat_id := NULL;
    v_next_cat_snap := NULL;
  ELSE
    IF p_patch ? 'destination_account_id' AND p_patch -> 'destination_account_id' <> 'null'::jsonb THEN
      RAISE EXCEPTION 'INVALID_REFERENCE: Transaksi non-transfer tidak dapat memiliki akun tujuan';
    END IF;
    v_next_dest_id := NULL;

    IF p_patch ? 'category_id' THEN
      IF p_patch -> 'category_id' = 'null'::jsonb THEN
        v_next_cat_id := NULL;
      ELSE
        v_next_cat_id := (p_patch ->> 'category_id')::uuid;
      END IF;
    ELSE
      v_next_cat_id := v_orig.category_id;
    END IF;

    IF v_has_splits AND v_next_cat_id IS DISTINCT FROM v_orig.category_id THEN
      RAISE EXCEPTION 'SPLIT_FINANCIAL_EDIT_UNSUPPORTED: Transaksi dengan split tidak dapat mengubah kategori secara langsung';
    END IF;

    IF v_next_cat_id IS NOT NULL THEN
      SELECT * INTO v_cat
      FROM public.categories
      WHERE id = v_next_cat_id AND owner_id = v_uid;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_REFERENCE: Kategori tidak ditemukan';
      END IF;
      IF v_cat.kind <> v_orig.type THEN
        RAISE EXCEPTION 'INVALID_REFERENCE: Jenis kategori tidak sesuai dengan jenis transaksi';
      END IF;
      IF v_cat.is_archived AND v_cat.id <> v_orig.category_id THEN
        RAISE EXCEPTION 'INVALID_REFERENCE: Kategori yang diarsipkan tidak dapat dipilih';
      END IF;
      v_next_cat_snap := v_cat.name;
    ELSE
      v_next_cat_snap := NULL;
    END IF;
  END IF;

  -- Build diff maps
  IF v_next_amount IS DISTINCT FROM v_orig.amount_minor THEN
    v_changed_fields := array_append(v_changed_fields, 'amount_minor');
    v_before := v_before || jsonb_build_object('amount_minor', v_orig.amount_minor);
    v_after := v_after || jsonb_build_object('amount_minor', v_next_amount);
  END IF;
  IF v_next_acc_id IS DISTINCT FROM v_orig.account_id THEN
    v_changed_fields := array_append(v_changed_fields, 'account_id');
    v_before := v_before || jsonb_build_object('account_id', v_orig.account_id);
    v_after := v_after || jsonb_build_object('account_id', v_next_acc_id);
  END IF;
  IF v_next_dest_id IS DISTINCT FROM v_orig.destination_account_id THEN
    v_changed_fields := array_append(v_changed_fields, 'destination_account_id');
    v_before := v_before || jsonb_build_object('destination_account_id', v_orig.destination_account_id);
    v_after := v_after || jsonb_build_object('destination_account_id', v_next_dest_id);
  END IF;
  IF v_next_cat_id IS DISTINCT FROM v_orig.category_id THEN
    v_changed_fields := array_append(v_changed_fields, 'category_id');
    v_before := v_before || jsonb_build_object('category_id', v_orig.category_id);
    v_after := v_after || jsonb_build_object('category_id', v_next_cat_id);
  END IF;
  IF v_next_desc IS DISTINCT FROM v_orig.description THEN
    v_changed_fields := array_append(v_changed_fields, 'description');
    v_before := v_before || jsonb_build_object('description', v_orig.description);
    v_after := v_after || jsonb_build_object('description', v_next_desc);
  END IF;
  IF v_next_local_date IS DISTINCT FROM v_orig.local_date THEN
    v_changed_fields := array_append(v_changed_fields, 'local_date');
    v_before := v_before || jsonb_build_object('local_date', v_orig.local_date);
    v_after := v_after || jsonb_build_object('local_date', v_next_local_date);
    v_period_changed := true;
  END IF;
  IF date_trunc('milliseconds', v_next_occurred_at) IS DISTINCT FROM date_trunc('milliseconds', v_orig.occurred_at) THEN
    v_changed_fields := array_append(v_changed_fields, 'occurred_at');
    v_before := v_before || jsonb_build_object('occurred_at', v_orig.occurred_at);
    v_after := v_after || jsonb_build_object('occurred_at', v_next_occurred_at);
  END IF;

  -- No-op edit: return unchanged with zero audit writes
  IF array_length(v_changed_fields, 1) IS NULL THEN
    RETURN jsonb_build_object(
      'transaction_id', v_orig.id,
      'deduplicated', false,
      'no_op', true,
      'strategy', 'metadata_only',
      'changed_fields', '[]'::jsonb,
      'edit_count', v_orig.edit_count,
      'edited_at', v_orig.edited_at
    );
  END IF;

  -- Compute per-account net balance deltas for audit metadata
  SELECT COALESCE(array_agg(id ORDER BY id), ARRAY[]::uuid[])
  INTO v_affected_ids
  FROM (
    SELECT DISTINCT id
    FROM unnest(ARRAY[v_orig.account_id, v_orig.destination_account_id, v_next_acc_id, v_next_dest_id]) AS t(id)
    WHERE id IS NOT NULL
  ) AS d;

  IF NOT v_orig.is_expected THEN
    v_sign := 1;
    FOREACH v_acc_id IN ARRAY v_affected_ids
    LOOP
      v_old_delta := 0;
      v_new_delta := 0;
      IF v_orig.type = 'income' THEN
        IF v_orig.account_id = v_acc_id THEN v_old_delta := v_sign * v_orig.amount_minor; END IF;
        IF v_next_acc_id = v_acc_id THEN v_new_delta := v_sign * v_next_amount; END IF;
      ELSIF v_orig.type = 'expense' THEN
        v_base_old := CASE WHEN v_orig.is_refund THEN v_orig.amount_minor ELSE -v_orig.amount_minor END;
        v_base_new := CASE WHEN v_orig.is_refund THEN v_next_amount ELSE -v_next_amount END;
        IF v_orig.account_id = v_acc_id THEN v_old_delta := v_sign * v_base_old; END IF;
        IF v_next_acc_id = v_acc_id THEN v_new_delta := v_sign * v_base_new; END IF;
      ELSIF v_orig.type = 'transfer' THEN
        IF v_orig.account_id = v_acc_id THEN v_old_delta := v_old_delta - v_orig.amount_minor; END IF;
        IF v_orig.destination_account_id = v_acc_id THEN v_old_delta := v_old_delta + v_orig.amount_minor; END IF;
        IF v_next_acc_id = v_acc_id THEN v_new_delta := v_new_delta - v_next_amount; END IF;
        IF v_next_dest_id = v_acc_id THEN v_new_delta := v_new_delta + v_next_amount; END IF;
      END IF;
      v_net_delta := v_new_delta - v_old_delta;
      IF v_net_delta <> 0 THEN
        v_has_financial_impact := true;
        v_impact_accounts := v_impact_accounts || jsonb_build_array(
          jsonb_build_object('account_id', v_acc_id, 'delta_minor', v_net_delta)
        );
      END IF;
    END LOOP;
  END IF;

  v_strategy := CASE
    WHEN v_has_financial_impact OR v_period_changed THEN 'in_place_financial_correction'
    ELSE 'metadata_only'
  END;

  v_next_edit_count := v_orig.edit_count + 1;
  v_meta := jsonb_build_object(
    'original_transaction_id', v_orig.id,
    'correction_strategy', v_strategy,
    'changed_fields', to_jsonb(v_changed_fields),
    'before_values', v_before,
    'after_values', v_after,
    'financial_impact', v_impact_accounts,
    'edit_version', v_next_edit_count
  );
  IF v_idem_key IS NOT NULL THEN
    v_meta := v_meta || jsonb_build_object('correction_idempotency_key', v_idem_key);
  END IF;

  PERFORM set_config('app.correction_in_progress', '1', true);
  PERFORM set_config('app.audit_reason', COALESCE(v_reason, ''), true);
  PERFORM set_config('app.correction_meta', v_meta::text, true);

  UPDATE public.transactions
  SET
    amount_minor = v_next_amount,
    description = v_next_desc,
    account_id = v_next_acc_id,
    destination_account_id = v_next_dest_id,
    category_id = v_next_cat_id,
    category_name_snapshot = v_next_cat_snap,
    local_date = v_next_local_date,
    occurred_at = v_next_occurred_at,
    edited_at = v_now,
    edited_by = v_uid,
    edit_count = v_next_edit_count,
    last_correction_key = COALESCE(v_idem_key, last_correction_key)
  WHERE id = v_orig.id AND owner_id = v_uid;

  PERFORM set_config('app.correction_in_progress', '0', true);
  PERFORM set_config('app.correction_meta', '', true);

  RETURN jsonb_build_object(
    'transaction_id', v_orig.id,
    'deduplicated', false,
    'no_op', false,
    'strategy', v_strategy,
    'changed_fields', to_jsonb(v_changed_fields),
    'edit_count', v_next_edit_count,
    'edited_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.correct_transaction_atomic(uuid, jsonb, integer, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.correct_transaction_atomic(uuid, jsonb, integer, text, text) TO authenticated;
