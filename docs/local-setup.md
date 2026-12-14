# Local Setup & Environment Variables Guide

## 1. Local Development (No Docker / Cloud Required)

```bash
npm install
cp .env.example .env.local
npm run dev
```

Default `.env.local` values when running locally:

- `DATA_PROVIDER=local` — Persists structured JSON atomically to `.local-data/store.json` and private receipts to `.local-data/receipts/<owner_id>/`.
- `AI_PROVIDER=mock` — Runs the deterministic Indonesian NLP and mock receipt parser cleanly offline.

Pre-seeded demo credentials in Local Dev Mode:
- Email: `demo@moneytracker.local`
- Password: `DemoPass123!`

## 2. Environment Variable Reference

| Variable | Scope | Purpose |
|---|---|---|
| `DATA_PROVIDER` | Server | `local` or `supabase` |
| `AI_PROVIDER` | Server | `mock` or `gemini` |
| `NEXT_PUBLIC_SUPABASE_URL` | Client + Server | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client + Server | Supabase public anon key (safe for browser with RLS enabled) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Privileged key used only for server-side token verification / Edge Functions |
| `GEMINI_API_KEY` | **Server-only** | Google AI Studio / Gemini API key (never prefix with `NEXT_PUBLIC_`) |
| `GEMINI_MODEL` | Server | Defaults to `gemini-2.5-flash` |
| `LOCAL_SESSION_SECRET` | Server | HMAC secret for signing local `httpOnly` session cookies |
| `LOCAL_DATA_DIR` | Server | Optional directory override for local store & receipts |
