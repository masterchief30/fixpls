-- A signed delivery can precede the first link. Keep only state and timestamps
-- for unlinked PRs, never private titles, branches, authors or descriptions.
CREATE TABLE public.github_pr_states (
  workspace_id uuid NOT NULL REFERENCES public.github_integrations(workspace_id) ON DELETE CASCADE,
  repository text NOT NULL,
  number integer NOT NULL,
  state text NOT NULL,
  merged_at timestamptz,
  github_updated_at timestamptz,
  PRIMARY KEY (workspace_id, repository, number)
);
ALTER TABLE public.github_pr_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.github_pr_states FROM PUBLIC, anon, authenticated;

INSERT INTO public.github_pr_states
SELECT DISTINCT ON (p.workspace_id, lower(p.repository), p.number)
  p.workspace_id, lower(p.repository), p.number, p.state, p.merged_at, NULL::timestamptz
FROM public.pull_requests p JOIN public.github_integrations g USING (workspace_id)
WHERE p.state <> 'unknown'
ORDER BY p.workspace_id, lower(p.repository), p.number, (p.state = 'merged') DESC, p.updated_at DESC;

ALTER FUNCTION public.github_record_pull_request(uuid, jsonb, jsonb, text) RENAME TO github_apply_pull_request;
CREATE FUNCTION public.github_record_pull_request(
  p_workspace_id uuid, p_pull_request jsonb, p_links jsonb, p_event text
) RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  INSERT INTO public.github_pr_states AS prior
  VALUES (p_workspace_id, lower(p_pull_request->>'repository'), (p_pull_request->>'number')::integer,
    p_pull_request->>'state', (p_pull_request->>'merged_at')::timestamptz,
    (p_pull_request->>'updated_at')::timestamptz)
  ON CONFLICT (workspace_id, repository, number) DO UPDATE SET
    state = excluded.state, merged_at = excluded.merged_at, github_updated_at = excluded.github_updated_at
  WHERE prior.state <> 'merged' AND (
    excluded.state = 'merged' OR prior.github_updated_at IS NULL
    OR excluded.github_updated_at >= prior.github_updated_at
  );
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.github_apply_pull_request(p_workspace_id, p_pull_request, p_links, p_event);
END;
$$;
REVOKE ALL ON FUNCTION public.github_record_pull_request(uuid,jsonb,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.github_record_pull_request(uuid,jsonb,jsonb,text) TO service_role;

-- A PR explicitly named in the issue title and linked in its description
-- represents the work itself. Keep incidental description links reference-only.
CREATE FUNCTION public.title_names_pr(title text, num integer)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT title ~* ('\mPR[[:space:]]*#?' || num || '\M')
$$;

UPDATE public.pull_requests p SET moves_status = true, closes = true
FROM public.items i WHERE i.id = p.item_id AND NOT p.moves_status
  AND public.title_names_pr(i.title, p.number);

ALTER FUNCTION public.add_github_link(uuid,uuid,text,text,integer,boolean) RENAME TO insert_github_link;
CREATE FUNCTION public.add_github_link(
  p_workspace_id uuid, p_item_id uuid, p_kind text, p_repository text, p_number integer, p_moves_status boolean
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_moves boolean;
  v_current text;
  v_target text;
  v_state public.github_pr_states;
BEGIN
  IF p_kind = 'issue' THEN
    RETURN public.insert_github_link(p_workspace_id,p_item_id,p_kind,p_repository,p_number,p_moves_status);
  END IF;
  SELECT status, p_moves_status OR public.title_names_pr(title, p_number)
    INTO v_current, v_moves FROM public.items
    WHERE id = p_item_id AND workspace_id = p_workspace_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT public.insert_github_link(p_workspace_id,p_item_id,p_kind,p_repository,p_number,v_moves) THEN
    RETURN false;
  END IF;

  SELECT * INTO v_state FROM public.github_pr_states
    WHERE workspace_id = p_workspace_id AND repository = lower(p_repository) AND number = p_number;
  IF NOT FOUND THEN RETURN true; END IF;
  UPDATE public.pull_requests SET state = v_state.state, merged_at = v_state.merged_at
    WHERE item_id = p_item_id AND lower(repository) = lower(p_repository) AND number = p_number;

  -- Only catch up completed work. Never reopen completed or canceled issues.
  IF v_moves AND v_state.state = 'merged'
    AND v_current !~* '(cancel|won.?t|duplicate|reject|done|fixed|complete|resolved|verified|shipped|released|closed)'
  THEN
    SELECT s.name INTO v_target FROM public.github_integrations g
      JOIN public.statuses s ON s.workspace_id = g.workspace_id AND s.name = g.merge_status
      WHERE g.workspace_id = p_workspace_id
        AND s.name ~* '(done|fixed|complete|resolved|verified|shipped|released|closed)';
    IF v_target IS NOT NULL THEN
      UPDATE public.items SET status = v_target WHERE id = p_item_id;
      INSERT INTO public.activity_log(item_id,user_id,action_type,from_value,to_value)
        VALUES (p_item_id,NULL,'status_change',v_current,v_target);
    END IF;
  END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.add_github_link(uuid,uuid,text,text,integer,boolean) FROM PUBLIC, anon, authenticated;
