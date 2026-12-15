-- Migration 202612150003: Fix categories RLS self-recursion by moving parent_id ownership check to SECURITY DEFINER trigger
-- Never alters prior migrations 202612140001..202612150002.

DROP POLICY IF EXISTS "categories_all_own" ON public.categories;
CREATE POLICY "categories_all_own" ON public.categories
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.guard_category_parent_ownership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL THEN
    IF NEW.parent_id = NEW.id THEN
      RAISE EXCEPTION 'INVALID_PARENT: Category cannot be its own parent';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.categories p
      WHERE p.id = NEW.parent_id AND p.owner_id = NEW.owner_id
    ) THEN
      RAISE EXCEPTION 'CROSS_OWNER_PARENT: Parent category not found or unauthorized';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_categories_parent_guard ON public.categories;
CREATE TRIGGER trg_categories_parent_guard
  BEFORE INSERT OR UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.guard_category_parent_ownership();
