-- Additive migration: Global Search (Postgres FTS + pg_trgm)
-- Safe, backward-compatible, strictly RLS-enforced via SECURITY INVOKER.
-- DO NOT apply to Production without explicit owner confirmation.

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (
    to_tsvector(
      'simple',
      coalesce(merchant, '') || ' ' ||
      coalesce(notes, '') || ' ' ||
      coalesce(description, '') || ' ' ||
      coalesce(category_name_snapshot, '')
    )
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_transactions_search_vector
  ON public.transactions USING gin (search_vector);

CREATE INDEX IF NOT EXISTS idx_transactions_merchant_trgm
  ON public.transactions USING gin (merchant extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_transactions_description_trgm
  ON public.transactions USING gin (description extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_accounts_name_trgm
  ON public.accounts USING gin (name extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_categories_name_trgm
  ON public.categories USING gin (name extensions.gin_trgm_ops);

CREATE OR REPLACE FUNCTION public.global_search_ledger(
  p_query text,
  p_amount_minor bigint DEFAULT NULL,
  p_limit integer DEFAULT 8
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
AS $$
DECLARE
  v_owner uuid := auth.uid();
  v_query text := btrim(coalesce(p_query, ''));
  v_limit integer := least(greatest(coalesce(p_limit, 8), 1), 20);
  v_tsq tsquery;
  v_transactions jsonb;
  v_accounts jsonb;
  v_categories jsonb;
BEGIN
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED';
  END IF;

  IF char_length(v_query) < 1 OR char_length(v_query) > 100 THEN
    RAISE EXCEPTION 'INVALID_SEARCH_QUERY';
  END IF;

  v_tsq := plainto_tsquery('simple', v_query);

  SELECT coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_transactions
  FROM (
    SELECT
      tx.id,
      tx.occurred_at,
      tx.local_date,
      tx.type,
      tx.status,
      tx.amount_minor,
      tx.currency,
      tx.merchant,
      tx.description,
      tx.category_name_snapshot,
      acc.name AS account_name,
      tx.notes,
      round(
        (
          CASE WHEN p_amount_minor IS NOT NULL AND tx.amount_minor = p_amount_minor THEN 2.0 ELSE 0.0 END
          + coalesce(ts_rank(tx.search_vector, v_tsq), 0.0)
          + greatest(
              coalesce(similarity(lower(coalesce(tx.merchant, '')), lower(v_query)), 0.0),
              coalesce(word_similarity(lower(v_query), lower(coalesce(tx.merchant, ''))), 0.0),
              coalesce(similarity(lower(coalesce(tx.description, '')), lower(v_query)), 0.0) * 0.9,
              coalesce(word_similarity(lower(v_query), lower(coalesce(tx.description, ''))), 0.0) * 0.9,
              coalesce(word_similarity(lower(v_query), lower(coalesce(tx.notes, ''))), 0.0) * 0.75
            )
        )::numeric,
        4
      ) AS rank
    FROM public.transactions tx
    LEFT JOIN public.accounts acc
      ON acc.id = tx.account_id
     AND acc.owner_id = v_owner
    WHERE tx.owner_id = v_owner
      AND tx.deleted_at IS NULL
      AND (
        (p_amount_minor IS NOT NULL AND tx.amount_minor = p_amount_minor)
        OR tx.search_vector @@ v_tsq
        OR lower(coalesce(tx.merchant, '')) LIKE '%' || lower(v_query) || '%'
        OR lower(coalesce(tx.description, '')) LIKE '%' || lower(v_query) || '%'
        OR lower(coalesce(tx.notes, '')) LIKE '%' || lower(v_query) || '%'
        OR similarity(lower(coalesce(tx.merchant, '')), lower(v_query)) >= 0.35
        OR word_similarity(lower(v_query), lower(coalesce(tx.merchant, ''))) >= 0.45
        OR similarity(lower(coalesce(tx.description, '')), lower(v_query)) >= 0.35
        OR word_similarity(lower(v_query), lower(coalesce(tx.description, ''))) >= 0.45
      )
    ORDER BY rank DESC, tx.local_date DESC, tx.occurred_at DESC
    LIMIT v_limit
  ) t;

  SELECT coalesce(jsonb_agg(row_to_json(a)), '[]'::jsonb)
  INTO v_accounts
  FROM (
    SELECT
      acc.id,
      acc.name,
      acc.type,
      acc.currency,
      acc.institution,
      round(
        greatest(
          CASE WHEN lower(acc.name) LIKE '%' || lower(v_query) || '%' THEN 0.95 ELSE 0.0 END,
          CASE WHEN lower(coalesce(acc.institution, '')) LIKE '%' || lower(v_query) || '%' THEN 0.85 ELSE 0.0 END,
          coalesce(similarity(lower(acc.name), lower(v_query)), 0.0),
          coalesce(word_similarity(lower(v_query), lower(acc.name)), 0.0),
          coalesce(word_similarity(lower(v_query), lower(coalesce(acc.institution, ''))), 0.0) * 0.9
        )::numeric,
        4
      ) AS rank
    FROM public.accounts acc
    WHERE acc.owner_id = v_owner
      AND acc.is_archived = false
      AND (
        lower(acc.name) LIKE '%' || lower(v_query) || '%'
        OR lower(coalesce(acc.institution, '')) LIKE '%' || lower(v_query) || '%'
        OR similarity(lower(acc.name), lower(v_query)) >= 0.35
        OR word_similarity(lower(v_query), lower(acc.name)) >= 0.45
        OR word_similarity(lower(v_query), lower(coalesce(acc.institution, ''))) >= 0.45
      )
    ORDER BY rank DESC, acc.name ASC
    LIMIT v_limit
  ) a;

  SELECT coalesce(jsonb_agg(row_to_json(c)), '[]'::jsonb)
  INTO v_categories
  FROM (
    SELECT
      cat.id,
      cat.name,
      cat.kind,
      round(
        greatest(
          CASE WHEN lower(cat.name) LIKE '%' || lower(v_query) || '%' THEN 0.95 ELSE 0.0 END,
          coalesce(similarity(lower(cat.name), lower(v_query)), 0.0),
          coalesce(word_similarity(lower(v_query), lower(cat.name)), 0.0)
        )::numeric,
        4
      ) AS rank
    FROM public.categories cat
    WHERE cat.owner_id = v_owner
      AND cat.is_archived = false
      AND (
        lower(cat.name) LIKE '%' || lower(v_query) || '%'
        OR similarity(lower(cat.name), lower(v_query)) >= 0.35
        OR word_similarity(lower(v_query), lower(cat.name)) >= 0.45
      )
    ORDER BY rank DESC, cat.name ASC
    LIMIT v_limit
  ) c;

  RETURN jsonb_build_object(
    'transactions', v_transactions,
    'accounts', v_accounts,
    'categories', v_categories
  );
END;
$$;

REVOKE ALL ON FUNCTION public.global_search_ledger(text, bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.global_search_ledger(text, bigint, integer) TO authenticated;
