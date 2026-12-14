# AI Boundaries & Privacy Architecture

1. **Draft-Only Rule**: AI outputs (natural-language parsing, receipt image extraction, Apple Shortcut text/image parsing) ALWAYS become `status = 'draft'`. The system never posts a financial transaction automatically from AI output.
2. **Strict Zod Validation**: Responses from `GeminiAiProvider` and `MockAiProvider` are parsed against `AiTextParseResultSchema` and `AiReceiptExtractionSchema` (rejecting non-integer/negative amounts or invalid date formats).
3. **No Hallucination**: Unreadable receipt fields (`merchant`, `total_minor`, `occurred_date`, `receipt_number`) must be returned as `null` and listed inside `unresolved_fields`.
4. **Server-Side Keys Only**: `GEMINI_API_KEY` is read exclusively on the server (`src/lib/ai/gemini-provider.ts` or Edge Function environment), never exposed in client bundles or logs.
5. **Receipt Retention Choices**: When uploading a receipt image, you choose whether to keep it privately in Storage, delete the file immediately after extraction (`delete_after_extraction`), or delete it automatically upon confirming the draft (`delete_after_confirm`).
