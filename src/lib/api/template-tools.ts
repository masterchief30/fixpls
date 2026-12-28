import { priorityLabel } from "@/lib/tracker";
import type {
  DocumentTemplate,
  IssueTemplate,
  ProjectTemplate,
  ProjectTemplateDocument,
} from "@/lib/types";
import {
  TEMPLATE_ARG,
  TEMPLATE_KIND_ARG,
  ToolError,
  WORKSPACE_ARG,
  check,
  clearableText,
  compact,
  findComponent,
  findLabel,
  findStatus,
  has,
  idFrom,
  optionalText,
  parsePriority,
  personLabel,
  requiredText,
  workspaceFor,
  type Args,
  type Tool,
  type ToolContext,
  type Workspace,
} from "./core";

/** Tools for issue, document and project templates, and helpers for applying them. */

export const TEMPLATE_KINDS = ["issue", "document", "project"] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

type TemplateRow = IssueTemplate | DocumentTemplate | ProjectTemplate;

const TABLES = {
  issue: "issue_templates",
  document: "document_templates",
  project: "project_templates",
} as const;

function parseKind(value: string | undefined, required: boolean): TemplateKind | undefined {
  if (!value) {
    if (required) throw new ToolError(`"kind" is required: one of ${TEMPLATE_KINDS.join(", ")}`);
    return undefined;
  }
  const lower = value.toLowerCase();
  if (!TEMPLATE_KINDS.includes(lower as TemplateKind)) {
    throw new ToolError(`"kind" must be one of: ${TEMPLATE_KINDS.join(", ")}`);
  }
  return lower as TemplateKind;
}

/** Document text is kept as it was sent: leading and trailing spaces can matter in Markdown. */
function readContent(args: Args) {
  const value = args.content;
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new ToolError('"content" must be text');
  return value;
}

function defined<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

async function rowsNamed(ctx: ToolContext, ws: Workspace, kind: TemplateKind, ref: string): Promise<TemplateRow[]> {
  const table = TABLES[kind];
  const id = idFrom(ref);
  if (id) {
    const { data, error } = await ctx.supabase.from(table).select("*").eq("id", id).eq("workspace_id", ws.id).maybeSingle();
    if (error) throw new ToolError(`Couldn't load the ${kind} template: ${error.message}`);
    return data ? [data as TemplateRow] : [];
  }
  const { data, error } = await ctx.supabase.from(table).select("*").eq("workspace_id", ws.id).order("name");
  if (error) throw new ToolError(`Couldn't load ${kind} templates: ${error.message}`);
  return (data as TemplateRow[]).filter((row) => row.name.toLowerCase() === ref.toLowerCase());
}

async function findTemplateOfKind<K extends TemplateKind>(
  ctx: ToolContext,
  ws: Workspace,
  kind: K,
  ref: string
): Promise<K extends "issue" ? IssueTemplate : K extends "document" ? DocumentTemplate : ProjectTemplate> {
  const rows = await rowsNamed(ctx, ws, kind, ref);
  if (rows.length === 1) return rows[0] as never;
  if (rows.length > 1) {
    throw new ToolError(
      `More than one ${kind} template is called "${ref}". Use an id: ${rows.map((row) => row.id).join(", ")}`
    );
  }
  const all = check(
    await ctx.supabase.from(TABLES[kind]).select("name").eq("workspace_id", ws.id).order("name"),
    `Couldn't load ${kind} templates`
  ) as { name: string }[];
  const names = all.slice(0, 30).map((row) => row.name);
  const more = all.length > names.length ? `, and ${all.length - names.length} more` : "";
  throw new ToolError(
    `No ${kind} template "${ref}" in ${ws.name}. There: ${names.join(", ") || "none yet"}${more}`
  );
}

async function loadTemplateDocuments(ctx: ToolContext, templateId: string) {
  return check(
    await ctx.supabase
      .from("project_template_documents")
      .select("*")
      .eq("template_id", templateId)
      .order("position")
      .order("created_at"),
    "Couldn't load the project template's documents"
  ) as ProjectTemplateDocument[];
}

async function resolveTemplate(
  ctx: ToolContext,
  ws: Workspace,
  args: Args
): Promise<{ kind: TemplateKind; row: TemplateRow }> {
  const ref = requiredText(args, "template");
  const kind = parseKind(optionalText(args, "kind"), false);
  if (kind) return { kind, row: await findTemplateOfKind(ctx, ws, kind, ref) };
  const found: { kind: TemplateKind; row: TemplateRow }[] = [];
  for (const candidate of TEMPLATE_KINDS) {
    for (const row of await rowsNamed(ctx, ws, candidate, ref)) found.push({ kind: candidate, row });
  }
  if (found.length === 1) return found[0];
  if (found.length > 1) {
    const options = found.map(({ kind: k, row }) => `${k} ${row.id}`).join(", ");
    throw new ToolError(`More than one template matches "${ref}" (${options}). Pass "kind", and an id if two of a kind share the name.`);
  }
  const kinds: string[] = [];
  for (const candidate of TEMPLATE_KINDS) {
    const rows = check(
      await ctx.supabase.from(TABLES[candidate]).select("name").eq("workspace_id", ws.id).order("name"),
      `Couldn't load ${candidate} templates`
    ) as { name: string }[];
    if (rows.length > 0) kinds.push(`${candidate}: ${rows.slice(0, 20).map((row) => row.name).join(", ")}`);
  }
  throw new ToolError(`No template "${ref}" in ${ws.name}.${kinds.length ? ` Templates — ${kinds.join("; ")}` : " No templates yet."}`);
}

function issueSummary(ws: Workspace, template: IssueTemplate) {
  return compact({
    kind: "issue",
    id: template.id,
    name: template.name,
    title: template.title,
    status: template.status,
    priority: template.priority ? priorityLabel(template.priority) : null,
    label: ws.labels.find((label) => label.id === template.category_id)?.name,
    component: ws.components.find((component) => component.id === template.component_id)?.name,
  });
}

function summarize(
  ws: Workspace,
  kind: TemplateKind,
  row: TemplateRow,
  documents: ProjectTemplateDocument[] = []
) {
  if (kind === "issue") return issueSummary(ws, row as IssueTemplate);
  if (kind === "document") {
    const template = row as DocumentTemplate;
    return compact({ kind, id: template.id, name: template.name, title: template.title });
  }
  const template = row as ProjectTemplate;
  return compact({
    kind,
    id: template.id,
    name: template.name,
    summary: template.summary,
    documents: documents.map((doc) => doc.title),
  });
}

async function describe(
  ctx: ToolContext,
  ws: Workspace,
  kind: TemplateKind,
  row: TemplateRow
): Promise<Record<string, unknown>> {
  const base = {
    ...summarize(ws, kind, row),
    workspace: ws.name,
    created_by: personLabel(ws, row.created_by),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (kind === "issue") {
    const template = row as IssueTemplate;
    return compact({ ...base, description: template.description });
  }
  if (kind === "document") {
    const template = row as DocumentTemplate;
    return { ...base, content: template.content };
  }
  const template = row as ProjectTemplate;
  const documents = await loadTemplateDocuments(ctx, template.id);
  return {
    ...base,
    description: template.description,
    documents: documents.map((doc) => ({ title: doc.title, content: doc.content })),
  };
}

function issueTemplateFields(ctx: ToolContext, ws: Workspace, args: Args) {
  const fields: Record<string, unknown> = {};
  if (has(args, "title")) fields.title = optionalText(args, "title") ?? "";
  if (has(args, "description")) fields.description = clearableText(args, "description") ?? null;
  const status = clearableText(args, "status");
  if (status !== undefined) fields.status = status === null ? null : findStatus(ws, status);
  if (has(args, "priority")) fields.priority = parsePriority(args.priority);
  const label = clearableText(args, "label");
  if (label !== undefined) fields.category_id = label === null ? null : findLabel(ws, label).id;
  const component = clearableText(args, "component");
  if (component !== undefined) fields.component_id = component === null ? null : findComponent(ws, component).id;
  return fields;
}

function documentTemplateFields(args: Args) {
  const fields: Record<string, unknown> = {};
  if (has(args, "title")) fields.title = optionalText(args, "title") ?? "";
  if (has(args, "content")) fields.content = readContent(args) ?? "";
  return fields;
}

function projectTemplateFields(args: Args) {
  return defined({
    summary: has(args, "summary") ? clearableText(args, "summary") ?? null : undefined,
    description: has(args, "description") ? clearableText(args, "description") ?? null : undefined,
  });
}

function readTemplateDocuments(args: Args): { title: string; content: string }[] | undefined {
  if (!has(args, "documents")) return undefined;
  const value = args.documents;
  if (value === null) return [];
  if (!Array.isArray(value)) throw new ToolError('"documents" must be a list of { "title", "content" }');
  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new ToolError(`documents[${index}] must be an object with a "title" and optional "content"`);
    }
    const doc = entry as Record<string, unknown>;
    const title = typeof doc.title === "string" ? doc.title.trim() : "";
    if (!title) throw new ToolError(`documents[${index}].title is required`);
    if (doc.content !== undefined && doc.content !== null && typeof doc.content !== "string") {
      throw new ToolError(`documents[${index}].content must be text`);
    }
    return { title, content: typeof doc.content === "string" ? doc.content : "" };
  });
}

async function saveTemplateDocuments(
  ctx: ToolContext,
  ws: Workspace,
  templateId: string,
  documents: { title: string; content: string }[]
) {
  const { error } = await ctx.supabase.from("project_template_documents").delete().eq("template_id", templateId);
  if (error) throw new ToolError(`Couldn't replace the project template's documents: ${error.message}`);
  if (documents.length === 0) return;
  const rows = documents.map((doc, position) => ({
    template_id: templateId,
    workspace_id: ws.id,
    position,
    title: doc.title,
    content: doc.content,
  }));
  const { error: insertError } = await ctx.supabase.from("project_template_documents").insert(rows);
  if (insertError) throw new ToolError(`Couldn't save the project template's documents: ${insertError.message}`);
}

// ---------------------------------------------------------------------------
// Applying templates
// ---------------------------------------------------------------------------

export async function resolveIssueTemplate(ctx: ToolContext, ws: Workspace, args: Args) {
  const ref = optionalText(args, "template");
  return ref ? findTemplateOfKind(ctx, ws, "issue", ref) : undefined;
}

export async function resolveDocumentTemplate(ctx: ToolContext, ws: Workspace, args: Args) {
  const ref = optionalText(args, "template");
  return ref ? findTemplateOfKind(ctx, ws, "document", ref) : undefined;
}

export async function resolveProjectTemplate(ctx: ToolContext, ws: Workspace, args: Args) {
  const ref = optionalText(args, "template");
  if (!ref) return undefined;
  const template = await findTemplateOfKind(ctx, ws, "project", ref);
  return { template, documents: await loadTemplateDocuments(ctx, template.id) };
}

/** Replaces `{{project}}` (or `{{name}}`) in text copied from a project template. */
export function fillProjectTemplate(text: string | null | undefined, projectName: string): string | null {
  if (text === null || text === undefined) return null;
  return text.replace(/\{\{\s*(?:project|name)\s*\}\}/gi, projectName);
}

export const TEMPLATE_TOOLS: Tool[] = [
  {
    name: "list_templates",
    title: "List templates",
    description:
      "A workspace's templates for issues, documents and projects. Projects show the titles of the documents they start with; " +
      "read the full template with get_template. Use a template with create_issue, create_document or create_project.",
    inputSchema: {
      type: "object",
      properties: { workspace: WORKSPACE_ARG, kind: TEMPLATE_KIND_ARG },
    },
    readOnly: true,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const kind = parseKind(optionalText(args, "kind"), false);
      const wanted = kind ? [kind] : [...TEMPLATE_KINDS];
      const [issueRows, documentRows, projectRows, projectDocs] = await Promise.all([
        wanted.includes("issue")
          ? ctx.supabase.from("issue_templates").select("*").eq("workspace_id", ws.id).order("name")
          : Promise.resolve({ data: [], error: null }),
        wanted.includes("document")
          ? ctx.supabase.from("document_templates").select("*").eq("workspace_id", ws.id).order("name")
          : Promise.resolve({ data: [], error: null }),
        wanted.includes("project")
          ? ctx.supabase.from("project_templates").select("*").eq("workspace_id", ws.id).order("name")
          : Promise.resolve({ data: [], error: null }),
        wanted.includes("project")
          ? ctx.supabase
              .from("project_template_documents")
              .select("*")
              .eq("workspace_id", ws.id)
              .order("position")
              .order("created_at")
          : Promise.resolve({ data: [], error: null }),
      ]);
      const issues = check(issueRows, "Couldn't load issue templates") as IssueTemplate[];
      const documents = check(documentRows, "Couldn't load document templates") as DocumentTemplate[];
      const projects = check(projectRows, "Couldn't load project templates") as ProjectTemplate[];
      const docs = check(projectDocs, "Couldn't load project templates") as ProjectTemplateDocument[];
      const templates = [
        ...issues.map((row) => summarize(ws, "issue", row)),
        ...documents.map((row) => summarize(ws, "document", row)),
        ...projects.map((row) =>
          summarize(
            ws,
            "project",
            row,
            docs.filter((doc) => doc.template_id === row.id)
          )
        ),
      ].sort((a, b) => String(a.kind).localeCompare(String(b.kind)) || String(a.name).localeCompare(String(b.name)));
      return { workspace: ws.name, templates };
    },
  },
  {
    name: "get_template",
    title: "Get template",
    description:
      "One template in full: an issue template's description and properties, a document template's Markdown content, or a " +
      "project template's overview and documents. Use it with create_issue, create_document or create_project.",
    inputSchema: {
      type: "object",
      properties: { workspace: WORKSPACE_ARG, template: TEMPLATE_ARG, kind: TEMPLATE_KIND_ARG },
      required: ["template"],
    },
    readOnly: true,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const { kind, row } = await resolveTemplate(ctx, ws, args);
      return describe(ctx, ws, kind, row);
    },
  },
  {
    name: "create_template",
    title: "Create template",
    description:
      "Creates a template for issues, documents or projects. `kind` decides which fields matter: issue uses title, description, " +
      "status, priority, label and component; document uses title and content (Markdown); project uses summary, description and " +
      "documents (a list of { title, content }). `{{project}}` in a project template is replaced by the new project's name.",
    inputSchema: {
      type: "object",
      properties: {
        workspace: WORKSPACE_ARG,
        kind: TEMPLATE_KIND_ARG,
        name: { type: "string", description: "The template's name, e.g. Spec or Launch" },
        title: { type: "string", description: "Issue template: default issue title. Document template: default document title." },
        description: { type: "string", description: "Issue or project template: Markdown description" },
        content: { type: "string", description: "Document template: Markdown content" },
        status: { type: "string", description: "Issue template: default status (a workspace status name)" },
        priority: { type: "string", enum: ["urgent", "high", "medium", "low", "none"], description: "Issue template default" },
        label: { type: "string", description: "Issue template: default label name" },
        component: { type: "string", description: "Issue template: default component name" },
        summary: { type: "string", description: "Project template: one line shown in lists" },
        documents: {
          type: "array",
          description: "Project template: documents the new project starts with",
          items: {
            type: "object",
            properties: { title: { type: "string" }, content: { type: "string", description: "Markdown" } },
            required: ["title"],
          },
        },
      },
      required: ["kind", "name"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const kind = parseKind(requiredText(args, "kind"), true)!;
      const name = requiredText(args, "name");
      if (kind === "issue") {
        const fields = {
          title: "",
          description: null,
          status: null,
          priority: 0,
          category_id: null,
          component_id: null,
          ...issueTemplateFields(ctx, ws, args),
          name,
          workspace_id: ws.id,
          created_by: ctx.userId,
        };
        const { data, error } = await ctx.supabase.from("issue_templates").insert(fields).select().single();
        if (error || !data) throw new ToolError(`Couldn't create the template: ${error?.message ?? "nothing was saved"}`);
        return describe(ctx, ws, kind, data as IssueTemplate);
      }
      if (kind === "document") {
        const fields = {
          title: "",
          content: "",
          ...documentTemplateFields(args),
          name,
          workspace_id: ws.id,
          created_by: ctx.userId,
        };
        const { data, error } = await ctx.supabase.from("document_templates").insert(fields).select().single();
        if (error || !data) throw new ToolError(`Couldn't create the template: ${error?.message ?? "nothing was saved"}`);
        return describe(ctx, ws, kind, data as DocumentTemplate);
      }
      const documents = readTemplateDocuments(args) ?? [];
      const { data, error } = await ctx.supabase
        .from("project_templates")
        .insert({
          summary: null,
          description: null,
          ...projectTemplateFields(args),
          name,
          workspace_id: ws.id,
          created_by: ctx.userId,
        })
        .select()
        .single();
      if (error || !data) throw new ToolError(`Couldn't create the template: ${error?.message ?? "nothing was saved"}`);
      const template = data as ProjectTemplate;
      if (documents.length > 0) {
        try {
          await saveTemplateDocuments(ctx, ws, template.id, documents);
        } catch (cause) {
          // Don't leave a half-made template behind.
          await ctx.supabase.from("project_templates").delete().eq("id", template.id);
          throw cause;
        }
      }
      return describe(ctx, ws, kind, template);
    },
  },
  {
    name: "update_template",
    title: "Update template",
    description:
      "Changes a template. Only the fields you pass change. For a project template, passing `documents` replaces its whole " +
      'document list. Clear summary, description, status, priority, label or component with "none".',
    inputSchema: {
      type: "object",
      properties: {
        workspace: WORKSPACE_ARG,
        template: TEMPLATE_ARG,
        kind: TEMPLATE_KIND_ARG,
        name: { type: "string", description: "A new template name" },
        title: { type: "string" },
        description: { type: "string", description: "Markdown. Replaces the current description." },
        content: { type: "string", description: "Markdown. Replaces the whole document template content." },
        status: { type: "string" },
        priority: { type: "string", enum: ["urgent", "high", "medium", "low", "none"] },
        label: { type: "string" },
        component: { type: "string" },
        summary: { type: "string" },
        documents: {
          type: "array",
          description: "Project template: replaces the documents the project starts with",
          items: {
            type: "object",
            properties: { title: { type: "string" }, content: { type: "string" } },
            required: ["title"],
          },
        },
      },
      required: ["template"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const { kind, row } = await resolveTemplate(ctx, ws, args);
      const patch: Record<string, unknown> = {};
      if (has(args, "name")) patch.name = requiredText(args, "name");
      let documents: { title: string; content: string }[] | undefined;
      if (kind === "issue") Object.assign(patch, issueTemplateFields(ctx, ws, args));
      else if (kind === "document") Object.assign(patch, documentTemplateFields(args));
      else {
        Object.assign(patch, projectTemplateFields(args));
        documents = readTemplateDocuments(args);
      }
      if (Object.keys(patch).length === 0 && documents === undefined) {
        throw new ToolError("Nothing to change: pass at least one field");
      }
      let updated: TemplateRow = row;
      if (Object.keys(patch).length > 0) {
        const { data, error } = await ctx.supabase.from(TABLES[kind]).update(patch).eq("id", row.id).select();
        if (error) throw new ToolError(`Couldn't update the template: ${error.message}`);
        const saved = (data as TemplateRow[] | null)?.[0];
        if (!saved) throw new ToolError("You can't change this template, or it was deleted");
        updated = saved;
      }
      if (kind === "project" && documents !== undefined) {
        await saveTemplateDocuments(ctx, ws, updated.id, documents);
      }
      return describe(ctx, ws, kind, updated);
    },
  },
  {
    name: "delete_template",
    title: "Delete template",
    description: "Deletes a template. Issues, documents and projects already made from it are not changed.",
    inputSchema: {
      type: "object",
      properties: { workspace: WORKSPACE_ARG, template: TEMPLATE_ARG, kind: TEMPLATE_KIND_ARG },
      required: ["template"],
    },
    readOnly: false,
    destructive: true,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const { kind, row } = await resolveTemplate(ctx, ws, args);
      const { data, error } = await ctx.supabase.from(TABLES[kind]).delete().eq("id", row.id).select("id");
      if (error) throw new ToolError(`Couldn't delete the template: ${error.message}`);
      if (!data || data.length === 0) throw new ToolError(`You can't delete the ${kind} template "${row.name}"`);
      return { deleted: true, kind, name: row.name };
    },
  },
];
