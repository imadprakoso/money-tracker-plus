# Money Tracker+

Personal, mobile-first, ledger-based money tracker designed to replace rigid Notion templates while preserving speed of capture across Web, Natural Language, Receipt Photos, Apple Shortcuts, and Notion CSV Imports.

## Key Features & Principles

- **Integer Minor-Unit Ledger**: Money is stored strictly as integer minor units (`IDR` exponent `0`, e.g., `Rp 45.000` = `45000`), never floats.
- **Asia/Jakarta Boundaries**: Monthly reports and relative dates resolve in `Asia/Jakarta` (`UTC+07:00`).
- **Derived Account Balances**: Balances are calculated from `opening_balance_minor + posted ledger activity` (never independently editable).
- **Transfers Isolated from Cash Flow**: Transfers link source and destination accounts via `transfer_group_id` and never inflate income or expense reports (including credit-card bill payments).
- **Draft-First AI & Apple Shortcut**: Natural-language parsing, receipt OCR/extraction, and Apple Shortcut ingestion always create reviewable `draft` transactions that must be explicitly confirmed before affecting balances or reports.
- **Dual Runtime Adapter**: Runs out-of-the-box locally (`DATA_PROVIDER=local`, `AI_PROVIDER=mock`) and connects cleanly to Supabase Auth, PostgreSQL, RLS, Private Storage, Edge Functions, and Gemini server-side API when credentials are configured.

## Quick Start (Local Mode — Zero Credentials Required)

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000/login](http://localhost:3000/login) and sign in with the pre-seeded local account (`demo@moneytracker.local` / `DemoPass123!`), or register a new local user.

## Verification Commands

```bash
npm run lint
npm run typecheck
npm run test
npm run build
npm run test:e2e
```

## Documentation Index

- [Architecture Decision Record, ERD & Contracts](docs/ADR-001-architecture.md)
- [Local Setup & Environment Variables Guide](docs/local-setup.md)
- [Supabase Setup, Database, RLS & Edge Function Guide](docs/supabase-setup.md)
- [Apple Shortcut Manual Setup Guide](docs/apple-shortcut-guide.md)
- [AI Boundaries & Privacy](docs/ai-privacy.md)
- [Notion CSV Migration Guide](docs/notion-csv-migration.md)
- [Backup & Safe Export Guide](docs/backup-and-export.md)

## Known Limitations

- **Live Cloud Verification**: Live Supabase Auth, PostgreSQL RLS execution, Supabase Storage bucket downloads, Edge Function runtime, and live Gemini API calls require user-supplied credentials (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`) or a running Docker daemon for `supabase start`.
- **Single-Currency Ledger Aggregation**: Accounts support `IDR`, `USD`, `SGD`, and `JPY` integer minor units, while cross-currency FX conversion rates for mixed-currency net worth are reserved for Phase 2.
- **PWA Offline Queue**: The conservative service worker caches only static assets (never private financial APIs or receipts), so offline draft queuing via IndexedDB is planned for the next phase.

## Next-Phase Roadmap

1. Multi-month cash-flow trend charts & fixed vs. variable spending classifier.
2. Recurring subscription auto-reminder scheduler & payday-cycle dashboard cutoff switcher.
3. Receipt line-item split editor UI (splitting one receipt across multiple categories directly in `/add`).
4. Cross-account reconciliation wizard for `Selisih` adjustments & automated bank mutation CSV matching.
5. Encrypted IndexedDB offline draft outbox for zero-signal iPhone quick entry.
