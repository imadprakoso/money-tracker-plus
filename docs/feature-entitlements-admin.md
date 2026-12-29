# Feature Entitlements — Owner Administration Runbook

DuitPlus uses a **default-deny**, server-controlled account entitlement table (`public.user_feature_entitlements`) to restrict features that incur external API usage (currently `ai_receipt_scan`).

- **Default access:** DENIED for all existing and newly registered accounts.
- **User privileges:** Authenticated users may only `SELECT` their own entitlement rows via RLS. They cannot `INSERT`, `UPDATE`, or `DELETE` any entitlement row.
- **API keys:** Revoking `ai_receipt_scan` blocks AI extraction and AI config mutations with HTTP `403` (`feature_not_enabled`), without deleting the user's saved encrypted Gemini/DeepSeek credentials.
- **Manual features:** All manual transaction entry, Quick Capture (expense/income/transfer), Apple Shortcut manual ingestion, reporting, and historical receipt management remain available regardless of entitlement.

Run the queries below in the **Supabase Dashboard → SQL Editor** (requires project admin / privileged role).

---

## 1. Identify a User by Supabase Auth UUID

```sql
SELECT id, email, created_at, email_confirmed_at
FROM auth.users
WHERE email = 'user@example.com';
```

Copy the exact `id` (UUID). Never grant access by guessing an ID or using hardcoded email addresses in application code.

---

## 2. Grant `ai_receipt_scan` Access

Replace `<USER_UUID>` with the verified UUID from step 1:

```sql
INSERT INTO public.user_feature_entitlements (user_id, feature_key, enabled, granted_at, updated_at)
VALUES ('<USER_UUID>', 'ai_receipt_scan', true, now(), now())
ON CONFLICT (user_id, feature_key)
DO UPDATE SET
  enabled = true,
  granted_at = COALESCE(public.user_feature_entitlements.granted_at, now()),
  updated_at = now();
```

---

## 3. Revoke `ai_receipt_scan` Access

This immediately disables AI Receipt Scan and AI configuration writes on the backend (including Apple Shortcut `mode=shortcut_image`) without deleting saved API keys or historical receipts:

```sql
UPDATE public.user_feature_entitlements
SET enabled = false,
    updated_at = now()
WHERE user_id = '<USER_UUID>'
  AND feature_key = 'ai_receipt_scan';
```

---

## 4. Verify Effective Entitlement

For a single user:

```sql
SELECT user_id, feature_key, enabled, granted_at, updated_at
FROM public.user_feature_entitlements
WHERE user_id = '<USER_UUID>';
```

To list all currently enabled accounts:

```sql
SELECT e.user_id, u.email, e.feature_key, e.enabled, e.granted_at, e.updated_at
FROM public.user_feature_entitlements e
JOIN auth.users u ON u.id = e.user_id
WHERE e.enabled = true
ORDER BY e.granted_at DESC;
```
