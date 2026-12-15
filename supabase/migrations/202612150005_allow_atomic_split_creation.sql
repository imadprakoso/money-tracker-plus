-- Migration 202612150005: Allow split inserts exclusively inside create_transaction_atomic() and void_transaction_atomic()
-- Preserves direct PostgREST immutability on transaction_splits for posted transactions.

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
  v_in_create boolean := (current_setting('app.creating_tx_splits', true) = '1');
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

CREATE OR REPLACE FUNCTION public.create_transaction_atomic(p_payload jsonb, p_splits jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, auth
AS $$
DECLARE
  v_owner_id uuid := COALESCE((p_payload ->> 'owner_id')::uuid, auth.uid());
  v_idem_key text := NULLIF(trim(COALESCE(p_payload ->> 'idempotency_key', '')), '');
  v_type text := p_payload ->> 'type';
  v_amount bigint := (p_payload ->> 'amount_minor')::bigint;
  v_account_id uuid := (p_payload ->> 'account_id')::uuid;
  v_dest_id uuid := NULLIF(p_payload ->> 'destination_account_id', '')::uuid;
  v_transfer_group_id uuid := NULL;
  v_category_id uuid := NULLIF(p_payload ->> 'category_id', '')::uuid;
  v_cat_name text := NULL;
  v_tx_id uuid;
  v_split_sum bigint := 0;
  v_split jsonb;
BEGIN
  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized transaction owner';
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
      idempotency_key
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
      v_idem_key
    )
    RETURNING id INTO v_tx_id;
  EXCEPTION WHEN unique_violation THEN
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
