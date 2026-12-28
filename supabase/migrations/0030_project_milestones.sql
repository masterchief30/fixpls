-- Progress is derived from issue statuses. Moving an issue clears its old milestone.
ALTER TABLE public.projects ADD CONSTRAINT projects_id_workspace_key UNIQUE (id, workspace_id);

CREATE TABLE public.milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  description text NOT NULL DEFAULT '',
  target_date date NOT NULL,
  FOREIGN KEY (project_id, workspace_id) REFERENCES public.projects(id, workspace_id) ON DELETE CASCADE,
  UNIQUE (id, project_id)
);
CREATE INDEX milestones_workspace_project ON public.milestones(workspace_id, project_id);
ALTER TABLE public.milestones ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Workspace members manage milestones" ON public.milestones
  FOR ALL USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));

ALTER TABLE public.items
  ADD COLUMN milestone_id uuid,
  ADD CHECK (milestone_id IS NULL OR project_id IS NOT NULL),
  ADD FOREIGN KEY (milestone_id, project_id) REFERENCES public.milestones(id, project_id)
    ON DELETE SET NULL (milestone_id);
CREATE INDEX items_milestone_id ON public.items(milestone_id);

CREATE FUNCTION public.clear_previous_milestone() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.project_id IS DISTINCT FROM OLD.project_id AND NEW.milestone_id = OLD.milestone_id THEN
    NEW.milestone_id := NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER clear_previous_milestone BEFORE UPDATE OF project_id ON public.items
  FOR EACH ROW EXECUTE FUNCTION public.clear_previous_milestone();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.milestones;
  END IF;
END;
$$;
