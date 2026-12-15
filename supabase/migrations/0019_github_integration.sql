-- GitHub: pull requests that mention an issue key (e.g. DRA-12) link to the issue and move it along.
-- GitHub posts pull request events to /api/github/webhook/<workspace id>, signed with the workspace's
-- secret. The webhook runs with the service role, so only it can write pull requests.

-- ---------------------------------------------------------------------------
-- Connection settings, one row per workspace (admins only: it holds the webhook secret)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.github_integrations (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  webhook_secret text NOT NULL DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  -- Status names linked issues move to; NULL leaves the status alone.
  open_status text,
  review_status text,
  merge_status text,
  last_event_at timestamptz,
  last_event text,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK (length(webhook_secret) >= 32)
);

DROP TRIGGER IF EXISTS tr_github_integrations_updated_at ON public.github_integrations;
CREATE TRIGGER tr_github_integrations_updated_at
  BEFORE UPDATE ON public.github_integrations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.github_integrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "GitHub integration viewable by admins" ON public.github_integrations;
CREATE POLICY "GitHub integration viewable by admins"
  ON public.github_integrations FOR SELECT
  USING (public.is_workspace_admin(workspace_id));

DROP POLICY IF EXISTS "GitHub integration insertable by admins" ON public.github_integrations;
CREATE POLICY "GitHub integration insertable by admins"
  ON public.github_integrations FOR INSERT
  WITH CHECK (public.is_workspace_admin(workspace_id));

DROP POLICY IF EXISTS "GitHub integration updatable by admins" ON public.github_integrations;
CREATE POLICY "GitHub integration updatable by admins"
  ON public.github_integrations FOR UPDATE
  USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));

DROP POLICY IF EXISTS "GitHub integration deletable by admins" ON public.github_integrations;
CREATE POLICY "GitHub integration deletable by admins"
  ON public.github_integrations FOR DELETE
  USING (public.is_workspace_admin(workspace_id));

-- ---------------------------------------------------------------------------
-- Pull requests linked to issues (one row per issue and pull request)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.pull_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  repository text NOT NULL,
  number integer NOT NULL,
  title text NOT NULL,
  url text NOT NULL,
  state text NOT NULL CHECK (state IN ('open', 'draft', 'merged', 'closed')),
  branch text,
  author text,
  -- Whether merging completes the issue ("Fixes DRA-12", branch or title) or only links it ("Part of DRA-12").
  closes boolean NOT NULL DEFAULT true,
  merged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (item_id, repository, number)
);

CREATE INDEX IF NOT EXISTS idx_pull_requests_workspace_id ON public.pull_requests(workspace_id);
CREATE INDEX IF NOT EXISTS idx_pull_requests_repository_number ON public.pull_requests(workspace_id, repository, number);

ALTER TABLE public.pull_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Pull requests viewable by workspace members" ON public.pull_requests;
CREATE POLICY "Pull requests viewable by workspace members"
  ON public.pull_requests FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Pull requests unlinkable by workspace members" ON public.pull_requests;
CREATE POLICY "Pull requests unlinkable by workspace members"
  ON public.pull_requests FOR DELETE
  USING (public.is_workspace_member(workspace_id));

-- ---------------------------------------------------------------------------
-- Activity written by GitHub has no user
-- ---------------------------------------------------------------------------

ALTER TABLE public.activity_log ALTER COLUMN user_id DROP NOT NULL;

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
      'pull_request'
    )
  );

-- People can only log activity as themselves, so entries without a user always come from GitHub.
DROP POLICY IF EXISTS "Activity log insertable by workspace members" ON public.activity_log;
CREATE POLICY "Activity log insertable by workspace members"
  ON public.activity_log FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.items i
      WHERE i.id = activity_log.item_id
        AND public.is_workspace_member(i.workspace_id)
    )
  );

-- ---------------------------------------------------------------------------
-- Notifications: changes made on behalf of GitHub have no actor and say why in the body
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.notify_item_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- Set for the current transaction by github_record_pull_request.
  v_source text := nullif(current_setting('plsfix.change_source', true), '');
  v_actor uuid := CASE WHEN v_source IS NULL THEN coalesce(auth.uid(), NEW.created_by) END;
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
        PERFORM public.add_notification(NEW.workspace_id, v_user, v_actor, NEW.id, NULL, 'status_changed', OLD.status, NEW.status, v_source);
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

-- ---------------------------------------------------------------------------
-- Called by the webhook: links a pull request to issues and moves their status
-- ---------------------------------------------------------------------------

-- p_pull_request: { repository, number, title, url, state, branch, author, merged_at }
-- p_links: [{ item_id, closes, status }], where status is the status to move to, or null
-- p_event: 'merged', 'closed' or 'reopened' to log on issues that were already linked, else null
CREATE OR REPLACE FUNCTION public.github_record_pull_request(
  p_workspace_id uuid,
  p_pull_request jsonb,
  p_links jsonb,
  p_event text
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_repository text := p_pull_request->>'repository';
  v_number integer := (p_pull_request->>'number')::integer;
  v_ref text := v_repository || '#' || v_number;
  v_link jsonb;
  v_item uuid;
  v_current text;
  v_status text;
  v_linked boolean;
BEGIN
  PERFORM set_config(
    'plsfix.change_source',
    'GitHub: pull request ' || v_ref || CASE p_event WHEN 'merged' THEN ' was merged' WHEN 'closed' THEN ' was closed' ELSE ' was updated' END,
    true
  );

  FOR v_link IN SELECT * FROM jsonb_array_elements(p_links) LOOP
    v_item := (v_link->>'item_id')::uuid;
    SELECT status INTO v_current FROM public.items WHERE id = v_item AND workspace_id = p_workspace_id;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    v_linked := EXISTS (
      SELECT 1 FROM public.pull_requests
      WHERE item_id = v_item AND repository = v_repository AND number = v_number
    );

    INSERT INTO public.pull_requests
      (workspace_id, item_id, repository, number, title, url, state, branch, author, closes, merged_at)
    VALUES (
      p_workspace_id,
      v_item,
      v_repository,
      v_number,
      p_pull_request->>'title',
      p_pull_request->>'url',
      p_pull_request->>'state',
      p_pull_request->>'branch',
      p_pull_request->>'author',
      coalesce((v_link->>'closes')::boolean, true),
      (p_pull_request->>'merged_at')::timestamptz
    )
    ON CONFLICT (item_id, repository, number) DO UPDATE SET
      title = EXCLUDED.title,
      url = EXCLUDED.url,
      state = EXCLUDED.state,
      branch = EXCLUDED.branch,
      author = EXCLUDED.author,
      closes = EXCLUDED.closes,
      merged_at = EXCLUDED.merged_at,
      updated_at = NOW();

    IF NOT v_linked THEN
      INSERT INTO public.activity_log (item_id, user_id, action_type, from_value, to_value)
      VALUES (v_item, NULL, 'pull_request', 'linked', v_ref);
    ELSIF p_event IS NOT NULL THEN
      INSERT INTO public.activity_log (item_id, user_id, action_type, from_value, to_value)
      VALUES (v_item, NULL, 'pull_request', p_event, v_ref);
    END IF;

    v_status := nullif(v_link->>'status', '');
    IF v_status IS NOT NULL
      AND v_status IS DISTINCT FROM v_current
      AND EXISTS (SELECT 1 FROM public.statuses WHERE workspace_id = p_workspace_id AND name = v_status)
    THEN
      UPDATE public.items SET status = v_status WHERE id = v_item;
      INSERT INTO public.activity_log (item_id, user_id, action_type, from_value, to_value)
      VALUES (v_item, NULL, 'status_change', v_current, v_status);
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.github_record_pull_request(uuid, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.github_record_pull_request(uuid, jsonb, jsonb, text) TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'pull_requests'
    )
  THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.pull_requests;
  END IF;
END;
$$;
