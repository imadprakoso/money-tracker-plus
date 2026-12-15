-- Migration 202612150007: Fix FOUND clobbering by PERFORM set_config() in adjust_account_opening_balance()
-- PERFORM set_config(...) resets PL/pgSQL FOUND to true, masking NOT FOUND on cross-user/missing accounts.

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

  IF v_acc.id IS NULL THEN
    RAISE EXCEPTION 'ACCOUNT_NOT_FOUND: Akun tidak ditemukan';
  END IF;

  RETURN v_acc;
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_account_opening_balance(uuid, bigint, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.adjust_account_opening_balance(uuid, bigint, text) TO authenticated;
