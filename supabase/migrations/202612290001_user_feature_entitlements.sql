-- Migration 202612290001: Account-level server-controlled feature entitlements
-- Default-deny model: users only gain access when an enabled row exists for (user_id, feature_key).
-- Users may read their own rows (SELECT only via RLS); writes are restricted strictly to privileged admin/service roles.

CREATE TABLE IF NOT EXISTS public.user_feature_entitlements (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  feature_key text NOT NULL CHECK (feature_key IN ('ai_receipt_scan')),
  enabled boolean NOT NULL DEFAULT false,
  granted_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, feature_key)
);

DROP TRIGGER IF EXISTS trg_user_feature_entitlements_updated_at
  ON public.user_feature_entitlements;

CREATE TRIGGER trg_user_feature_entitlements_updated_at
  BEFORE UPDATE ON public.user_feature_entitlements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.user_feature_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_feature_entitlements FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_feature_entitlements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_feature_entitlements TO authenticated;

DROP POLICY IF EXISTS user_feature_entitlements_select_own
  ON public.user_feature_entitlements;

CREATE POLICY user_feature_entitlements_select_own
  ON public.user_feature_entitlements
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);
