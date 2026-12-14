# Apple Shortcut Setup Guide

Because `.shortcut` binary files are signed by Apple and unreliable to hand-craft across iOS versions, follow these exact actions in the iOS **Shortcuts** app (takes ~2 minutes).

> **Security Rule**: Only store a revocable **Personal API Token** created in `/settings` (e.g. `mtp_live_...`). Never place your `SUPABASE_SERVICE_ROLE_KEY` or `GEMINI_API_KEY` inside an Apple Shortcut.

## Endpoint Contract

- **URL (Web App)**: `https://<your-domain-or-local-tunnel>/api/shortcut/ingest`
- **URL (Supabase Edge Function)**: `https://<project>.supabase.co/functions/v1/shortcut-ingest`
- **Method**: `POST`
- **Headers**:
  - `Authorization`: `Bearer <YOUR_PERSONAL_TOKEN>`
  - `Idempotency-Key`: *(Shortcut Action: Generate Random UUID / Text)*

## Variant A: Voice Dictation / Quick Text Shortcut

1. Add action: **Dictate Text** (or **Ask for Input** with Prompt *"Catat transaksi apa?"*).
2. Add action: **Get Contents of URL**:
   - **URL**: `https://<host>/api/shortcut/ingest`
   - **Method**: `POST`
   - **Headers**:
     - `Authorization`: `Bearer <YOUR_PERSONAL_TOKEN>`
     - `Idempotency-Key`: `<Shortcut Input / Random UUID>`
     - `Content-Type`: `application/json`
   - **Request Body (JSON)**:
     - `mode`: `"shortcut_voice"` (or `"shortcut_text"`)
     - `text`: `<Dictated Text>`
3. Add action: **Get Dictionary Value** for key `code` from Contents of URL.
4. Add action: **Show Notification** -> `"Money Tracker+: <code value>"`.

## Variant B: Camera / Share-Sheet Receipt Screenshot Shortcut

1. Enable **Show in Share Sheet** (Accept: Images) or add **Take Photo** / **Select Photos**.
2. Add action: **Get Contents of URL**:
   - **Method**: `POST`
   - **Headers**: `Authorization: Bearer <YOUR_PERSONAL_TOKEN>`, `Idempotency-Key: <Random UUID>`
   - **Request Body**: `Form`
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
