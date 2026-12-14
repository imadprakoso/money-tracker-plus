# Notion CSV Migration Guide

Money Tracker+ imports CSV exports from Notion without altering your original file.

## Export from Notion

1. Open `Expense Record`, `Income Record`, and `Transfer Record` in Notion.
2. Click `•••` -> **Export** -> **Markdown & CSV** (include subpages off, current view/all properties).
3. Upload each `.csv` file on the **Import CSV** (`/import`) screen.

## Supported Column Auto-Detection

- **Expense Record CSV**: `Expense Record` (Title), `Date`, `Amount`, `Account`, `Expense Type` (Category), `Note`.
- **Income Record CSV**: `Income Name` (Title), `Date`, `Amount`, `Account`, `Income Type` (Category), `Notes`.
- **Transfer Record CSV**: `Transfer` (Title), `Date`, `Amount`, `From` (Source Account), `To` (Destination Account), `Notes`.

## Recommended Workflow

1. Run **Preview & Dry-Run** first to review valid rows, suspected duplicates, and any invalid rows.
2. If errors exist, click **Download Baris Error** to inspect problematic rows without touching the source CSV.
3. Click **Konfirmasi Import** once satisfied.
4. *(Tip for Money Tracker+ Notion history)*: Filter out company reimbursement rows (`CG ...`) or `Selisih` adjustments in a copy before importing if you want a clean personal-only ledger.
