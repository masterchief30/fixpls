-- GitHub section on issues: people can link and unlink pull requests and GitHub issues themselves,
-- and GitHub links in a description are picked up. Until now only the webhook could link pull
-- requests, and it linked an unlinked one again on its next event.

-- ---------------------------------------------------------------------------
-- Pull requests linked by hand or from a description
-- ---------------------------------------------------------------------------

-- 'unknown' until the webhook reports on a pull request that someone linked by its address.
ALTER TABLE public.pull_requests DROP CONSTRAINT IF EXISTS pull_requests_state_check;
ALTER TABLE public.pull_requests
  ADD CONSTRAINT pull_requests_state_check CHECK (state IN ('open', 'draft', 'merged', 'closed', 'unknown'));

-- False when the link only comes from the issue's description. Descriptions also mention pull
-- requests as background ("From PR 12"), so those links never change the issue's status.
ALTER TABLE public.pull_requests ADD COLUMN IF NOT EXISTS moves_status boolean NOT NULL DEFAULT true;

-- GitHub ignores case in repository names, so one issue can't have the same pull request in two spellings.
DELETE FROM public.pull_requests a
USING public.pull_requests b
WHERE a.item_id = b.item_id
  AND a.number = b.number
  AND lower(a.repository) = lower(b.repository)
  AND (a.updated_at, a.id) < (b.updated_at, b.id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pull_requests_item_repository_number
  ON public.pull_requests (item_id, lower(repository), number);

-- ---------------------------------------------------------------------------
-- GitHub issues linked to issues, to find the way back once the work is done
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.github_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  repository text NOT NULL,
  number integer NOT NULL,
  url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_github_issues_item_repository_number
  ON public.github_issues (item_id, lower(repository), number);
CREATE INDEX IF NOT EXISTS idx_github_issues_workspace_id ON public.github_issues(workspace_id);

ALTER TABLE public.github_issues ENABLE ROW LEVEL SECURITY;

-- Written only through the functions below.
DROP POLICY IF EXISTS "GitHub issues viewable by workspace members" ON public.github_issues;
CREATE POLICY "GitHub issues viewable by workspace members"
  ON public.github_issues FOR SELECT
  USING (public.is_workspace_member(workspace_id));

-- ---------------------------------------------------------------------------
-- What people unlinked, so neither the webhook nor the description links it again
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.github_unlinks (
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('pull_request', 'issue')),
  -- Lower case: GitHub ignores case in repository names.
  repository text NOT NULL,
  number integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (item_id, kind, repository, number)
);

-- No policies: only the functions below and the webhook use it.
ALTER TABLE public.github_unlinks ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Activity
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
      'github_issue',
      'triage_change',
      'project_change'
    )
  );

-- ---------------------------------------------------------------------------
-- Linking
-- ---------------------------------------------------------------------------

-- Adds one link and returns whether that changed anything. Not callable by clients: it checks no permissions.
CREATE OR REPLACE FUNCTION public.add_github_link(
  p_workspace_id uuid,
  p_item_id uuid,
  p_kind text,
  p_repository text,
  p_number integer,
  p_moves_status boolean
)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_known public.pull_requests;
  v_added integer;
BEGIN
  IF p_kind = 'issue' THEN
    INSERT INTO public.github_issues (workspace_id, item_id, repository, number, url)
    VALUES (p_workspace_id, p_item_id, p_repository, p_number,
      'https://github.com/' || p_repository || '/issues/' || p_number)
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_added = ROW_COUNT;
    RETURN v_added > 0;
  END IF;

  -- Linking by hand what the description already linked lets it move the issue from now on.
  IF p_moves_status THEN
    UPDATE public.pull_requests SET moves_status = true, closes = true
    WHERE item_id = p_item_id AND lower(repository) = lower(p_repository) AND number = p_number AND NOT moves_status;
    IF FOUND THEN
      RETURN true;
    END IF;
  END IF;

  -- Another issue may already have this pull request with its title and state.
  SELECT * INTO v_known FROM public.pull_requests
  WHERE workspace_id = p_workspace_id AND lower(repository) = lower(p_repository) AND number = p_number
  ORDER BY (state = 'unknown'), updated_at DESC
  LIMIT 1;

  INSERT INTO public.pull_requests
    (workspace_id, item_id, repository, number, title, url, state, branch, author, closes, merged_at, moves_status)
  VALUES (
    p_workspace_id,
    p_item_id,
    coalesce(v_known.repository, p_repository),
    p_number,
    coalesce(v_known.title, 'Pull request #' || p_number),
    coalesce(v_known.url, 'https://github.com/' || p_repository || '/pull/' || p_number),
    coalesce(v_known.state, 'unknown'),
    v_known.branch,
    v_known.author,
    p_moves_status,
    v_known.merged_at,
    p_moves_status
  )
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_added = ROW_COUNT;
  RETURN v_added > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.add_github_link(uuid, uuid, text, text, integer, boolean) FROM PUBLIC, anon, authenticated;

-- Links a pull request or GitHub issue by hand. Returns false when it was already linked.
CREATE OR REPLACE FUNCTION public.link_github(p_item_id uuid, p_kind text, p_repository text, p_number integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_workspace uuid;
BEGIN
  SELECT workspace_id INTO v_workspace FROM public.items WHERE id = p_item_id;
  IF v_workspace IS NULL OR NOT public.is_workspace_member(v_workspace) THEN
    RAISE EXCEPTION 'Issue not found';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('pull_request', 'issue')
    OR p_repository IS NULL OR p_repository !~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'
    OR p_number IS NULL OR p_number < 1
  THEN
    RAISE EXCEPTION 'That isn''t a GitHub pull request or issue';
  END IF;

  DELETE FROM public.github_unlinks
  WHERE item_id = p_item_id AND kind = p_kind AND repository = lower(p_repository) AND number = p_number;

  IF NOT public.add_github_link(v_workspace, p_item_id, p_kind, p_repository, p_number, true) THEN
    RETURN false;
  END IF;
  INSERT INTO public.activity_log (item_id, user_id, action_type, from_value, to_value)
  VALUES (p_item_id, auth.uid(), CASE p_kind WHEN 'issue' THEN 'github_issue' ELSE 'pull_request' END,
    'linked', p_repository || '#' || p_number);
  RETURN true;
END;
$$;

-- Removes a link by the id of its row. Returns false when it was already gone.
CREATE OR REPLACE FUNCTION public.unlink_github(p_kind text, p_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item uuid;
  v_repository text;
  v_number integer;
BEGIN
  IF p_kind = 'issue' THEN
    DELETE FROM public.github_issues WHERE id = p_id AND public.is_workspace_member(workspace_id)
    RETURNING item_id, repository, number INTO v_item, v_repository, v_number;
  ELSE
    DELETE FROM public.pull_requests WHERE id = p_id AND public.is_workspace_member(workspace_id)
    RETURNING item_id, repository, number INTO v_item, v_repository, v_number;
  END IF;
  IF v_item IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.github_unlinks (item_id, kind, repository, number)
  VALUES (v_item, CASE p_kind WHEN 'issue' THEN 'issue' ELSE 'pull_request' END, lower(v_repository), v_number)
  ON CONFLICT DO NOTHING;
  INSERT INTO public.activity_log (item_id, user_id, action_type, from_value, to_value)
  VALUES (v_item, auth.uid(), CASE p_kind WHEN 'issue' THEN 'github_issue' ELSE 'pull_request' END,
    'unlinked', v_repository || '#' || v_number);
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.link_github(uuid, text, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.unlink_github(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_github(uuid, text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unlink_github(text, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- GitHub links in descriptions
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.github_links_in(p_text text)
RETURNS TABLE (kind text, repository text, number integer)
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT DISTINCT ON (lower(m[1]), m[3]::integer)
    CASE lower(m[2]) WHEN 'pull' THEN 'pull_request' ELSE 'issue' END,
    m[1],
    m[3]::integer
  FROM regexp_matches(
    coalesce(p_text, ''),
    'https?://(?:www\.)?github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)/(pull|issues)/([1-9][0-9]{0,8})(?![0-9])',
    'gi'
  ) AS m
  ORDER BY lower(m[1]), m[3]::integer;
$$;

-- Links what was added to a description. Taking a link out of the text doesn't unlink it.
CREATE OR REPLACE FUNCTION public.link_github_from_description()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before text := CASE WHEN TG_OP = 'UPDATE' THEN OLD.description END;
  v_link record;
BEGIN
  IF NEW.description IS NULL OR NEW.description IS NOT DISTINCT FROM v_before THEN
    RETURN NULL;
  END IF;
  FOR v_link IN
    SELECT l.* FROM public.github_links_in(NEW.description) l
    WHERE NOT EXISTS (
      SELECT 1 FROM public.github_links_in(v_before) b
      WHERE lower(b.repository) = lower(l.repository) AND b.number = l.number
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.github_unlinks u
      WHERE u.item_id = NEW.id AND u.kind = l.kind AND u.repository = lower(l.repository) AND u.number = l.number
    )
  LOOP
    IF public.add_github_link(NEW.workspace_id, NEW.id, v_link.kind, v_link.repository, v_link.number, false) THEN
      INSERT INTO public.activity_log (item_id, user_id, action_type, from_value, to_value)
      VALUES (NEW.id, auth.uid(), CASE v_link.kind WHEN 'issue' THEN 'github_issue' ELSE 'pull_request' END,
        'linked', v_link.repository || '#' || v_link.number);
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.link_github_from_description() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_link_github_from_description ON public.items;
CREATE TRIGGER trg_link_github_from_description
  AFTER INSERT OR UPDATE OF description ON public.items
  FOR EACH ROW
  EXECUTE FUNCTION public.link_github_from_description();

-- ---------------------------------------------------------------------------
-- The webhook's function (migration 0019), which now also:
--   - skips what someone unlinked
--   - leaves the status alone for links that only come from a description
--   - takes over GitHub's spelling of a repository that was linked with different capitals
-- ---------------------------------------------------------------------------

-- p_links: [{ item_id, closes, status, moves_status }], where moves_status is true when the pull
-- request itself mentions the issue, and otherwise left out to keep what the link has.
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
  v_moves boolean;
BEGIN
  PERFORM set_config(
    'plsfix.change_source',
    'GitHub: pull request ' || v_ref || CASE p_event WHEN 'merged' THEN ' was merged' WHEN 'closed' THEN ' was closed' ELSE ' was updated' END,
    true
  );

  UPDATE public.pull_requests SET repository = v_repository
  WHERE workspace_id = p_workspace_id
    AND lower(repository) = lower(v_repository)
    AND repository <> v_repository
    AND number = v_number;

  FOR v_link IN SELECT * FROM jsonb_array_elements(p_links) LOOP
    v_item := (v_link->>'item_id')::uuid;
    SELECT status INTO v_current FROM public.items WHERE id = v_item AND workspace_id = p_workspace_id;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    SELECT moves_status INTO v_moves FROM public.pull_requests
    WHERE item_id = v_item AND repository = v_repository AND number = v_number;
    v_linked := FOUND;
    v_moves := coalesce((v_link->>'moves_status')::boolean, v_moves, true);

    IF NOT v_linked AND EXISTS (
      SELECT 1 FROM public.github_unlinks
      WHERE item_id = v_item AND kind = 'pull_request' AND repository = lower(v_repository) AND number = v_number
    ) THEN
      CONTINUE;
    END IF;

    INSERT INTO public.pull_requests
      (workspace_id, item_id, repository, number, title, url, state, branch, author, closes, merged_at, moves_status)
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
      (p_pull_request->>'merged_at')::timestamptz,
      v_moves
    )
    ON CONFLICT (item_id, repository, number) DO UPDATE SET
      title = EXCLUDED.title,
      url = EXCLUDED.url,
      state = EXCLUDED.state,
      branch = EXCLUDED.branch,
      author = EXCLUDED.author,
      closes = EXCLUDED.closes,
      merged_at = EXCLUDED.merged_at,
      moves_status = EXCLUDED.moves_status,
      updated_at = NOW();

    IF NOT v_linked THEN
      INSERT INTO public.activity_log (item_id, user_id, action_type, from_value, to_value)
      VALUES (v_item, NULL, 'pull_request', 'linked', v_ref);
    ELSIF p_event IS NOT NULL THEN
      INSERT INTO public.activity_log (item_id, user_id, action_type, from_value, to_value)
      VALUES (v_item, NULL, 'pull_request', p_event, v_ref);
    END IF;

    v_status := nullif(v_link->>'status', '');
    IF v_moves
      AND v_status IS NOT NULL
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

-- ---------------------------------------------------------------------------
-- Link what existing descriptions already mention, without filling everyone's activity
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  PERFORM public.add_github_link(i.workspace_id, i.id, l.kind, l.repository, l.number, false)
  FROM public.items i
  CROSS JOIN LATERAL public.github_links_in(i.description) l
  WHERE i.description ILIKE '%github.com/%'
    AND NOT EXISTS (
      SELECT 1 FROM public.github_unlinks u
      WHERE u.item_id = i.id AND u.kind = l.kind AND u.repository = lower(l.repository) AND u.number = l.number
    );
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'github_issues'
    )
  THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.github_issues;
  END IF;
END;
$$;
