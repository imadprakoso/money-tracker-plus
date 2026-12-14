# ADR-001: Money Tracker+ Architecture, Schema & Contracts

## Architectural Decisions

1. **Next.js App Router + TypeScript + Domain Module Separation**: Pure financial domain logic (`src/domain/`) is decoupled from persistence (`src/lib/data/`) and AI providers (`src/lib/ai/`).
2. **Repository Abstraction (`LedgerRepository`)**: Supports `SupabaseLedgerRepository` for production PostgreSQL/Storage/Auth and `LocalLedgerRepository` for zero-dependency local dev and hermetic tests. Both enforce `owner_id` isolation on every read/write.
3. **Integer Minor Units**: `amount_minor` is `bigint` in PostgreSQL and `number` (`Number.isSafeInteger`) in TypeScript. Default `IDR` (`0` decimals).
4. **Canonical Draft-First Ingestion**: Every external/AI input creates `status = 'draft'`. Only `status = 'posted' AND is_expected = false AND deleted_at IS NULL` mutates derived account balances and posted reports.

## Entity Relationship Diagram (ERD)

```mermaid
erDiagram
  profiles ||--o{ accounts : owns
  profiles ||--o{ categories : owns
  profiles ||--o{ transactions : owns
  profiles ||--o{ budgets : owns
  profiles ||--o{ recurring_rules : owns
  profiles ||--o{ savings_goals : owns
  profiles ||--o{ receipt_uploads : owns
  profiles ||--o{ personal_api_tokens : owns
  accounts ||--o{ transactions : "source (account_id)"
  accounts ||--o{ transactions : "destination (transfer)"
  categories ||--o{ transactions : categorizes
  transactions ||--o{ transaction_splits : splits
  transactions ||--o{ transaction_tags : tagged
  tags ||--o{ transaction_tags : labels
  receipt_uploads ||--o| transactions : attaches
```

## Transaction State Model

- `draft` -> created by Manual Draft, NLP AI, Receipt Scan, or Apple Shortcut. Excluded from account balances and financial reports.
- `posted` -> confirmed by user (or manual immediate post). Included in balances and reports (unless `is_expected = true`).
- Soft-deleted (`deleted_at IS NOT NULL`) -> preserved for audit trail, excluded from balances and reports.

## Core API & Endpoint Contracts

- `GET /api/dashboard?month=YYYY-MM` -> Derived active total balance, account balances, monthly income/expense/net cash flow, comparison vs previous month, spending by category, budgets, savings goals, pending drafts.
- `POST /api/transactions` / `PATCH /api/transactions/[id]` / `DELETE /api/transactions/[id]`
- `POST /api/ai/parse-text` -> `{ text }` -> returns structured `AiTextParseResult` + duplicate warning (never auto-posts).
- `POST /api/receipts/upload` -> multipart `{ file, retention_policy, hint }` -> validates MIME/magic bytes/<=5MB, stores in private storage (unless `delete_after_extraction`), returns extracted fields + draft transaction ID.
- `POST /api/shortcut/ingest` -> `Authorization: Bearer <token>`, `Idempotency-Key: <uuid>` -> returns `{ code: "draft_created" | "duplicate_suspected" | "missing_information" | "authentication_failed" | "file_too_large" | "rate_limited" | "extraction_failed", ... }`.
