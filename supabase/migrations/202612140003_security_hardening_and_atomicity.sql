-- Money Tracker+ Security Hardening, Audit Immutability & Atomic Ledger RPCs

-- 1. Enforce explicit reason for adjustment transactions
ALTER TABLE public.transactions
  DROP CONSTRAINT IF EXISTS chk_adjustment_reason;

ALTER TABLE public.transactions
  ADD CONSTRAINT chk_adjustment_reason CHECK (
    type <> 'adjustment'
    OR length(trim(coalesce(description, '') || coalesce(notes, ''))) > 0
  );

-- 2. Disallow direct hard deletes on transactions by authenticated users (soft-delete only via deleted_at)
DROP POLICY IF EXISTS "transactions_delete_own" ON public.transactions;

-- Tighten transactions UPDATE policy: cannot modify soft-deleted rows, verify category & receipt ownership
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
  );

-- Also verify receipt_id & split category_id ownership on INSERT and splits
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
  );

DROP POLICY IF EXISTS "splits_all_own" ON public.transaction_splits;
CREATE POLICY "splits_all_own" ON public.transaction_splits
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = transaction_id AND t.owner_id = (SELECT auth.uid()))
    AND (
      category_id IS NULL
      OR EXISTS (SELECT 1 FROM public.categories c WHERE c.id = category_id AND c.owner_id = (SELECT auth.uid()))
    )
  );

-- 3. Tighten FK ownership checks on budgets, savings_goals, recurring_rules, transaction_tags
DROP POLICY IF EXISTS "budgets_all_own" ON public.budgets;
CREATE POLICY "budgets_all_own" ON public.budgets
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.categories c WHERE c.id = category_id AND c.owner_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "savings_goals_all_own" ON public.savings_goals;
CREATE POLICY "savings_goals_all_own" ON public.savings_goals
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND (
      linked_account_id IS NULL
      OR EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = linked_account_id AND a.owner_id = (SELECT auth.uid()))
    )
  );

DROP POLICY IF EXISTS "recurring_rules_all_own" ON public.recurring_rules;
CREATE POLICY "recurring_rules_all_own" ON public.recurring_rules
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()))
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
  );

DROP POLICY IF EXISTS "transaction_tags_all_own" ON public.transaction_tags;
CREATE POLICY "transaction_tags_all_own" ON public.transaction_tags
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = transaction_id AND t.owner_id = (SELECT auth.uid()))
    AND EXISTS (SELECT 1 FROM public.tags tg WHERE tg.id = tag_id AND tg.owner_id = (SELECT auth.uid()))
  );

-- 4. Harden audit_logs: DB-generated before/after states + strict immutability + zero client inserts
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS before_state jsonb,
  ADD COLUMN IF NOT EXISTS after_state jsonb;

DROP POLICY IF EXISTS "audit_logs_insert_own" ON public.audit_logs;

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs are immutable and cannot be updated or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

CREATE OR REPLACE FUNCTION public.sanitize_audit_payload(p_row jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_row IS NULL THEN NULL
    ELSE p_row
      - 'token_hash'
      - 'raw_token'
      - 'password_hash'
      - 'storage_path'
      - 'extracted_payload'
      - 'api_key'
      - 'secret'
  END;
$$;

CREATE OR REPLACE FUNCTION public.audit_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_id uuid;
  v_entity_id uuid;
  v_action text;
  v_actor text;
  v_before jsonb := NULL;
  v_after jsonb := NULL;
BEGIN
  v_actor := COALESCE(auth.uid()::text, current_setting('app.actor', true), 'system');

  IF TG_OP = 'INSERT' THEN
    v_owner_id := CASE WHEN TG_TABLE_NAME = 'profiles' THEN NEW.id ELSE NEW.owner_id END;
    v_entity_id := NEW.id;
    v_after := public.sanitize_audit_payload(to_jsonb(NEW));
    IF TG_TABLE_NAME = 'transactions' AND NEW.status = 'posted' THEN
      v_action := 'post';
    ELSIF TG_TABLE_NAME = 'import_jobs' THEN
      v_action := 'import';
    ELSE
      v_action := 'create';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    v_owner_id := CASE WHEN TG_TABLE_NAME = 'profiles' THEN NEW.id ELSE NEW.owner_id END;
    v_entity_id := NEW.id;
    v_before := public.sanitize_audit_payload(to_jsonb(OLD));
    v_after := public.sanitize_audit_payload(to_jsonb(NEW));
    IF TG_TABLE_NAME = 'transactions' AND OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      v_action := 'delete';
    ELSIF TG_TABLE_NAME = 'transactions' AND OLD.status = 'draft' AND NEW.status = 'posted' THEN
      v_action := 'post';
    ELSIF TG_TABLE_NAME IN ('accounts', 'categories') AND COALESCE(OLD.is_archived, false) = false AND COALESCE(NEW.is_archived, false) = true THEN
      v_action := 'archive';
    ELSIF TG_TABLE_NAME = 'personal_api_tokens' AND OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
      v_action := 'revoke';
    ELSE
      v_action := 'edit';
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    v_owner_id := CASE WHEN TG_TABLE_NAME = 'profiles' THEN OLD.id ELSE OLD.owner_id END;
    v_entity_id := OLD.id;
    v_before := public.sanitize_audit_payload(to_jsonb(OLD));
    v_action := 'delete';
  END IF;

  INSERT INTO public.audit_logs (owner_id, entity_type, entity_id, action, actor, before_state, after_state, metadata)
  VALUES (
    v_owner_id,
    TG_TABLE_NAME,
    v_entity_id,
    v_action,
    v_actor,
    v_before,
    v_after,
    jsonb_build_object('op', TG_OP, 'table', TG_TABLE_NAME)
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_accounts ON public.accounts;
CREATE TRIGGER trg_audit_accounts
  AFTER INSERT OR UPDATE OR DELETE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

DROP TRIGGER IF EXISTS trg_audit_categories ON public.categories;
CREATE TRIGGER trg_audit_categories
  AFTER INSERT OR UPDATE OR DELETE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

DROP TRIGGER IF EXISTS trg_audit_transactions ON public.transactions;
CREATE TRIGGER trg_audit_transactions
  AFTER INSERT OR UPDATE OR DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

DROP TRIGGER IF EXISTS trg_audit_tokens ON public.personal_api_tokens;
CREATE TRIGGER trg_audit_tokens
  AFTER INSERT OR UPDATE OR DELETE ON public.personal_api_tokens
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

DROP TRIGGER IF EXISTS trg_audit_receipts ON public.receipt_uploads;
CREATE TRIGGER trg_audit_receipts
  AFTER INSERT OR UPDATE OR DELETE ON public.receipt_uploads
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

DROP TRIGGER IF EXISTS trg_audit_profiles ON public.profiles;
CREATE TRIGGER trg_audit_profiles
  AFTER INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

DROP TRIGGER IF EXISTS trg_audit_import_jobs ON public.import_jobs;
CREATE TRIGGER trg_audit_import_jobs
  AFTER INSERT ON public.import_jobs
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

-- 5. Atomic Transaction Creation + Idempotency + Splits RPC (single PostgreSQL transaction)
CREATE OR REPLACE FUNCTION public.create_transaction_atomic(
  p_payload jsonb,
  p_splits jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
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

  RETURN jsonb_build_object('transaction_id', v_tx_id, 'deduplicated', false);
END;
$$;

-- 6. Idempotent Draft Posting RPC
CREATE OR REPLACE FUNCTION public.post_draft_atomic(p_tx_id uuid)
RETURNS public.transactions
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_tx public.transactions;
BEGIN
  SELECT * INTO v_tx
  FROM public.transactions
  WHERE id = p_tx_id
    AND owner_id = auth.uid()
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;

  IF v_tx.status = 'posted' THEN
    RETURN v_tx;
  END IF;

  UPDATE public.transactions
  SET status = 'posted'
  WHERE id = p_tx_id AND owner_id = auth.uid() AND deleted_at IS NULL
  RETURNING * INTO v_tx;

  RETURN v_tx;
END;
$$;

-- 7. Atomic Rate Limiter RPC (single-statement upsert)
CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
  p_bucket_key text,
  p_limit integer,
  p_window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  INSERT INTO public.api_rate_limits (bucket_key, window_start, request_count)
  VALUES (p_bucket_key, now(), 1)
  ON CONFLICT (bucket_key) DO UPDATE
  SET
    window_start = CASE
      WHEN now() - public.api_rate_limits.window_start > make_interval(secs => p_window_seconds)
        THEN now()
      ELSE public.api_rate_limits.window_start
    END,
    request_count = CASE
      WHEN now() - public.api_rate_limits.window_start > make_interval(secs => p_window_seconds)
        THEN 1
      ELSE public.api_rate_limits.request_count + 1
    END
  RETURNING request_count INTO v_count;

  RETURN v_count <= p_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.check_and_increment_rate_limit(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_and_increment_rate_limit(text, integer, integer) TO service_role;
