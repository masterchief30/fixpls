-- Sub-issues (parent_id) and due dates.

ALTER TABLE public.items
  ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.items(id) ON DELETE SET NULL;

ALTER TABLE public.items
  ADD COLUMN IF NOT EXISTS due_date date;

CREATE INDEX IF NOT EXISTS idx_items_parent_id ON public.items(parent_id);

-- A parent must be another issue in the same workspace, and parents can't form a loop.
CREATE OR REPLACE FUNCTION public.check_item_parent()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'An issue cannot be its own parent';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.items WHERE id = NEW.parent_id AND workspace_id = NEW.workspace_id
  ) THEN
    RAISE EXCEPTION 'The parent issue must be in the same workspace';
  END IF;

  IF EXISTS (
    WITH RECURSIVE ancestors AS (
      SELECT id, parent_id FROM public.items WHERE id = NEW.parent_id
      UNION
      SELECT i.id, i.parent_id FROM public.items i JOIN ancestors a ON i.id = a.parent_id
    )
    SELECT 1 FROM ancestors WHERE id = NEW.id
  ) THEN
    RAISE EXCEPTION 'An issue cannot be a sub-issue of its own sub-issue';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_item_parent ON public.items;
CREATE TRIGGER trg_check_item_parent
  BEFORE INSERT OR UPDATE OF parent_id ON public.items
  FOR EACH ROW
  EXECUTE FUNCTION public.check_item_parent();

ALTER TABLE public.activity_log
  DROP CONSTRAINT IF EXISTS activity_log_action_type_check;

ALTER TABLE public.activity_log
  ADD CONSTRAINT activity_log_action_type_check
  CHECK (
    action_type IN (
      'created',
      'status_change',
      'category_change',
      'assignee_change',
      'title_change',
      'description_change',
      'owner_company_change',
      'reporter_update',
      'component_change',
      'priority_change',
      'parent_change',
      'due_date_change'
    )
  );
