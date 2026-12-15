-- Inbox and notifications, @mentions, subscriptions, issue relations, attachments, comment
-- editing and reactions, favourites, issue templates and archiving.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.uuid_or_null(p_value text)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN p_value::uuid
  END;
$$;

-- Rows that belong to an issue take the issue's workspace, whatever the client sent.
CREATE OR REPLACE FUNCTION public.set_workspace_from_item()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.item_id IS NOT NULL THEN
    SELECT workspace_id INTO NEW.workspace_id FROM public.items WHERE id = NEW.item_id;
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Archiving
-- ---------------------------------------------------------------------------

ALTER TABLE public.items ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- ---------------------------------------------------------------------------
-- Comment editing
-- ---------------------------------------------------------------------------

ALTER TABLE public.comments ADD COLUMN IF NOT EXISTS edited_at timestamptz;

CREATE OR REPLACE FUNCTION public.protect_comment_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.id := OLD.id;
  NEW.item_id := OLD.item_id;
  NEW.user_id := OLD.user_id;
  NEW.created_at := OLD.created_at;
  NEW.edited_at := CASE WHEN NEW.body IS DISTINCT FROM OLD.body THEN NOW() ELSE OLD.edited_at END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_comment_update ON public.comments;
CREATE TRIGGER trg_protect_comment_update
  BEFORE UPDATE ON public.comments
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_comment_update();

DROP POLICY IF EXISTS "Comments updatable by author" ON public.comments;
CREATE POLICY "Comments updatable by author"
  ON public.comments FOR UPDATE
  USING (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.items i
      WHERE i.id = comments.item_id AND public.is_workspace_member(i.workspace_id)
    )
  )
  WITH CHECK (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Comment reactions
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.comment_reactions (
  comment_id uuid NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (comment_id, user_id, emoji)
);

CREATE OR REPLACE FUNCTION public.can_see_comment(p_comment_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.comments c
    JOIN public.items i ON i.id = c.item_id
    WHERE c.id = p_comment_id AND public.is_workspace_member(i.workspace_id)
  );
$$;

GRANT EXECUTE ON FUNCTION public.can_see_comment(uuid) TO authenticated;

ALTER TABLE public.comment_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Reactions viewable by workspace members" ON public.comment_reactions;
CREATE POLICY "Reactions viewable by workspace members"
  ON public.comment_reactions FOR SELECT
  USING (public.can_see_comment(comment_id));

DROP POLICY IF EXISTS "Reactions addable by workspace members" ON public.comment_reactions;
CREATE POLICY "Reactions addable by workspace members"
  ON public.comment_reactions FOR INSERT
  WITH CHECK (user_id = auth.uid() AND public.can_see_comment(comment_id));

DROP POLICY IF EXISTS "Reactions removable by their author" ON public.comment_reactions;
CREATE POLICY "Reactions removable by their author"
  ON public.comment_reactions FOR DELETE
  USING (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Issue relations: "item blocks related", "item is a duplicate of related", "related"
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.item_relations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  related_item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('blocks', 'related', 'duplicate')),
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK (item_id <> related_item_id),
  UNIQUE (item_id, related_item_id, type)
);

CREATE INDEX IF NOT EXISTS idx_item_relations_workspace_id ON public.item_relations(workspace_id);
CREATE INDEX IF NOT EXISTS idx_item_relations_related_item_id ON public.item_relations(related_item_id);
-- An issue is a duplicate of at most one other issue.
CREATE UNIQUE INDEX IF NOT EXISTS idx_item_relations_one_duplicate
  ON public.item_relations(item_id) WHERE type = 'duplicate';

CREATE OR REPLACE FUNCTION public.validate_item_relation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_first uuid;
BEGIN
  IF (SELECT COUNT(*) FROM public.items WHERE id IN (NEW.item_id, NEW.related_item_id) AND workspace_id = NEW.workspace_id) <> 2 THEN
    RAISE EXCEPTION 'Both issues must be in the same workspace';
  END IF;
  -- "related" goes both ways, so it's stored once with the ids in a fixed order.
  IF NEW.type = 'related' AND NEW.item_id > NEW.related_item_id THEN
    v_first := NEW.item_id;
    NEW.item_id := NEW.related_item_id;
    NEW.related_item_id := v_first;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_item_relation ON public.item_relations;
CREATE TRIGGER trg_validate_item_relation
  BEFORE INSERT OR UPDATE ON public.item_relations
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_item_relation();

ALTER TABLE public.item_relations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Relations viewable by workspace members" ON public.item_relations;
CREATE POLICY "Relations viewable by workspace members"
  ON public.item_relations FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Relations addable by workspace members" ON public.item_relations;
CREATE POLICY "Relations addable by workspace members"
  ON public.item_relations FOR INSERT
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Relations removable by workspace members" ON public.item_relations;
CREATE POLICY "Relations removable by workspace members"
  ON public.item_relations FOR DELETE
  USING (public.is_workspace_member(workspace_id));

-- ---------------------------------------------------------------------------
-- Subscriptions: who gets notified about an issue
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.item_subscriptions (
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (item_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_item_subscriptions_user_id ON public.item_subscriptions(user_id);

DROP TRIGGER IF EXISTS trg_item_subscriptions_workspace ON public.item_subscriptions;
CREATE TRIGGER trg_item_subscriptions_workspace
  BEFORE INSERT OR UPDATE ON public.item_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_workspace_from_item();

ALTER TABLE public.item_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Subscriptions viewable by workspace members" ON public.item_subscriptions;
CREATE POLICY "Subscriptions viewable by workspace members"
  ON public.item_subscriptions FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Members can subscribe themselves" ON public.item_subscriptions;
CREATE POLICY "Members can subscribe themselves"
  ON public.item_subscriptions FOR INSERT
  WITH CHECK (user_id = auth.uid() AND public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Members can unsubscribe themselves" ON public.item_subscriptions;
CREATE POLICY "Members can unsubscribe themselves"
  ON public.item_subscriptions FOR DELETE
  USING (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Notifications (written only by the triggers below)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  comment_id uuid REFERENCES public.comments(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('assigned', 'mentioned', 'commented', 'status_changed')),
  from_value text,
  to_value text,
  body text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient
  ON public.notifications(user_id, workspace_id, created_at DESC);

-- Recipients may only mark notifications read or unread.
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
  NEW.comment_id := OLD.comment_id;
  NEW.type := OLD.type;
  NEW.from_value := OLD.from_value;
  NEW.to_value := OLD.to_value;
  NEW.body := OLD.body;
  NEW.created_at := OLD.created_at;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_notification_update ON public.notifications;
CREATE TRIGGER trg_protect_notification_update
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_notification_update();

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Notifications viewable by their recipient" ON public.notifications;
CREATE POLICY "Notifications viewable by their recipient"
  ON public.notifications FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Notifications updatable by their recipient" ON public.notifications;
CREATE POLICY "Notifications updatable by their recipient"
  ON public.notifications FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Notifications deletable by their recipient" ON public.notifications;
CREATE POLICY "Notifications deletable by their recipient"
  ON public.notifications FOR DELETE
  USING (user_id = auth.uid());

-- Members mentioned as @name (the part of their email before the @) or @full@email.
CREATE OR REPLACE FUNCTION public.mentioned_user_ids(p_workspace_id uuid, p_text text)
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH tokens AS (
    SELECT DISTINCT lower(rtrim(m[1], '.')) AS token
    FROM regexp_matches(
      coalesce(p_text, ''),
      '(?:^|[^A-Za-z0-9_.@-])@([A-Za-z0-9._+-]+(?:@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)?)',
      'g'
    ) AS m
  )
  SELECT coalesce(array_agg(DISTINCT wm.user_id), '{}'::uuid[])
  FROM tokens t
  JOIN public.profiles p
    ON lower(p.email) = t.token OR lower(split_part(p.email, '@', 1)) = t.token
  JOIN public.workspace_members wm
    ON wm.user_id = p.id AND wm.workspace_id = p_workspace_id;
$$;

CREATE OR REPLACE FUNCTION public.subscribe_to_item(p_item_id uuid, p_workspace_id uuid, p_user_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.item_subscriptions (item_id, user_id, workspace_id)
  SELECT p_item_id, p_user_id, p_workspace_id
  WHERE p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.workspace_members WHERE workspace_id = p_workspace_id AND user_id = p_user_id
    )
  ON CONFLICT (item_id, user_id) DO NOTHING;
$$;

CREATE OR REPLACE FUNCTION public.add_notification(
  p_workspace_id uuid,
  p_user_id uuid,
  p_actor_id uuid,
  p_item_id uuid,
  p_comment_id uuid,
  p_type text,
  p_from text,
  p_to text,
  p_body text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_id IS NULL OR p_user_id = p_actor_id THEN
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.workspace_members WHERE workspace_id = p_workspace_id AND user_id = p_user_id
  ) THEN
    RETURN;
  END IF;
  INSERT INTO public.notifications
    (workspace_id, user_id, actor_id, item_id, comment_id, type, from_value, to_value, body)
  VALUES
    (p_workspace_id, p_user_id, p_actor_id, p_item_id, p_comment_id, p_type, p_from, p_to, p_body);
END;
$$;

-- Only the triggers may call these; they'd otherwise let anyone write notifications.
REVOKE ALL ON FUNCTION public.mentioned_user_ids(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.subscribe_to_item(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.add_notification(uuid, uuid, uuid, uuid, uuid, text, text, text, text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_item_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := coalesce(auth.uid(), NEW.created_by);
  v_assigned boolean;
  v_described boolean;
  v_previous uuid[] := '{}';
  v_user uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.subscribe_to_item(NEW.id, NEW.workspace_id, NEW.created_by);
    v_assigned := NEW.assignee_id IS NOT NULL;
    v_described := NEW.description IS NOT NULL;
  ELSE
    v_assigned := NEW.assignee_id IS NOT NULL AND NEW.assignee_id IS DISTINCT FROM OLD.assignee_id;
    v_described := NEW.description IS NOT NULL AND NEW.description IS DISTINCT FROM OLD.description;
    IF v_described THEN
      v_previous := public.mentioned_user_ids(OLD.workspace_id, OLD.description);
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      FOR v_user IN SELECT user_id FROM public.item_subscriptions WHERE item_id = NEW.id LOOP
        PERFORM public.add_notification(NEW.workspace_id, v_user, v_actor, NEW.id, NULL, 'status_changed', OLD.status, NEW.status, NULL);
      END LOOP;
    END IF;
  END IF;

  IF v_assigned THEN
    PERFORM public.subscribe_to_item(NEW.id, NEW.workspace_id, NEW.assignee_id);
    PERFORM public.add_notification(NEW.workspace_id, NEW.assignee_id, v_actor, NEW.id, NULL, 'assigned', NULL, NULL, NULL);
  END IF;

  IF v_described THEN
    FOR v_user IN
      SELECT unnest(public.mentioned_user_ids(NEW.workspace_id, NEW.description))
      EXCEPT
      SELECT unnest(v_previous)
    LOOP
      PERFORM public.subscribe_to_item(NEW.id, NEW.workspace_id, v_user);
      PERFORM public.add_notification(NEW.workspace_id, v_user, v_actor, NEW.id, NULL, 'mentioned', NULL, NULL, NULL);
    END LOOP;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_item_changes ON public.items;
CREATE TRIGGER trg_notify_item_changes
  AFTER INSERT OR UPDATE OF assignee_id, status, description ON public.items
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_item_changes();

CREATE OR REPLACE FUNCTION public.notify_comment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_workspace uuid;
  v_mentions uuid[];
  v_previous uuid[] := '{}';
  v_user uuid;
  v_excerpt text := left(regexp_replace(NEW.body, '\s+', ' ', 'g'), 280);
BEGIN
  SELECT workspace_id INTO v_workspace FROM public.items WHERE id = NEW.item_id;
  IF v_workspace IS NULL THEN
    RETURN NULL;
  END IF;

  v_mentions := public.mentioned_user_ids(v_workspace, NEW.body);
  IF TG_OP = 'UPDATE' THEN
    v_previous := public.mentioned_user_ids(v_workspace, OLD.body);
  ELSE
    PERFORM public.subscribe_to_item(NEW.item_id, v_workspace, NEW.user_id);
  END IF;

  FOR v_user IN SELECT unnest(v_mentions) EXCEPT SELECT unnest(v_previous) LOOP
    PERFORM public.subscribe_to_item(NEW.item_id, v_workspace, v_user);
    PERFORM public.add_notification(v_workspace, v_user, NEW.user_id, NEW.item_id, NEW.id, 'mentioned', NULL, NULL, v_excerpt);
  END LOOP;

  IF TG_OP = 'INSERT' THEN
    FOR v_user IN
      SELECT user_id FROM public.item_subscriptions
      WHERE item_id = NEW.item_id AND NOT (user_id = ANY (v_mentions))
    LOOP
      PERFORM public.add_notification(v_workspace, v_user, NEW.user_id, NEW.item_id, NEW.id, 'commented', NULL, NULL, v_excerpt);
    END LOOP;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_comment ON public.comments;
CREATE TRIGGER trg_notify_comment
  AFTER INSERT OR UPDATE OF body ON public.comments
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_comment();

-- Existing issues start with their creator and assignee subscribed.
INSERT INTO public.item_subscriptions (item_id, user_id, workspace_id)
SELECT i.id, u.user_id, i.workspace_id
FROM public.items i
CROSS JOIN LATERAL (VALUES (i.created_by), (i.assignee_id)) AS u(user_id)
WHERE u.user_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.workspace_members wm WHERE wm.workspace_id = i.workspace_id AND wm.user_id = u.user_id
  )
ON CONFLICT (item_id, user_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Favourites
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.item_favorites (
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, item_id)
);

DROP TRIGGER IF EXISTS trg_item_favorites_workspace ON public.item_favorites;
CREATE TRIGGER trg_item_favorites_workspace
  BEFORE INSERT OR UPDATE ON public.item_favorites
  FOR EACH ROW
  EXECUTE FUNCTION public.set_workspace_from_item();

ALTER TABLE public.item_favorites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Favourites viewable by their owner" ON public.item_favorites;
CREATE POLICY "Favourites viewable by their owner"
  ON public.item_favorites FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Favourites addable by their owner" ON public.item_favorites;
CREATE POLICY "Favourites addable by their owner"
  ON public.item_favorites FOR INSERT
  WITH CHECK (user_id = auth.uid() AND public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Favourites removable by their owner" ON public.item_favorites;
CREATE POLICY "Favourites removable by their owner"
  ON public.item_favorites FOR DELETE
  USING (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Issue templates
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.issue_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) > 0),
  title text NOT NULL DEFAULT '',
  description text,
  status text,
  priority smallint NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 4),
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  component_id uuid REFERENCES public.components(id) ON DELETE SET NULL,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_issue_templates_workspace_id ON public.issue_templates(workspace_id);

DROP TRIGGER IF EXISTS tr_issue_templates_updated_at ON public.issue_templates;
CREATE TRIGGER tr_issue_templates_updated_at
  BEFORE UPDATE ON public.issue_templates
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.issue_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Templates viewable by workspace members" ON public.issue_templates;
CREATE POLICY "Templates viewable by workspace members"
  ON public.issue_templates FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Templates addable by workspace members" ON public.issue_templates;
CREATE POLICY "Templates addable by workspace members"
  ON public.issue_templates FOR INSERT
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Templates editable by workspace members" ON public.issue_templates;
CREATE POLICY "Templates editable by workspace members"
  ON public.issue_templates FOR UPDATE
  USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Templates deletable by workspace members" ON public.issue_templates;
CREATE POLICY "Templates deletable by workspace members"
  ON public.issue_templates FOR DELETE
  USING (public.is_workspace_member(workspace_id));

-- ---------------------------------------------------------------------------
-- Attachments: files live in the private "attachments" bucket under <workspace id>/...
-- and are served through /api/attachments/<id>.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  item_id uuid REFERENCES public.items(id) ON DELETE SET NULL,
  path text NOT NULL UNIQUE,
  name text NOT NULL,
  content_type text,
  size bigint,
  uploaded_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK (split_part(path, '/', 1) = workspace_id::text)
);

CREATE INDEX IF NOT EXISTS idx_attachments_workspace_id ON public.attachments(workspace_id);

ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Attachments viewable by workspace members" ON public.attachments;
CREATE POLICY "Attachments viewable by workspace members"
  ON public.attachments FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Attachments addable by workspace members" ON public.attachments;
CREATE POLICY "Attachments addable by workspace members"
  ON public.attachments FOR INSERT
  WITH CHECK (uploaded_by = auth.uid() AND public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Attachments deletable by uploader or admin" ON public.attachments;
CREATE POLICY "Attachments deletable by uploader or admin"
  ON public.attachments FOR DELETE
  USING (uploaded_by = auth.uid() OR public.is_workspace_admin(workspace_id));

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('attachments', 'attachments', false, 26214400)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit;

DROP POLICY IF EXISTS "Attachment files readable by workspace members" ON storage.objects;
CREATE POLICY "Attachment files readable by workspace members"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'attachments'
    AND public.is_workspace_member(public.uuid_or_null((storage.foldername(name))[1]))
  );

DROP POLICY IF EXISTS "Attachment files uploadable by workspace members" ON storage.objects;
CREATE POLICY "Attachment files uploadable by workspace members"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'attachments'
    AND public.is_workspace_member(public.uuid_or_null((storage.foldername(name))[1]))
  );

DROP POLICY IF EXISTS "Attachment files deletable by uploader or admin" ON storage.objects;
CREATE POLICY "Attachment files deletable by uploader or admin"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'attachments'
    AND EXISTS (
      SELECT 1 FROM public.attachments a
      WHERE a.path = storage.objects.name
        AND (a.uploaded_by = auth.uid() OR public.is_workspace_admin(a.workspace_id))
    )
  );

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
      'relation_change'
    )
  );

DO $$
DECLARE
  v_table text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RETURN;
  END IF;
  FOREACH v_table IN ARRAY ARRAY['notifications', 'item_relations', 'comment_reactions', 'item_favorites', 'issue_templates']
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
