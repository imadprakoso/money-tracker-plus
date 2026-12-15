-- Migration 202612150004: Remove self-referencing subqueries on transactions RLS policies
-- (Ownership and void-link invariants on reverses_transaction_id/reversal_transaction_id remain enforced
--  by SECURITY DEFINER trigger guard_posted_transaction_mutation without triggering 42P17 RLS recursion.)

DROP POLICY IF EXISTS "transactions_insert_own" ON public.transactions;
CREATE POLICY "transactions_insert_own" ON public.transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = account_id AND a.owner_id = (SELECT auth.uid()))
    AND (
      destination_account_id IS NULL
      OR EXISTS (SELECT 1 FROM public.accounts d WHERE d.id = destination_account_id AND d.owner_id = (SELECT auth.uid()))
    )
    AND (
      category_id IS NULL
      OR EXISTS (SELECT 1 FROM public.categories c WHERE c.id = category_id AND c.owner_id = (SELECT auth.uid()))
    )
    AND (
      receipt_id IS NULL
      OR EXISTS (SELECT 1 FROM public.receipt_uploads r WHERE r.id = receipt_id AND r.owner_id = (SELECT auth.uid()))
    )
  );

DROP POLICY IF EXISTS "transactions_update_own" ON public.transactions;
CREATE POLICY "transactions_update_own" ON public.transactions
  FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()) AND deleted_at IS NULL)
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = account_id AND a.owner_id = (SELECT auth.uid()))
    AND (
      destination_account_id IS NULL
      OR EXISTS (SELECT 1 FROM public.accounts d WHERE d.id = destination_account_id AND d.owner_id = (SELECT auth.uid()))
    )
    AND (
      category_id IS NULL
      OR EXISTS (SELECT 1 FROM public.categories c WHERE c.id = category_id AND c.owner_id = (SELECT auth.uid()))
    )
    AND (
      receipt_id IS NULL
      OR EXISTS (SELECT 1 FROM public.receipt_uploads r WHERE r.id = receipt_id AND r.owner_id = (SELECT auth.uid()))
    )
  );
