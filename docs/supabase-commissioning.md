# Supabase Commissioning & Verification Runbook

Run these deterministic commands once **Docker Desktop** (for local Supabase) or an explicit staging Supabase project is available.

## 1. Local Docker Supabase Verification Sequence

```bash
# 1. Ensure Docker daemon is running, then boot local Supabase
supabase start

# 2. Apply all schema, RLS, storage, trigger, and atomic RPC migrations cleanly
supabase db reset

# 3. Export printed local API URL, anon key, and service_role key
supabase status -o env > .env.local
# Add APP_ENV=development and DATA_PROVIDER=supabase to .env.local

# 4. Run live two-user Auth, RLS, Audit Immutability, Storage, & Concurrent Idempotency verification
npm run verify:supabase

# 5. Serve Edge Function locally & run manual Apple Shortcut curl test
supabase functions serve shortcut-ingest --env-file .env.local
```

## 2. Production Environment Fail-Closed Checklist

Before allowing real financial data into a deployed environment:

- [ ] `APP_ENV=production`
- [ ] `DATA_PROVIDER=supabase` (never `local`)
- [ ] `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` set securely on server only
- [ ] `AI_PROVIDER=gemini` with `GEMINI_API_KEY` set server-side only (never `mock`)
- [ ] All 3 migrations applied (`202612140001`, `202612140002`, `202612140003`)
- [ ] `npm run verify:supabase` passes cleanly against the target database
- [ ] Limited real-data canary verified with 5–10 real transactions + Apple Shortcut revocation test before bulk Notion CSV migration
