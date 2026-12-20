# AI Boundaries & Privacy Architecture

1. **Draft-Only Rule**: AI outputs (natural-language parsing, receipt image extraction, Apple Shortcut text/image parsing) ALWAYS become `status = 'draft'`. The system never posts a financial transaction automatically from AI output.
2. **Server-Only Adapters**: Both Gemini (`src/lib/ai/gemini-provider.ts`) and DeepSeek (`src/lib/ai/deepseek-provider.ts`) adapters execute strictly on the server. Provider endpoints, API keys, ciphertext, and raw request/response payloads never enter client bundles, logs, or audit metadata.
3. **Strict Zod Validation**: Responses from Gemini, DeepSeek, and local test providers are parsed against `AiTextParseResultSchema` and `AiReceiptExtractionSchema` (rejecting non-integer/negative amounts, malformed JSON, oversized payloads, or invalid date formats).
4. **No Hallucination**: Unreadable receipt fields (`merchant`, `total_minor`, `occurred_date`, `receipt_number`) must be returned as `null` and listed inside `unresolved_fields`.
5. **Encrypted Server-Side Keys**: User-managed provider API keys are encrypted server-side with AES-256-GCM (`AI_CONFIG_ENCRYPTION_KEY`) and are never returned after storage (only a masked last-4 hint is exposed). Deployment-level keys (such as optional `GEMINI_API_KEY`) also remain server-only.
6. **Provider-Scoped Data Flow & Model-Specific Capabilities**: Receipt image bytes are transmitted only to the explicitly selected provider/model during extraction:
   - **Gemini** (`gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.0-flash`): supports text and receipt extraction for JPEG, PNG, WebP, and PDF.
   - **DeepSeek Flash** (`deepseek-flash`): supports text and receipt-image extraction via base64 `image_url` data URLs. DeepSeek upstream supports GIF, but Money Tracker+ currently accepts `JPEG`, `PNG`, and `WebP` for DeepSeek receipt uploads (no Storage bucket migration in this phase).
   - **DeepSeek legacy models** (`deepseek-chat`, `deepseek-reasoner`): remain text-only (`receipt_vision: false`) and never receive receipt images.
   - **PDF handling**: PDF support is provider-dependent. While DeepSeek is active, PDF receipt uploads are rejected before contacting DeepSeek and without persisting a misleading extraction draft; users can upload an image or switch to Gemini.
7. **Receipt Retention Choices**: When uploading a receipt image, you choose whether to keep it privately in Storage, delete the file immediately after extraction (`delete_after_extraction`), or delete it automatically upon confirming the draft (`delete_after_confirm`).
