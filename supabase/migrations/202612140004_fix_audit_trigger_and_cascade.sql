-- Migration 202612140004: Fix multi-table audit_row_change() PL/pgSQL record resolution & cascade teardown
-- Evidence: Hosted admin.auth.admin.createUser returned HTTP 500 "Database error creating new user"
-- because trg_audit_profiles fired audit_row_change() where NEW.owner_id / NEW.status / NEW.deleted_at
-- failed PL/pgSQL field binding on public.profiles (which uses `id`, not `owner_id`, and lacks transaction columns).

-- 1. Rewrite audit_row_change() using jsonb accessors only (table-schema agnostic)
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

  -- Skip inserting orphaned audit rows when auth.users owner is already being cascade-deleted
  IF TG_OP IN ('UPDATE', 'DELETE') AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_owner_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_after := public.sanitize_audit_payload(v_new);
    IF TG_TABLE_NAME = 'transactions' AND (v_new ->> 'status') = 'posted' THEN
      v_action := 'post';
    ELSIF TG_TABLE_NAME = 'import_jobs' THEN
      v_action := 'import';
    ELSE
      v_action := 'create';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    v_before := public.sanitize_audit_payload(v_old);
    v_after := public.sanitize_audit_payload(v_new);
    IF TG_TABLE_NAME = 'transactions' AND (v_old ->> 'deleted_at') IS NULL AND (v_new ->> 'deleted_at') IS NOT NULL THEN
      v_action := 'delete';
    ELSIF TG_TABLE_NAME = 'transactions' AND (v_old ->> 'status') = 'draft' AND (v_new ->> 'status') = 'posted' THEN
      v_action := 'post';
    ELSIF TG_TABLE_NAME IN ('accounts', 'categories')
      AND COALESCE((v_old ->> 'is_archived')::boolean, false) = false
      AND COALESCE((v_new ->> 'is_archived')::boolean, false) = true THEN
      v_action := 'archive';
    ELSIF TG_TABLE_NAME = 'personal_api_tokens' AND (v_old ->> 'revoked_at') IS NULL AND (v_new ->> 'revoked_at') IS NOT NULL THEN
      v_action := 'revoke';
    ELSE
      v_action := 'edit';
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    v_before := public.sanitize_audit_payload(v_old);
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

-- 2. Keep audit_logs strictly immutable for any existing user, while allowing auth.users ON DELETE CASCADE teardown
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.owner_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_logs are immutable and cannot be updated or deleted';
END;
$$;
