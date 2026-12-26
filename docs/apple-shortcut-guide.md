# Apple Shortcut Setup Guide

## Official Distribution — Money Tracker+ Public v1.1

- **Version**: `v1.1`
- **Release Date**: December 25, 2026
- **Download URL**: https://www.icloud.com/shortcuts/c492ec6c5026449b941ffbdbab3e2852
- **Compatibility**: Requires a compatible Apple device with the Apple Shortcuts app. This integration is independent and not endorsed or certified by Apple.

> **Security Rule**: Only store a revocable **Personal API Token** created in **Settings → Integrations & AI → Apple Shortcuts** (`/settings`). Never place `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, or real user tokens in shared Shortcuts, docs, or examples.

### Verified Capabilities

- Manual expense and income recording
- Dynamic transfers between accounts
- Automatic account synchronization
- Automatic category synchronization
- Clean, readable account and category names
- Receipt scanning using the camera
- Receipt upload from the photo gallery
- Apple Share Sheet integration
- Personal API Token authentication
- Support for different Money Tracker+ users
- Transaction submission to Review Drafts

Accounts and categories are retrieved dynamically when the relevant workflow runs. Users do not need to manually edit the Shortcut when adding accounts or categories.

### Installation Guide

1. Sign in to Money Tracker+.
2. Generate or obtain a Personal API Token from **Settings → Integrations & AI → Apple Shortcuts**.
3. Download **Money Tracker+ Public v1.1**: https://www.icloud.com/shortcuts/c492ec6c5026449b941ffbdbab3e2852.
4. Open the Shortcut in Apple Shortcuts.
5. Enter the Personal API Token (without the `Bearer ` prefix) during setup, if the imported Shortcut provides that setup question.
6. Complete installation.
7. Run the Shortcut, complete any required Apple permissions, and run a test transaction.
8. Review the submitted transaction in Money Tracker+ **Summary → Review drafts**.

### Release Notes — v1.1 (December 25, 2026)

**Dynamic Accounts, Categories & Transfers**

- Added dynamic account selection.
- Added dynamic income and expense category selection.
- Added dynamic transfers between distinct accounts.
- Improved account and category display labels.
- Preserved camera, gallery, and Share Sheet workflows.
- Verified multi-user authentication.
- Sanitized the public distribution master.

---

## Advanced / Developer API Reference

### Dynamic Options Endpoint (v1.1+)

- **URL**: `https://<your-domain-or-local-tunnel>/api/shortcut/options`
- **Method**: `GET`
- **Headers**:
  - `Authorization`: `Bearer <YOUR_PERSONAL_TOKEN>`
- Returns the authenticated user's active currency book (`code`, `minor_unit_exponent`), eligible active `accounts` (`id`, `name`, `type`), and active `categories.expense` / `categories.income` (`id`, `name`).

### Ingestion Endpoint

- **URL (Web App)**: `https://<your-domain-or-local-tunnel>/api/shortcut/ingest`
- **URL (Supabase Edge Function)**: `https://<project>.supabase.co/functions/v1/shortcut-ingest`
- **Method**: `POST`
- **Headers**:
  - `Authorization`: `Bearer <YOUR_PERSONAL_TOKEN>`
  - `Idempotency-Key`: *(Shortcut Action: Generate Random UUID / Text)*

### Variant A: Voice Dictation / Quick Text / Structured Form

- **Request Body (JSON)**:
  - Structured expense/income (v1.1 preferred ID-based):
    `{ "mode": "shortcut_form", "type": "expense", "amount_minor": 45000, "account_id": "<id>", "category_id": "<id>", "text": "Lunch" }`
  - Structured transfer (distinct same-currency destination, no `category_id`):
    `{ "mode": "shortcut_form", "type": "transfer", "amount_minor": 100000, "account_id": "<source_id>", "destination_account_id": "<dest_id>", "text": "Top up" }`
  - Legacy voice/text (v1.0 compatible):
    `{ "mode": "shortcut_voice", "text": "Kopi 25 ribu pakai BCA" }`

### Variant B: Camera / Share-Sheet Receipt Screenshot

1. Enable **Show in Share Sheet** (Accept: Images) or add **Take Photo** / **Select Photos**.
2. Add action: **Get Contents of URL**:
   - **Method**: `POST`
   - **Headers**: `Authorization: Bearer <YOUR_PERSONAL_TOKEN>`, `Idempotency-Key: <Random UUID>`
   - **Request Body**: `Form` (omit manual `Content-Type` header)
     - `file` *(File)*: `<Shortcut Input / Photo>`
     - `mode` *(Text)*: `shortcut_image`
     - `text` *(Text, optional)*: `Struk iPhone`
3. Check returned `code`:
   - `draft_created` -> Draft ready to confirm in Money Tracker+
   - `duplicate_suspected` -> Draft saved with duplicate warning
   - `missing_information` -> Missing amount or account
   - `authentication_failed` -> Token invalid or revoked
   - `file_too_large` -> File exceeds 5 MB
   - `extraction_failed` -> Image could not be read
