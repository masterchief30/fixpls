-- Project dependencies: blocker_project_id must complete before blocked_project_id.
-- Enforces same-workspace links and prevents self-dependencies and circular dependency chains.
-- Projects remain free to start, update status, or finish even while marked as blocked.

CREATE TABLE IF NOT EXISTS public.project_dependencies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  blocker_project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  blocked_project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK (blocker_project_id <> blocked_project_id),
  UNIQUE (blocker_project_id, blocked_project_id)
);

CREATE INDEX IF NOT EXISTS idx_project_dependencies_workspace_id
  ON public.project_dependencies(workspace_id);
CREATE INDEX IF NOT EXISTS idx_project_dependencies_blocker
  ON public.project_dependencies(blocker_project_id);
CREATE INDEX IF NOT EXISTS idx_project_dependencies_blocked
  ON public.project_dependencies(blocked_project_id);

CREATE OR REPLACE FUNCTION public.validate_project_dependency()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_creates_cycle boolean;
BEGIN
  IF NEW.blocker_project_id = NEW.blocked_project_id THEN
    RAISE EXCEPTION 'A project cannot depend on itself';
  END IF;

  -- Serialize cycle checks per workspace so concurrent inserts cannot close a cycle.
  PERFORM pg_advisory_xact_lock(hashtext('project_dependencies'), hashtext(NEW.workspace_id::text));

  IF (
    SELECT COUNT(*)
    FROM public.projects
    WHERE id IN (NEW.blocker_project_id, NEW.blocked_project_id)
      AND workspace_id = NEW.workspace_id
  ) <> 2 THEN
    RAISE EXCEPTION 'Both projects must be in the same workspace';
  END IF;

  WITH RECURSIVE downstream(project_id) AS (
    SELECT NEW.blocked_project_id
    UNION
    SELECT pd.blocked_project_id
    FROM public.project_dependencies pd
    JOIN downstream d ON pd.blocker_project_id = d.project_id
    WHERE pd.workspace_id = NEW.workspace_id
      AND (TG_OP <> 'UPDATE' OR pd.id <> OLD.id)
  )
  SELECT EXISTS (
    SELECT 1 FROM downstream WHERE project_id = NEW.blocker_project_id
  ) INTO v_creates_cycle;

  IF v_creates_cycle THEN
    RAISE EXCEPTION 'This dependency would create a circular dependency between projects';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_project_dependency ON public.project_dependencies;
CREATE TRIGGER trg_validate_project_dependency
  BEFORE INSERT OR UPDATE ON public.project_dependencies
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_project_dependency();

ALTER TABLE public.project_dependencies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Project dependencies viewable by workspace members" ON public.project_dependencies;
CREATE POLICY "Project dependencies viewable by workspace members"
  ON public.project_dependencies FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Project dependencies addable by workspace members" ON public.project_dependencies;
CREATE POLICY "Project dependencies addable by workspace members"
  ON public.project_dependencies FOR INSERT
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Project dependencies removable by workspace members" ON public.project_dependencies;
CREATE POLICY "Project dependencies removable by workspace members"
  ON public.project_dependencies FOR DELETE
  USING (public.is_workspace_member(workspace_id));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'project_dependencies'
    )
  THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.project_dependencies;
  END IF;
END;
$$;
