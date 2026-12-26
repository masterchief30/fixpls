-- Projects, documents and initiatives.
--   * A project groups issues towards an outcome. An issue is in at most one project.
--     Its contributors are the people assigned to its issues, plus anyone added by hand.
--   * A document is a Markdown page for planning, in a project, in an initiative, or on its own.
--   * An initiative tracks work at a higher level: it links any number of projects and issues.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) > 0),
  -- One line shown in lists; the description is the full Markdown overview.
  summary text,
  description text,
  status text NOT NULL DEFAULT 'backlog'
    CHECK (status IN ('backlog', 'planned', 'in_progress', 'paused', 'completed', 'canceled')),
  lead_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  start_date date,
  target_date date,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_projects_workspace_id ON public.projects(workspace_id);

-- Deleting a project keeps its issues.
ALTER TABLE public.items
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_items_project_id ON public.items(project_id);

-- Contributors added by hand. The people assigned to the project's issues are contributors too;
-- the app works those out from the issues, so they aren't stored. Leaving the workspace removes the row.
CREATE TABLE IF NOT EXISTS public.project_contributors (
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (project_id, user_id),
  FOREIGN KEY (workspace_id, user_id) REFERENCES public.workspace_members(workspace_id, user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_project_contributors_member ON public.project_contributors(workspace_id, user_id);

CREATE TABLE IF NOT EXISTS public.initiatives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) > 0),
  summary text,
  description text,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'completed')),
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  target_date date,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_initiatives_workspace_id ON public.initiatives(workspace_id);

CREATE TABLE IF NOT EXISTS public.initiative_projects (
  initiative_id uuid NOT NULL REFERENCES public.initiatives(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (initiative_id, project_id)
);

CREATE INDEX IF NOT EXISTS idx_initiative_projects_project_id ON public.initiative_projects(project_id);
CREATE INDEX IF NOT EXISTS idx_initiative_projects_workspace_id ON public.initiative_projects(workspace_id);

CREATE TABLE IF NOT EXISTS public.initiative_items (
  initiative_id uuid NOT NULL REFERENCES public.initiatives(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (initiative_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_initiative_items_item_id ON public.initiative_items(item_id);
CREATE INDEX IF NOT EXISTS idx_initiative_items_workspace_id ON public.initiative_items(workspace_id);

-- Deleting a project or an initiative keeps its documents in the workspace.
CREATE TABLE IF NOT EXISTS public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  initiative_id uuid REFERENCES public.initiatives(id) ON DELETE SET NULL,
  title text NOT NULL DEFAULT 'Untitled',
  content text NOT NULL DEFAULT '',
  -- Goes up by one each time the content is saved. A save names the version it started from, so
  -- two people editing at once can't silently overwrite each other.
  version integer NOT NULL DEFAULT 1,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK (project_id IS NULL OR initiative_id IS NULL)
);

CREATE INDEX IF NOT EXISTS idx_documents_workspace_id ON public.documents(workspace_id);
CREATE INDEX IF NOT EXISTS idx_documents_project_id ON public.documents(project_id);
CREATE INDEX IF NOT EXISTS idx_documents_initiative_id ON public.documents(initiative_id);

-- ---------------------------------------------------------------------------
-- Everything that's linked is in the same workspace
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.check_item_project()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.project_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.projects WHERE id = NEW.project_id AND workspace_id = NEW.workspace_id
  ) THEN
    RAISE EXCEPTION 'The project must be in the same workspace as the issue';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_item_project ON public.items;
CREATE TRIGGER trg_check_item_project
  BEFORE INSERT OR UPDATE OF project_id, workspace_id ON public.items
  FOR EACH ROW
  EXECUTE FUNCTION public.check_item_project();

CREATE OR REPLACE FUNCTION public.check_document_place()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.project_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.projects WHERE id = NEW.project_id AND workspace_id = NEW.workspace_id
  ) THEN
    RAISE EXCEPTION 'The project must be in the same workspace as the document';
  END IF;
  IF NEW.initiative_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.initiatives WHERE id = NEW.initiative_id AND workspace_id = NEW.workspace_id
  ) THEN
    RAISE EXCEPTION 'The initiative must be in the same workspace as the document';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_document_place ON public.documents;
CREATE TRIGGER trg_check_document_place
  BEFORE INSERT OR UPDATE OF project_id, initiative_id, workspace_id ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.check_document_place();

CREATE OR REPLACE FUNCTION public.set_workspace_from_project()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  SELECT workspace_id INTO NEW.workspace_id FROM public.projects WHERE id = NEW.project_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_project_contributors_workspace ON public.project_contributors;
CREATE TRIGGER trg_project_contributors_workspace
  BEFORE INSERT ON public.project_contributors
  FOR EACH ROW
  EXECUTE FUNCTION public.set_workspace_from_project();

-- Links take the initiative's workspace, whatever the client sent.
CREATE OR REPLACE FUNCTION public.check_initiative_link()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_same boolean;
BEGIN
  SELECT workspace_id INTO NEW.workspace_id FROM public.initiatives WHERE id = NEW.initiative_id;
  IF TG_TABLE_NAME = 'initiative_projects' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.projects WHERE id = NEW.project_id AND workspace_id = NEW.workspace_id
    ) INTO v_same;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.items WHERE id = NEW.item_id AND workspace_id = NEW.workspace_id
    ) INTO v_same;
  END IF;
  IF NOT v_same THEN
    RAISE EXCEPTION 'An initiative can only link projects and issues in its own workspace';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_initiative_project ON public.initiative_projects;
CREATE TRIGGER trg_check_initiative_project
  BEFORE INSERT ON public.initiative_projects
  FOR EACH ROW
  EXECUTE FUNCTION public.check_initiative_link();

DROP TRIGGER IF EXISTS trg_check_initiative_item ON public.initiative_items;
CREATE TRIGGER trg_check_initiative_item
  BEFORE INSERT ON public.initiative_items
  FOR EACH ROW
  EXECUTE FUNCTION public.check_initiative_link();

-- These can't move to another workspace, and nobody can take over who created them.
CREATE OR REPLACE FUNCTION public.protect_planning_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.id := OLD.id;
  NEW.workspace_id := OLD.workspace_id;
  NEW.created_at := OLD.created_at;
  -- Deleting an account clears the column.
  IF NEW.created_by IS NOT NULL THEN
    NEW.created_by := OLD.created_by;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['projects', 'initiatives', 'documents'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_a_protect_planning_update ON public.%I', v_table);
    EXECUTE format(
      'CREATE TRIGGER trg_a_protect_planning_update BEFORE UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.protect_planning_update()',
      v_table
    );
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- Access: members read and write. Admins delete projects and initiatives, like issues;
-- documents can also be deleted by whoever created them.
-- ---------------------------------------------------------------------------

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.initiatives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.initiative_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.initiative_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_contributors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Project contributors viewable by workspace members" ON public.project_contributors;
CREATE POLICY "Project contributors viewable by workspace members"
  ON public.project_contributors FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Project contributors addable by workspace members" ON public.project_contributors;
CREATE POLICY "Project contributors addable by workspace members"
  ON public.project_contributors FOR INSERT
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Project contributors removable by workspace members" ON public.project_contributors;
CREATE POLICY "Project contributors removable by workspace members"
  ON public.project_contributors FOR DELETE
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Projects viewable by workspace members" ON public.projects;
CREATE POLICY "Projects viewable by workspace members"
  ON public.projects FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Projects addable by workspace members" ON public.projects;
CREATE POLICY "Projects addable by workspace members"
  ON public.projects FOR INSERT
  WITH CHECK (created_by = auth.uid() AND public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Projects editable by workspace members" ON public.projects;
CREATE POLICY "Projects editable by workspace members"
  ON public.projects FOR UPDATE
  USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Projects deletable by admins" ON public.projects;
CREATE POLICY "Projects deletable by admins"
  ON public.projects FOR DELETE
  USING (public.is_workspace_admin(workspace_id));

DROP POLICY IF EXISTS "Initiatives viewable by workspace members" ON public.initiatives;
CREATE POLICY "Initiatives viewable by workspace members"
  ON public.initiatives FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Initiatives addable by workspace members" ON public.initiatives;
CREATE POLICY "Initiatives addable by workspace members"
  ON public.initiatives FOR INSERT
  WITH CHECK (created_by = auth.uid() AND public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Initiatives editable by workspace members" ON public.initiatives;
CREATE POLICY "Initiatives editable by workspace members"
  ON public.initiatives FOR UPDATE
  USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Initiatives deletable by admins" ON public.initiatives;
CREATE POLICY "Initiatives deletable by admins"
  ON public.initiatives FOR DELETE
  USING (public.is_workspace_admin(workspace_id));

DROP POLICY IF EXISTS "Documents viewable by workspace members" ON public.documents;
CREATE POLICY "Documents viewable by workspace members"
  ON public.documents FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Documents addable by workspace members" ON public.documents;
CREATE POLICY "Documents addable by workspace members"
  ON public.documents FOR INSERT
  WITH CHECK (created_by = auth.uid() AND public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Documents editable by workspace members" ON public.documents;
CREATE POLICY "Documents editable by workspace members"
  ON public.documents FOR UPDATE
  USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Documents deletable by creator or admin" ON public.documents;
CREATE POLICY "Documents deletable by creator or admin"
  ON public.documents FOR DELETE
  USING (
    public.is_workspace_admin(workspace_id)
    OR (created_by = auth.uid() AND public.is_workspace_member(workspace_id))
  );

DROP POLICY IF EXISTS "Initiative projects viewable by workspace members" ON public.initiative_projects;
CREATE POLICY "Initiative projects viewable by workspace members"
  ON public.initiative_projects FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Initiative projects addable by workspace members" ON public.initiative_projects;
CREATE POLICY "Initiative projects addable by workspace members"
  ON public.initiative_projects FOR INSERT
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Initiative projects removable by workspace members" ON public.initiative_projects;
CREATE POLICY "Initiative projects removable by workspace members"
  ON public.initiative_projects FOR DELETE
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Initiative issues viewable by workspace members" ON public.initiative_items;
CREATE POLICY "Initiative issues viewable by workspace members"
  ON public.initiative_items FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Initiative issues addable by workspace members" ON public.initiative_items;
CREATE POLICY "Initiative issues addable by workspace members"
  ON public.initiative_items FOR INSERT
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Initiative issues removable by workspace members" ON public.initiative_items;
CREATE POLICY "Initiative issues removable by workspace members"
  ON public.initiative_items FOR DELETE
  USING (public.is_workspace_member(workspace_id));

-- Former members also stay visible where they led or wrote something here (see migration 0020).
CREATE OR REPLACE FUNCTION public.can_see_profile(p_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_profile_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.workspace_members mine
      WHERE mine.user_id = auth.uid()
        AND (
          EXISTS (
            SELECT 1 FROM public.workspace_members theirs
            WHERE theirs.workspace_id = mine.workspace_id AND theirs.user_id = p_profile_id
          )
          OR EXISTS (
            SELECT 1 FROM public.items i
            WHERE i.workspace_id = mine.workspace_id
              AND (i.created_by = p_profile_id OR i.assignee_id = p_profile_id)
          )
          OR EXISTS (
            SELECT 1 FROM public.comments c
            JOIN public.items i ON i.id = c.item_id
            WHERE c.user_id = p_profile_id AND i.workspace_id = mine.workspace_id
          )
          OR EXISTS (
            SELECT 1 FROM public.activity_log a
            JOIN public.items i ON i.id = a.item_id
            WHERE a.user_id = p_profile_id AND i.workspace_id = mine.workspace_id
          )
          OR EXISTS (
            SELECT 1 FROM public.projects p
            WHERE p.workspace_id = mine.workspace_id
              AND (p.created_by = p_profile_id OR p.lead_id = p_profile_id)
          )
          OR EXISTS (
            SELECT 1 FROM public.initiatives n
            WHERE n.workspace_id = mine.workspace_id
              AND (n.created_by = p_profile_id OR n.owner_id = p_profile_id)
          )
          OR EXISTS (
            SELECT 1 FROM public.documents d
            WHERE d.workspace_id = mine.workspace_id
              AND (d.created_by = p_profile_id OR d.updated_by = p_profile_id)
          )
        )
    );
$$;

-- ---------------------------------------------------------------------------
-- @mentions in documents and in project and initiative overviews
-- ---------------------------------------------------------------------------

-- A notification is about an issue, or about one of these.
ALTER TABLE public.notifications
  ALTER COLUMN item_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS document_id uuid REFERENCES public.documents(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS initiative_id uuid REFERENCES public.initiatives(id) ON DELETE CASCADE;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_one_subject;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_one_subject CHECK (num_nonnulls(item_id, document_id, project_id, initiative_id) = 1);

CREATE INDEX IF NOT EXISTS idx_notifications_document_id ON public.notifications(document_id) WHERE document_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_project_id ON public.notifications(project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_initiative_id ON public.notifications(initiative_id) WHERE initiative_id IS NOT NULL;

-- As in migration 0017, with the new columns.
CREATE OR REPLACE FUNCTION public.protect_notification_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.id := OLD.id;
  NEW.workspace_id := OLD.workspace_id;
  NEW.user_id := OLD.user_id;
  NEW.actor_id := OLD.actor_id;
  NEW.item_id := OLD.item_id;
  NEW.document_id := OLD.document_id;
  NEW.project_id := OLD.project_id;
  NEW.initiative_id := OLD.initiative_id;
  NEW.comment_id := OLD.comment_id;
  NEW.type := OLD.type;
  NEW.from_value := OLD.from_value;
  NEW.to_value := OLD.to_value;
  NEW.body := OLD.body;
  NEW.created_at := OLD.created_at;
  RETURN NEW;
END;
$$;

-- Notifies members whose @mention is new in this save. The trigger's argument is the text column.
CREATE OR REPLACE FUNCTION public.notify_planning_mentions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := coalesce(auth.uid(), NEW.created_by);
  v_text text := to_jsonb(NEW) ->> TG_ARGV[0];
  v_previous uuid[] := '{}';
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF v_text IS NOT DISTINCT FROM to_jsonb(OLD) ->> TG_ARGV[0] THEN
      RETURN NULL;
    END IF;
    v_previous := public.mentioned_user_ids(OLD.workspace_id, to_jsonb(OLD) ->> TG_ARGV[0]);
  END IF;

  INSERT INTO public.notifications (workspace_id, user_id, actor_id, document_id, project_id, initiative_id, type)
  SELECT
    NEW.workspace_id,
    mentioned.user_id,
    v_actor,
    CASE WHEN TG_TABLE_NAME = 'documents' THEN NEW.id END,
    CASE WHEN TG_TABLE_NAME = 'projects' THEN NEW.id END,
    CASE WHEN TG_TABLE_NAME = 'initiatives' THEN NEW.id END,
    'mentioned'
  FROM unnest(public.mentioned_user_ids(NEW.workspace_id, v_text)) AS mentioned(user_id)
  WHERE mentioned.user_id IS DISTINCT FROM v_actor
    AND NOT (mentioned.user_id = ANY (v_previous));
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_planning_mentions() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_document_mentions ON public.documents;
CREATE TRIGGER trg_notify_document_mentions
  AFTER INSERT OR UPDATE OF content ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_planning_mentions('content');

DROP TRIGGER IF EXISTS trg_notify_project_mentions ON public.projects;
CREATE TRIGGER trg_notify_project_mentions
  AFTER INSERT OR UPDATE OF description ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_planning_mentions('description');

DROP TRIGGER IF EXISTS trg_notify_initiative_mentions ON public.initiatives;
CREATE TRIGGER trg_notify_initiative_mentions
  AFTER INSERT OR UPDATE OF description ON public.initiatives
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_planning_mentions('description');

-- ---------------------------------------------------------------------------
-- Activity types and realtime
-- ---------------------------------------------------------------------------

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
      'due_date_change',
      'archive_change',
      'relation_change',
      'pull_request',
      -- Used by client request triage (see migration 0024).
      'triage_change',
      'project_change'
    )
  );

DO $$
DECLARE
  v_table text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RETURN;
  END IF;
  FOREACH v_table IN ARRAY ARRAY[
    'projects', 'project_contributors', 'documents', 'initiatives', 'initiative_projects', 'initiative_items'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END;
$$;
