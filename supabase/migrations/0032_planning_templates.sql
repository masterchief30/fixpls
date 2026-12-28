-- Document and project templates, beside the issue templates from migration 0017.
--   * A document template prefills a new document with a title and Markdown content.
--   * A project template prefills a new project with a summary and overview, and lists the
--     documents the project starts with. `{{project}}` in its text is replaced by the project name.
-- Members of a workspace can manage its templates, as they can with issue templates.

-- ---------------------------------------------------------------------------
-- Document templates
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.document_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) > 0),
  -- The title a new document gets. Empty means the document's title is left to the caller.
  title text NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_templates_workspace_id ON public.document_templates(workspace_id);

DROP TRIGGER IF EXISTS tr_document_templates_updated_at ON public.document_templates;
CREATE TRIGGER tr_document_templates_updated_at
  BEFORE UPDATE ON public.document_templates
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.document_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Document templates viewable by workspace members" ON public.document_templates;
CREATE POLICY "Document templates viewable by workspace members"
  ON public.document_templates FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Document templates addable by workspace members" ON public.document_templates;
CREATE POLICY "Document templates addable by workspace members"
  ON public.document_templates FOR INSERT
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Document templates editable by workspace members" ON public.document_templates;
CREATE POLICY "Document templates editable by workspace members"
  ON public.document_templates FOR UPDATE
  USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Document templates deletable by workspace members" ON public.document_templates;
CREATE POLICY "Document templates deletable by workspace members"
  ON public.document_templates FOR DELETE
  USING (public.is_workspace_member(workspace_id));

-- ---------------------------------------------------------------------------
-- Project templates
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.project_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) > 0),
  summary text,
  description text,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_project_templates_workspace_id ON public.project_templates(workspace_id);

DROP TRIGGER IF EXISTS tr_project_templates_updated_at ON public.project_templates;
CREATE TRIGGER tr_project_templates_updated_at
  BEFORE UPDATE ON public.project_templates
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.project_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Project templates viewable by workspace members" ON public.project_templates;
CREATE POLICY "Project templates viewable by workspace members"
  ON public.project_templates FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Project templates addable by workspace members" ON public.project_templates;
CREATE POLICY "Project templates addable by workspace members"
  ON public.project_templates FOR INSERT
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Project templates editable by workspace members" ON public.project_templates;
CREATE POLICY "Project templates editable by workspace members"
  ON public.project_templates FOR UPDATE
  USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Project templates deletable by workspace members" ON public.project_templates;
CREATE POLICY "Project templates deletable by workspace members"
  ON public.project_templates FOR DELETE
  USING (public.is_workspace_member(workspace_id));

-- The documents a project starts with. They are copied into the new project, not linked,
-- so editing or deleting a template never changes a project that used it.
CREATE TABLE IF NOT EXISTS public.project_template_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.project_templates(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  title text NOT NULL CHECK (char_length(btrim(title)) > 0),
  content text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_project_template_documents_template_id
  ON public.project_template_documents(template_id);
CREATE INDEX IF NOT EXISTS idx_project_template_documents_workspace_id
  ON public.project_template_documents(workspace_id);

-- The workspace is the template's own, whatever the client sent.
CREATE OR REPLACE FUNCTION public.set_workspace_from_project_template()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  SELECT workspace_id INTO NEW.workspace_id FROM public.project_templates WHERE id = NEW.template_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_project_template_documents_workspace ON public.project_template_documents;
CREATE TRIGGER trg_project_template_documents_workspace
  BEFORE INSERT OR UPDATE OF template_id, workspace_id ON public.project_template_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.set_workspace_from_project_template();

ALTER TABLE public.project_template_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Project template documents viewable by workspace members" ON public.project_template_documents;
CREATE POLICY "Project template documents viewable by workspace members"
  ON public.project_template_documents FOR SELECT
  USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Project template documents addable by workspace members" ON public.project_template_documents;
CREATE POLICY "Project template documents addable by workspace members"
  ON public.project_template_documents FOR INSERT
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Project template documents editable by workspace members" ON public.project_template_documents;
CREATE POLICY "Project template documents editable by workspace members"
  ON public.project_template_documents FOR UPDATE
  USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "Project template documents deletable by workspace members" ON public.project_template_documents;
CREATE POLICY "Project template documents deletable by workspace members"
  ON public.project_template_documents FOR DELETE
  USING (public.is_workspace_member(workspace_id));

-- ---------------------------------------------------------------------------
-- Realtime, when it is enabled
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  v_table text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RETURN;
  END IF;
  FOREACH v_table IN ARRAY ARRAY['document_templates', 'project_templates', 'project_template_documents'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END;
$$;
