-- Migration 202612300001: Phase 6.1-6.3 Integrated Admin Panel V1 foundation
-- Strictly additive migration:
-- - Does NOT modify financial tables, balances, transactions, ledger RPCs, or financial RLS policies.
-- - Does NOT modify public.user_feature_entitlements schema or existing entitlement rows.
-- - Reuses public.set_updated_at() trigger helper.
-- - Default-deny authorization: all users default to role='member', status='active'.
-- - Initial owner admin UUID verified in Production: db87ed62-a502-4f86-b0df-10fb70c318c9.

-- 1. Authoritative server-controlled account role & status controls
CREATE TABLE IF NOT EXISTS public.user_account_controls (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  suspended_at timestamptz NULL,
  suspended_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  suspension_reason text NULL CHECK (suspension_reason IS NULL OR char_length(suspension_reason) <= 240),
  must_change_password boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_account_controls_role_status
  ON public.user_account_controls (role, status);

DROP TRIGGER IF EXISTS trg_user_account_controls_updated_at
  ON public.user_account_controls;

CREATE TRIGGER trg_user_account_controls_updated_at
  BEFORE UPDATE ON public.user_account_controls
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Protect initial verified owner administrator from accidental demotion, suspension, or deletion.
CREATE OR REPLACE FUNCTION public.enforce_admin_control_invariants()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_initial_owner constant uuid := 'db87ed62-a502-4f86-b0df-10fb70c318c9'::uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.user_id = v_initial_owner THEN
      RAISE EXCEPTION 'Initial owner admin control record cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.user_id = v_initial_owner THEN
      IF NEW.role <> 'admin' THEN
        RAISE EXCEPTION 'Initial owner admin role cannot be revoked';
      END IF;
      IF NEW.status <> 'active' THEN
        RAISE EXCEPTION 'Initial owner admin account cannot be suspended';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_admin_control_invariants
  ON public.user_account_controls;

CREATE TRIGGER trg_enforce_admin_control_invariants
  BEFORE UPDATE OR DELETE ON public.user_account_controls
  FOR EACH ROW EXECUTE FUNCTION public.enforce_admin_control_invariants();

ALTER TABLE public.user_account_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_account_controls FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_account_controls FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_account_controls TO authenticated;

DROP POLICY IF EXISTS user_account_controls_select_own
  ON public.user_account_controls;

CREATE POLICY user_account_controls_select_own
  ON public.user_account_controls
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

-- Idempotent safe bootstrap for the single verified initial owner administrator.
-- All other existing and newly registered accounts default to member/active.
INSERT INTO public.user_account_controls (user_id, role, status)
SELECT id, 'admin', 'active'
FROM auth.users
WHERE id = 'db87ed62-a502-4f86-b0df-10fb70c318c9'::uuid
ON CONFLICT (user_id) DO UPDATE
SET
  role = 'admin',
  status = 'active',
  suspended_at = NULL,
  suspension_reason = NULL;

-- 2. Strictly isolated, append-only administrative activity log
-- Never mixed with personal transaction audit_logs; never stores secrets or financial data.
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  -- Stored as an immutable historical UUID (no ON DELETE SET NULL FK) so deleting
  -- disposable QA accounts from auth.users never conflicts with the append-only trigger
  -- or mutates historical audit rows.
  target_user_id uuid NULL,
  action text NOT NULL CHECK (
    action IN (
      'USER_CREATED',
      'USER_SUSPENDED',
      'USER_REACTIVATED',
      'PASSWORD_RESET_REQUESTED',
      'FEATURE_ACCESS_GRANTED',
      'FEATURE_ACCESS_REVOKED'
    )
  ),
  outcome text NOT NULL CHECK (outcome IN ('success', 'failure')),
  before_state jsonb NULL,
  after_state jsonb NULL,
  metadata jsonb NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
  ON public.admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target_created
  ON public.admin_audit_logs (target_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_admin_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_logs is append-only';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_admin_audit_log_mutation
  ON public.admin_audit_logs;

CREATE TRIGGER trg_prevent_admin_audit_log_mutation
  BEFORE UPDATE OR DELETE ON public.admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_admin_audit_log_mutation();

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs FORCE ROW LEVEL SECURITY;

-- Zero client access: strictly server-side privileged role only.
REVOKE ALL ON TABLE public.admin_audit_logs FROM PUBLIC, anon, authenticated;
