-- Linear-style priority: 0 = no priority, 1 = urgent, 2 = high, 3 = medium, 4 = low.

ALTER TABLE public.items
  ADD COLUMN IF NOT EXISTS priority smallint NOT NULL DEFAULT 0;

ALTER TABLE public.items
  DROP CONSTRAINT IF EXISTS items_priority_check;

ALTER TABLE public.items
  ADD CONSTRAINT items_priority_check CHECK (priority BETWEEN 0 AND 4);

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
      'priority_change'
    )
  );
