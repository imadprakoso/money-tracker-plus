# Backup & Safe Export Guide

## Exporting Filtered Transactions

1. Open **Riwayat** (`/transactions`) and apply any date range, account, category, status, or search filter.
2. Click **Export CSV** (`/api/export/csv`).

## CSV Formula-Injection Protection

Every exported cell is processed through `sanitizeCsvCell()` (`src/domain/csv.ts`). Any value beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` is prefixed with a single quote (`'`) so Excel, Numbers, and Google Sheets treat it strictly as plain text.

## Database Backups

- **Local Dev Mode**: Back up `.local-data/store.json` and `.local-data/receipts/`.
- **Supabase Mode**: Use `pg_dump` or Supabase automated daily backups alongside monthly CSV exports.
