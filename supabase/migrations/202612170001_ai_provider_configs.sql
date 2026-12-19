-- Migration 202612170001: Per-user encrypted AI provider configurations
-- Stores only AES-256-GCM ciphertext, IV, auth tag, key version, and non-sensitive last-4 hint.
-- Raw API keys are NEVER stored or returned to clients, and ciphertext is isolated from anon/authenticated roles.

CREATE TABLE IF NOT EXISTS public.ai_provider_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('gemini', 'deepseek')),
  model text NOT NULL,
  encrypted_api_key text NOT NULL,
  key_iv text NOT NULL,
  key_auth_tag text NOT NULL,
  key_version integer NOT NULL DEFAULT 1 CHECK (key_version >= 1),
  key_hint text NOT NULL,
  status text NOT NULL DEFAULT 'configured' CHECK (status IN ('configured', 'verified', 'invalid', 'disabled')),
  last_tested_at timestamptz NULL,
  last_error_code text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_ai_provider_configs_updated_at
  ON public.ai_provider_configs;

CREATE TRIGGER trg_ai_provider_configs_updated_at
  BEFORE UPDATE ON public.ai_provider_configs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.ai_provider_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_provider_configs FORCE ROW LEVEL SECURITY;

-- Zero direct client access to encrypted_api_key / key_iv / key_auth_tag;
-- all reads/writes pass exclusively through authenticated server routes using service role after requireSessionUser().
REVOKE ALL ON TABLE public.ai_provider_configs FROM PUBLIC, anon, authenticated;
