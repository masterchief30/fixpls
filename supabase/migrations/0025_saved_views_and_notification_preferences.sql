-- Saved views, and per-person notification preferences with inbox archive and snooze. Production
-- already had these; this file records them, so running it there changes nothing.

-- ---------------------------------------------------------------------------
-- Saved views: private to their owner unless shared with the workspace
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.saved_views (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text CHECK (id ~ '^[a-zA-Z0-9_-]{1,80}$'),
  workspace_id uuid NOT NULL,
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL CHECK (char_length(btrim(name)) >= 1 AND char_length(btrim(name)) <= 60),
  shared boolean NOT NULL DEFAULT false,
  view_state jsonb NOT NULL
    CHECK (jsonb_typeof(view_state) = 'object' AND octet_length(view_state::text) <= 65536),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, owner_id) REFERENCES public.workspace_members(workspace_id, user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_saved_views_workspace_created ON public.saved_views(workspace_id, created_at);

CREATE OR REPLACE FUNCTION public.protect_saved_view_identity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.workspace_id <> OLD.workspace_id OR NEW.id <> OLD.id OR NEW.owner_id <> OLD.owner_id THEN
    RAISE EXCEPTION 'Cannot change a saved view''s identity';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_protect_saved_view_identity ON public.saved_views;
CREATE TRIGGER tr_protect_saved_view_identity
  BEFORE UPDATE ON public.saved_views
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_saved_view_identity();

ALTER TABLE public.saved_views ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.saved_views FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_views TO authenticated;

DROP POLICY IF EXISTS "Members see their own and shared views" ON public.saved_views;
CREATE POLICY "Members see their own and shared views"
  ON public.saved_views FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id) AND (owner_id = auth.uid() OR shared));

DROP POLICY IF EXISTS "Members create their own views" ON public.saved_views;
CREATE POLICY "Members create their own views"
  ON public.saved_views FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid() AND public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Owners edit their views" ON public.saved_views;
CREATE POLICY "Owners edit their views"
  ON public.saved_views FOR UPDATE TO authenticated
  USING (owner_id = auth.uid() AND public.is_workspace_member(workspace_id))
  WITH CHECK (owner_id = auth.uid() AND public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Owners delete their views" ON public.saved_views;
CREATE POLICY "Owners delete their views"
  ON public.saved_views FOR DELETE TO authenticated
  USING (owner_id = auth.uid() AND public.is_workspace_member(workspace_id));

-- ---------------------------------------------------------------------------
-- Notification preferences: where each type of notification goes. No row means inbox only.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  type text NOT NULL CHECK (type IN ('assigned', 'mentioned', 'commented', 'status_changed')),
  inbox boolean NOT NULL DEFAULT true,
  email boolean NOT NULL DEFAULT false,
  PRIMARY KEY (workspace_id, user_id, type),
  FOREIGN KEY (workspace_id, user_id) REFERENCES public.workspace_members(workspace_id, user_id) ON DELETE CASCADE
);

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members manage their own notification preferences" ON public.notification_preferences;
CREATE POLICY "Members manage their own notification preferences"
  ON public.notification_preferences FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.is_workspace_member(workspace_id))
  WITH CHECK (user_id = auth.uid() AND public.is_workspace_member(workspace_id));

-- ---------------------------------------------------------------------------
-- Notifications: archive, snooze, and the preferences that applied when each was written
-- ---------------------------------------------------------------------------

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS snoozed_until timestamptz,
  ADD COLUMN IF NOT EXISTS in_app boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_requested boolean NOT NULL DEFAULT false;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_one_folder;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_one_folder CHECK (archived_at IS NULL OR snoozed_until IS NULL);

-- Recipients may only mark notifications read, archive them or snooze them.
REVOKE UPDATE ON public.notifications FROM anon, authenticated;
GRANT UPDATE (read_at, archived_at, snoozed_until) ON public.notifications TO authenticated;

DROP POLICY IF EXISTS "Notifications viewable by their recipient" ON public.notifications;
CREATE POLICY "Notifications viewable by their recipient"
  ON public.notifications FOR SELECT
  USING (user_id = auth.uid() AND in_app AND public.is_workspace_member(workspace_id));

CREATE OR REPLACE FUNCTION public.apply_notification_preferences()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  pref public.notification_preferences%ROWTYPE;
BEGIN
  SELECT * INTO pref FROM public.notification_preferences
    WHERE workspace_id = NEW.workspace_id AND user_id = NEW.user_id AND type = NEW.type;
  IF FOUND THEN
    IF NOT pref.inbox AND NOT pref.email THEN RETURN NULL; END IF;
    NEW.in_app := pref.inbox;
    NEW.email_requested := pref.email;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_apply_notification_preferences ON public.notifications;
CREATE TRIGGER trg_apply_notification_preferences
  BEFORE INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.apply_notification_preferences();

-- Who to email about a notification, if they asked for email. For the server only: it reads addresses.
CREATE OR REPLACE FUNCTION public.notification_email_target(p_notification_id uuid)
RETURNS TABLE(recipient text, workspace_id uuid, issue_number integer, event_type text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.email::text, n.workspace_id, i.item_number::integer, n.type
    FROM public.notifications n
    JOIN public.notification_preferences p
      ON (p.workspace_id, p.user_id, p.type) = (n.workspace_id, n.user_id, n.type)
    JOIN public.items i ON i.id = n.item_id AND i.workspace_id = n.workspace_id
    JOIN auth.users u ON u.id = n.user_id
    WHERE n.id = p_notification_id AND n.email_requested AND p.email
      AND u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL
      AND n.created_at > now() - interval '24 hours';
$$;

REVOKE ALL ON FUNCTION public.apply_notification_preferences() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notification_email_target(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'saved_views'
    )
  THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.saved_views;
  END IF;
END;
$$;
