-- Member management: add existing accounts straight away, keep at least one admin per workspace,
-- clean up after removed members, and only show profiles to people who share a workspace.

-- ---------------------------------------------------------------------------
-- Adding people who already have an account
-- ---------------------------------------------------------------------------

-- Returns {"status": "added" | "already_member" | "no_account", "user_id": ...}. Admins only.
CREATE OR REPLACE FUNCTION public.add_existing_workspace_member(
  p_workspace_id uuid,
  p_email text,
  p_role text DEFAULT 'member',
  p_company_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := lower(trim(coalesce(p_email, '')));
  v_user_id uuid;
BEGIN
  IF NOT public.is_workspace_admin(p_workspace_id) THEN
    RAISE EXCEPTION 'Only workspace admins can add members' USING ERRCODE = '42501';
  END IF;
  IF p_role NOT IN ('admin', 'member') THEN
    RAISE EXCEPTION 'Unknown role %', p_role USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_user_id FROM auth.users WHERE lower(email) = v_email LIMIT 1;
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('status', 'no_account');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.workspace_members WHERE workspace_id = p_workspace_id AND user_id = v_user_id
  ) THEN
    RETURN jsonb_build_object('status', 'already_member', 'user_id', v_user_id);
  END IF;

  INSERT INTO public.workspace_members (workspace_id, user_id, role, company_id)
  VALUES (
    p_workspace_id,
    v_user_id,
    p_role,
    coalesce(p_company_id, public.resolve_company_for_email(p_workspace_id, v_email))
  );

  UPDATE public.workspace_invites
  SET accepted_at = NOW(), accepted_by = v_user_id
  WHERE workspace_id = p_workspace_id
    AND lower(email) = v_email
    AND accepted_at IS NULL;

  RETURN jsonb_build_object('status', 'added', 'user_id', v_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.add_existing_workspace_member(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_existing_workspace_member(uuid, text, text, uuid) TO authenticated;

-- When each member last signed in. Admins only.
CREATE OR REPLACE FUNCTION public.workspace_member_sign_ins(p_workspace_id uuid)
RETURNS TABLE (user_id uuid, last_sign_in_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT wm.user_id, u.last_sign_in_at
  FROM public.workspace_members wm
  JOIN auth.users u ON u.id = wm.user_id
  WHERE wm.workspace_id = p_workspace_id
    AND public.is_workspace_admin(p_workspace_id);
$$;

REVOKE ALL ON FUNCTION public.workspace_member_sign_ins(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.workspace_member_sign_ins(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Every workspace keeps at least one admin
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.keep_a_workspace_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.role <> 'admin'
    OR (TG_OP = 'UPDATE' AND NEW.role = 'admin' AND NEW.workspace_id = OLD.workspace_id) THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  -- Deleting the workspace or the account removes memberships by cascade.
  IF NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id)
    OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = OLD.user_id) THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.workspace_members
    WHERE workspace_id = OLD.workspace_id
      AND role = 'admin'
      AND user_id <> OLD.user_id
  ) THEN
    RAISE EXCEPTION 'A workspace needs at least one admin' USING ERRCODE = 'P0001';
  END IF;
  RETURN coalesce(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS tr_workspace_members_keep_admin ON public.workspace_members;
CREATE TRIGGER tr_workspace_members_keep_admin
  BEFORE UPDATE OF role, workspace_id OR DELETE ON public.workspace_members
  FOR EACH ROW
  EXECUTE FUNCTION public.keep_a_workspace_admin();

-- ---------------------------------------------------------------------------
-- Removing a member
-- ---------------------------------------------------------------------------

-- A pending invite would add them straight back on their next sign-in.
CREATE OR REPLACE FUNCTION public.clean_up_removed_member()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.workspace_invites
  WHERE workspace_id = OLD.workspace_id
    AND accepted_at IS NULL
    AND lower(email) = (SELECT lower(email) FROM auth.users WHERE id = OLD.user_id);
  DELETE FROM public.notifications WHERE workspace_id = OLD.workspace_id AND user_id = OLD.user_id;
  DELETE FROM public.item_subscriptions WHERE workspace_id = OLD.workspace_id AND user_id = OLD.user_id;
  DELETE FROM public.item_favorites WHERE workspace_id = OLD.workspace_id AND user_id = OLD.user_id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS tr_workspace_members_clean_up ON public.workspace_members;
CREATE TRIGGER tr_workspace_members_clean_up
  AFTER DELETE ON public.workspace_members
  FOR EACH ROW
  EXECUTE FUNCTION public.clean_up_removed_member();

-- ---------------------------------------------------------------------------
-- Profiles: only visible to people who share a workspace
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_items_created_by ON public.items(created_by);
CREATE INDEX IF NOT EXISTS idx_comments_user_id ON public.comments(user_id);
CREATE INDEX IF NOT EXISTS idx_activity_log_user_id ON public.activity_log(user_id);

-- Former members stay visible where they still appear in a workspace's issues, comments or history.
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
        )
    );
$$;

GRANT EXECUTE ON FUNCTION public.can_see_profile(uuid) TO authenticated;

DROP POLICY IF EXISTS "Profiles are viewable by everyone" ON public.profiles;
DROP POLICY IF EXISTS "Profiles viewable by people who share a workspace" ON public.profiles;
CREATE POLICY "Profiles viewable by people who share a workspace"
  ON public.profiles FOR SELECT
  USING (public.can_see_profile(id));
