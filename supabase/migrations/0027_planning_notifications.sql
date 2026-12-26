-- Projects, initiatives and documents notify people the way issues do:
--   * Subscriptions. Creating one, leading or owning it, being added as a contributor, being
--     @mentioned in it or editing a document subscribes you. Anyone can subscribe or unsubscribe.
--   * Becoming a project's lead or contributor, or an initiative's owner, notifies you ('assigned').
--   * A status change notifies the subscribers of a project or initiative.
--   * Documents have no status, so an edit notifies their subscribers instead ('updated').
-- Notification preferences (migration 0025) apply to all of it.

-- ---------------------------------------------------------------------------
-- Subscriptions
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.planning_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  document_id uuid REFERENCES public.documents(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  initiative_id uuid REFERENCES public.initiatives(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT planning_subscriptions_one_subject CHECK (num_nonnulls(document_id, project_id, initiative_id) = 1),
  CONSTRAINT planning_subscriptions_once UNIQUE NULLS NOT DISTINCT (user_id, document_id, project_id, initiative_id),
  FOREIGN KEY (workspace_id, user_id) REFERENCES public.workspace_members(workspace_id, user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_planning_subscriptions_member ON public.planning_subscriptions(workspace_id, user_id);
CREATE INDEX IF NOT EXISTS idx_planning_subscriptions_document
  ON public.planning_subscriptions(document_id) WHERE document_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_planning_subscriptions_project
  ON public.planning_subscriptions(project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_planning_subscriptions_initiative
  ON public.planning_subscriptions(initiative_id) WHERE initiative_id IS NOT NULL;

-- The workspace is the page's own, whatever the client sent.
CREATE OR REPLACE FUNCTION public.set_workspace_from_page()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.workspace_id := coalesce(
    (SELECT workspace_id FROM public.documents WHERE id = NEW.document_id),
    (SELECT workspace_id FROM public.projects WHERE id = NEW.project_id),
    (SELECT workspace_id FROM public.initiatives WHERE id = NEW.initiative_id)
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_planning_subscriptions_workspace ON public.planning_subscriptions;
CREATE TRIGGER trg_planning_subscriptions_workspace
  BEFORE INSERT ON public.planning_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_workspace_from_page();

ALTER TABLE public.planning_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Planning subscriptions viewable by workspace members" ON public.planning_subscriptions;
CREATE POLICY "Planning subscriptions viewable by workspace members"
  ON public.planning_subscriptions FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Members can subscribe themselves to pages" ON public.planning_subscriptions;
CREATE POLICY "Members can subscribe themselves to pages"
  ON public.planning_subscriptions FOR INSERT
  WITH CHECK (user_id = auth.uid() AND public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Members can unsubscribe themselves from pages" ON public.planning_subscriptions;
CREATE POLICY "Members can unsubscribe themselves from pages"
  ON public.planning_subscriptions FOR DELETE
  USING (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 'updated' notifications
-- ---------------------------------------------------------------------------

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('assigned', 'mentioned', 'commented', 'status_changed', 'updated'));

ALTER TABLE public.notification_preferences DROP CONSTRAINT IF EXISTS notification_preferences_type_check;
ALTER TABLE public.notification_preferences ADD CONSTRAINT notification_preferences_type_check
  CHECK (type IN ('assigned', 'mentioned', 'commented', 'status_changed', 'updated'));

-- ---------------------------------------------------------------------------
-- Who gets notified. p_table is 'documents', 'projects' or 'initiatives'.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.subscribe_to_page(p_table text, p_id uuid, p_workspace_id uuid, p_user_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.planning_subscriptions (workspace_id, user_id, document_id, project_id, initiative_id)
  SELECT
    p_workspace_id,
    p_user_id,
    CASE WHEN p_table = 'documents' THEN p_id END,
    CASE WHEN p_table = 'projects' THEN p_id END,
    CASE WHEN p_table = 'initiatives' THEN p_id END
  WHERE EXISTS (
    SELECT 1 FROM public.workspace_members WHERE workspace_id = p_workspace_id AND user_id = p_user_id
  )
  ON CONFLICT DO NOTHING;
$$;

CREATE OR REPLACE FUNCTION public.page_subscribers(p_table text, p_id uuid)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT user_id FROM public.planning_subscriptions
  WHERE (p_table = 'documents' AND document_id = p_id)
    OR (p_table = 'projects' AND project_id = p_id)
    OR (p_table = 'initiatives' AND initiative_id = p_id);
$$;

-- Like add_notification for issues: never about your own change, and only for members.
CREATE OR REPLACE FUNCTION public.add_page_notification(
  p_table text, p_id uuid, p_workspace_id uuid, p_user_id uuid, p_actor_id uuid, p_type text, p_from text, p_to text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.notifications
    (workspace_id, user_id, actor_id, document_id, project_id, initiative_id, type, from_value, to_value)
  SELECT
    p_workspace_id,
    p_user_id,
    p_actor_id,
    CASE WHEN p_table = 'documents' THEN p_id END,
    CASE WHEN p_table = 'projects' THEN p_id END,
    CASE WHEN p_table = 'initiatives' THEN p_id END,
    p_type,
    p_from,
    p_to
  WHERE p_user_id IS DISTINCT FROM p_actor_id
    AND EXISTS (
      SELECT 1 FROM public.workspace_members WHERE workspace_id = p_workspace_id AND user_id = p_user_id
    );
$$;

CREATE OR REPLACE FUNCTION public.notify_page_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  v_actor uuid := coalesce(auth.uid(), NEW.created_by);
  v_text text := CASE WHEN TG_TABLE_NAME = 'documents' THEN 'content' ELSE 'description' END;
  v_role text := CASE TG_TABLE_NAME WHEN 'projects' THEN 'lead' WHEN 'initiatives' THEN 'owner' END;
  v_person uuid := v_new ->> (v_role || '_id');
  v_mentions uuid[] := '{}';
  v_user uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.subscribe_to_page(TG_TABLE_NAME, NEW.id, NEW.workspace_id, NEW.created_by);
  ELSIF v_new ->> 'status' IS DISTINCT FROM v_old ->> 'status' THEN
    FOR v_user IN SELECT public.page_subscribers(TG_TABLE_NAME, NEW.id) LOOP
      PERFORM public.add_page_notification(
        TG_TABLE_NAME, NEW.id, NEW.workspace_id, v_user, v_actor, 'status_changed', v_old ->> 'status', v_new ->> 'status'
      );
    END LOOP;
  END IF;

  IF v_person IS NOT NULL AND v_person::text IS DISTINCT FROM v_old ->> (v_role || '_id') THEN
    PERFORM public.subscribe_to_page(TG_TABLE_NAME, NEW.id, NEW.workspace_id, v_person);
    PERFORM public.add_page_notification(
      TG_TABLE_NAME, NEW.id, NEW.workspace_id, v_person, v_actor, 'assigned', NULL, v_role
    );
  END IF;

  IF v_new ->> v_text IS DISTINCT FROM v_old ->> v_text THEN
    v_mentions := public.mentioned_user_ids(NEW.workspace_id, v_new ->> v_text);
    FOR v_user IN
      SELECT unnest(v_mentions)
      EXCEPT
      SELECT unnest(public.mentioned_user_ids(NEW.workspace_id, v_old ->> v_text))
    LOOP
      PERFORM public.subscribe_to_page(TG_TABLE_NAME, NEW.id, NEW.workspace_id, v_user);
      PERFORM public.add_page_notification(
        TG_TABLE_NAME, NEW.id, NEW.workspace_id, v_user, v_actor, 'mentioned', NULL, NULL
      );
    END LOOP;

    IF TG_TABLE_NAME = 'documents' AND TG_OP = 'UPDATE' THEN
      PERFORM public.subscribe_to_page(TG_TABLE_NAME, NEW.id, NEW.workspace_id, v_actor);
      -- Editing saves often, so someone who hasn't read the last notification about this document
      -- (or who only gets email, and had one within the hour) isn't notified again.
      FOR v_user IN
        SELECT s FROM public.page_subscribers(TG_TABLE_NAME, NEW.id) AS s
        WHERE NOT EXISTS (
          SELECT 1 FROM public.notifications n
          WHERE n.document_id = NEW.id
            AND n.user_id = s
            AND n.type IN ('updated', 'mentioned')
            AND CASE WHEN n.in_app
              THEN n.read_at IS NULL AND n.archived_at IS NULL
              ELSE n.created_at > now() - interval '1 hour'
            END
        )
      LOOP
        PERFORM public.add_page_notification(
          TG_TABLE_NAME, NEW.id, NEW.workspace_id, v_user, v_actor, 'updated', NULL, NULL
        );
      END LOOP;
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

-- Replaces the mention-only triggers from migration 0022.
DROP TRIGGER IF EXISTS trg_notify_document_mentions ON public.documents;
DROP TRIGGER IF EXISTS trg_notify_project_mentions ON public.projects;
DROP TRIGGER IF EXISTS trg_notify_initiative_mentions ON public.initiatives;
DROP FUNCTION IF EXISTS public.notify_planning_mentions();

DROP TRIGGER IF EXISTS trg_notify_page_changes ON public.documents;
CREATE TRIGGER trg_notify_page_changes
  AFTER INSERT OR UPDATE OF content ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_page_changes();

DROP TRIGGER IF EXISTS trg_notify_page_changes ON public.projects;
CREATE TRIGGER trg_notify_page_changes
  AFTER INSERT OR UPDATE OF description, status, lead_id ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_page_changes();

DROP TRIGGER IF EXISTS trg_notify_page_changes ON public.initiatives;
CREATE TRIGGER trg_notify_page_changes
  AFTER INSERT OR UPDATE OF description, status, owner_id ON public.initiatives
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_page_changes();

-- Contributors added by hand. The lead already heard about the project.
CREATE OR REPLACE FUNCTION public.notify_contributor_added()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.subscribe_to_page('projects', NEW.project_id, NEW.workspace_id, NEW.user_id);
  IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = NEW.project_id AND lead_id = NEW.user_id) THEN
    PERFORM public.add_page_notification(
      'projects', NEW.project_id, NEW.workspace_id, NEW.user_id, auth.uid(), 'assigned', NULL, 'contributor'
    );
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_contributor_added ON public.project_contributors;
CREATE TRIGGER trg_notify_contributor_added
  AFTER INSERT ON public.project_contributors
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_contributor_added();

-- ---------------------------------------------------------------------------
-- Who to email about a notification: now also about documents, projects and initiatives
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.notification_email_target(uuid);
CREATE FUNCTION public.notification_email_target(p_notification_id uuid)
RETURNS TABLE(
  recipient text, workspace_id uuid, issue_number integer, event_type text,
  subject_kind text, subject_id uuid, subject_title text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.email::text, n.workspace_id, i.item_number::integer, n.type,
      CASE
        WHEN n.item_id IS NOT NULL THEN 'issue'
        WHEN n.document_id IS NOT NULL THEN 'document'
        WHEN n.project_id IS NOT NULL THEN 'project'
        ELSE 'initiative'
      END,
      coalesce(n.item_id, n.document_id, n.project_id, n.initiative_id),
      coalesce(i.title, d.title, j.name, v.name)
    FROM public.notifications n
    JOIN public.notification_preferences p
      ON (p.workspace_id, p.user_id, p.type) = (n.workspace_id, n.user_id, n.type)
    JOIN auth.users u ON u.id = n.user_id
    LEFT JOIN public.items i ON i.id = n.item_id
    LEFT JOIN public.documents d ON d.id = n.document_id
    LEFT JOIN public.projects j ON j.id = n.project_id
    LEFT JOIN public.initiatives v ON v.id = n.initiative_id
    WHERE n.id = p_notification_id AND n.email_requested AND p.email
      AND u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL
      AND n.created_at > now() - interval '24 hours';
$$;

REVOKE ALL ON FUNCTION public.subscribe_to_page(text, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.page_subscribers(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.add_page_notification(text, uuid, uuid, uuid, uuid, text, text, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_page_changes() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_contributor_added() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notification_email_target(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Subscriptions for what already exists. Nobody is notified about it.
-- ---------------------------------------------------------------------------

INSERT INTO public.planning_subscriptions (workspace_id, user_id, document_id, project_id, initiative_id)
SELECT e.workspace_id, e.user_id, e.document_id, e.project_id, e.initiative_id
FROM (
  SELECT workspace_id, created_by AS user_id, id AS document_id, NULL::uuid AS project_id, NULL::uuid AS initiative_id
    FROM public.documents
  UNION SELECT workspace_id, updated_by, id, NULL, NULL FROM public.documents
  UNION SELECT workspace_id, created_by, NULL, id, NULL FROM public.projects
  UNION SELECT workspace_id, lead_id, NULL, id, NULL FROM public.projects
  UNION SELECT workspace_id, user_id, NULL, project_id, NULL FROM public.project_contributors
  UNION SELECT workspace_id, created_by, NULL, NULL, id FROM public.initiatives
  UNION SELECT workspace_id, owner_id, NULL, NULL, id FROM public.initiatives
) e
JOIN public.workspace_members m ON m.workspace_id = e.workspace_id AND m.user_id = e.user_id
ON CONFLICT DO NOTHING;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'planning_subscriptions'
    )
  THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.planning_subscriptions;
  END IF;
END;
$$;
