-- People joining through an invite get exactly the role and company the invite grants.
-- Before this, an invitee could insert their own membership as an admin.

DROP POLICY IF EXISTS "Workspace members insertable by accepted invite" ON public.workspace_members;
CREATE POLICY "Workspace members insertable by accepted invite"
  ON public.workspace_members FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.workspace_invites inv
      WHERE inv.workspace_id = workspace_members.workspace_id
        AND lower(inv.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
        AND inv.accepted_at IS NULL
        AND (
          inv.expires_at IS NULL
          OR inv.expires_at > NOW()
        )
        AND workspace_members.role = inv.role
        AND (
          workspace_members.company_id IS NULL
          OR workspace_members.company_id = COALESCE(
            inv.company_id,
            public.resolve_company_for_email(inv.workspace_id, inv.email)
          )
        )
    )
  );
