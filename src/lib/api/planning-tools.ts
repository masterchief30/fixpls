import {
  INITIATIVE_STATUSES,
  PROJECT_STATUSES,
  initiativeIssues,
  isClosedProject,
  normalizeProject,
  progressOf,
  projectContributors,
  projectDependenciesOf,
  projectDependencyCreatesCycle,
  sortInitiatives,
  sortProjects,
  type ProjectDependencySummary,
} from "@/lib/planning";
import { isDoneStatus } from "@/lib/tracker";
import type {
  DocumentInfo,
  Initiative,
  InitiativeItem,
  InitiativeProject,
  Item,
  PlanningDocument,
  Project,
  ProjectContributor,
  ProjectDependency,
} from "@/lib/types";
import {
  PROJECT_ARG,
  TEMPLATE_ARG,
  ToolError,
  WORKSPACE_ARG,
  check,
  clearableText,
  compact,
  findIssue,
  findMember,
  findProject,
  has,
  idFrom,
  keyOf,
  listWorkspaces,
  loadWorkspace,
  optionalInteger,
  optionalText,
  parseDate,
  personLabel,
  requiredText,
  workspaceFor,
  type Args,
  type Tool,
  type ToolContext,
  type Workspace,
} from "./core";
import { fillProjectTemplate, resolveDocumentTemplate, resolveProjectTemplate } from "./template-tools";

/** Tools for planning: projects, documents and initiatives. None of them deletes anything. */

type Kind = "project" | "initiative" | "document";
const TABLES = { project: "projects", initiative: "initiatives", document: "documents" } as const;
const NAME_COLUMNS = { project: "name", initiative: "name", document: "title" } as const;
const DOCUMENT_COLUMNS = "id, workspace_id, project_id, initiative_id, title, version, created_by, updated_by, created_at, updated_at";

type IssueRow = Pick<Item, "id" | "item_number" | "title" | "status" | "archived_at" | "project_id" | "assignee_id">;
const ISSUE_COLUMNS = "id, item_number, title, status, archived_at, project_id, assignee_id";
/** How many issues a project or initiative shows. The rest are in list_issues. */
const ISSUES_SHOWN = 200;

const PAGE = 1000;

/** Every row of a query. The database returns at most a thousand at a time. */
async function allRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  what: string
) {
  const rows: T[] = [];
  for (;;) {
    const batch = check(await page(rows.length, rows.length + PAGE - 1), what) as T[];
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
}

function workspaceIssues(ctx: ToolContext, ws: Workspace) {
  return allRows<IssueRow>(
    (from, to) => ctx.supabase.from("items").select(ISSUE_COLUMNS).eq("workspace_id", ws.id).order("item_number").range(from, to),
    "Couldn't load issues"
  );
}

async function loadProjectDependencies(ctx: ToolContext, ws: Workspace, strict = false) {
  const { data, error } = await ctx.supabase.from("project_dependencies").select("*").eq("workspace_id", ws.id);
  if (error) {
    if (!strict && /(does not exist|could not find the|schema cache)/i.test(error.message)) return [];
    throw new ToolError(`Couldn't load project dependencies: ${error.message}`);
  }
  return (data ?? []) as ProjectDependency[];
}

function groupIssuesByProject(issues: IssueRow[]) {
  const map = new Map<string, IssueRow[]>();
  for (const issue of issues) {
    if (!issue.project_id) continue;
    const list = map.get(issue.project_id);
    if (list) list.push(issue);
    else map.set(issue.project_id, [issue]);
  }
  return map;
}

async function initiativeLinks(ctx: ToolContext, ws: Workspace) {
  const [projects, items] = await Promise.all([
    allRows<InitiativeProject>(
      (from, to) =>
        ctx.supabase
          .from("initiative_projects")
          .select("*")
          .eq("workspace_id", ws.id)
          .order("initiative_id")
          .order("project_id")
          .range(from, to),
      "Couldn't load initiatives"
    ),
    allRows<InitiativeItem>(
      (from, to) =>
        ctx.supabase
          .from("initiative_items")
          .select("*")
          .eq("workspace_id", ws.id)
          .order("initiative_id")
          .order("item_id")
          .range(from, to),
      "Couldn't load initiatives"
    ),
  ]);
  return { projects, items };
}

async function loadInitiatives(ctx: ToolContext, ws: Workspace) {
  return check(
    await ctx.supabase.from("initiatives").select("*").eq("workspace_id", ws.id),
    "Couldn't load initiatives"
  ) as Initiative[];
}

/** A project, initiative or document by id, link, or name within a workspace. */
async function findRow<T extends { id: string; workspace_id: string }>(ctx: ToolContext, args: Args, kind: Kind) {
  const ref = requiredText(args, kind);
  const table = TABLES[kind];
  const id = idFrom(ref);
  if (id) {
    const { data, error } = await ctx.supabase.from(table).select("*").eq("id", id).maybeSingle();
    if (error) throw new ToolError(`Couldn't load the ${kind}: ${error.message}`);
    const row = data as T | null;
    const owner = row && (await listWorkspaces(ctx)).find((ws) => ws.id === row.workspace_id);
    if (!row || !owner) throw new ToolError(`No ${kind} with id ${id}`);
    return { ws: await loadWorkspace(ctx, owner), row };
  }

  const ws = await workspaceFor(ctx, args);
  const column = NAME_COLUMNS[kind];
  const rows = await allRows<Record<string, string>>(
    (from, to) =>
      ctx.supabase.from(table).select(`id, ${column}`).eq("workspace_id", ws.id).order(column).order("id").range(from, to),
    `Couldn't load ${table}`
  );
  const matches = rows.filter((row) => row[column].toLowerCase() === ref.toLowerCase());
  if (matches.length > 1) {
    throw new ToolError(`More than one ${kind} is called "${ref}". Use an id: ${matches.map((row) => row.id).join(", ")}`);
  }
  if (matches.length === 0) {
    const names = rows.slice(0, 30).map((row) => row[column]);
    const more = rows.length > names.length ? `, and ${rows.length - names.length} more` : "";
    throw new ToolError(`No ${kind} "${ref}" in ${ws.name}. There: ${names.join(", ") || "none yet"}${more}`);
  }
  const { data, error } = await ctx.supabase.from(table).select("*").eq("id", matches[0].id).maybeSingle();
  if (error || !data) throw new ToolError(`Couldn't load the ${kind}: ${error?.message ?? "it's gone"}`);
  return { ws, row: data as T };
}

function linkTo(ctx: ToolContext, ws: Workspace, kind: Kind, id: string) {
  return `${ctx.origin}/workspaces/${ws.id}?${kind}=${id}`;
}

function progress(issues: IssueRow[]) {
  const { done, total } = progressOf(issues);
  return { done, total };
}

function readStatus<S extends string>(args: Args, statuses: { value: S; label: string }[]) {
  const ref = optionalText(args, "status");
  if (!ref) return undefined;
  const value = ref.toLowerCase().replace(/[\s-]+/g, "_");
  const found = statuses.find((status) => status.value === value);
  if (!found) throw new ToolError(`"status" must be one of: ${statuses.map((status) => status.value).join(", ")}`);
  return found.value;
}

/** open (default), done or all. A status filter looks at everything. */
function readState(args: Args, status: string | undefined) {
  const state = optionalText(args, "state") ?? (status ? "all" : "open");
  if (!["open", "done", "all"].includes(state)) throw new ToolError('"state" must be open, done or all');
  return (closed: boolean) => state === "all" || closed === (state === "done");
}

function readDate(args: Args, key: string) {
  const value = clearableText(args, key);
  return value ? parseDate(key, value) : value;
}

function readMember(ctx: ToolContext, ws: Workspace, args: Args, key: string) {
  const value = clearableText(args, key);
  return value ? findMember(ctx, ws, value) : value;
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

function readProjectFields(ctx: ToolContext, ws: Workspace, args: Args) {
  return defined({
    name: optionalText(args, "name"),
    summary: has(args, "summary") ? optionalText(args, "summary") ?? null : undefined,
    description: has(args, "description") ? optionalText(args, "description") ?? null : undefined,
    status: readStatus(args, PROJECT_STATUSES),
    lead_id: readMember(ctx, ws, args, "lead"),
    start_date: readDate(args, "start_date"),
    target_date: readDate(args, "target_date"),
  });
}

function readInitiativeFields(ctx: ToolContext, ws: Workspace, args: Args) {
  return defined({
    name: optionalText(args, "name"),
    summary: has(args, "summary") ? optionalText(args, "summary") ?? null : undefined,
    description: has(args, "description") ? optionalText(args, "description") ?? null : undefined,
    status: readStatus(args, INITIATIVE_STATUSES),
    owner_id: readMember(ctx, ws, args, "owner"),
    target_date: readDate(args, "target_date"),
  });
}

/** Saves a patch. Row level security hides a refusal as "no rows", so that's checked too. */
async function patchRow<T>(ctx: ToolContext, kind: Kind, id: string, patch: Record<string, unknown>) {
  const { data, error } = await ctx.supabase.from(TABLES[kind]).update(patch).eq("id", id).select();
  if (error) throw new ToolError(`Couldn't update the ${kind}: ${error.message}`);
  const row = (data as T[] | null)?.[0];
  if (!row) throw new ToolError(`You can't change this ${kind}, or it was deleted`);
  return row;
}

async function insertRow<T>(ctx: ToolContext, kind: Kind, row: Record<string, unknown>) {
  const { data, error } = await ctx.supabase.from(TABLES[kind]).insert(row).select().single();
  if (error || !data) throw new ToolError(`Couldn't create the ${kind}: ${error?.message ?? "nothing was saved"}`);
  return data as T;
}

function summarizeProject(
  ctx: ToolContext,
  ws: Workspace,
  project: Project,
  issues: IssueRow[],
  dependencies?: ProjectDependencySummary
) {
  return compact({
    id: project.id,
    name: project.name,
    summary: project.summary,
    status: project.status,
    blocked: dependencies?.isBlocked || undefined,
    blocked_by: dependencies?.blockedBy.length ? dependencies.blockedBy.map((entry) => entry.project.name) : undefined,
    blocking: dependencies?.blocking.length ? dependencies.blocking.map((entry) => entry.project.name) : undefined,
    lead: personLabel(ws, project.lead_id),
    start_date: project.start_date,
    target_date: project.target_date,
    progress: progress(issues),
    url: linkTo(ctx, ws, "project", project.id),
  });
}

function summarizeInitiative(ctx: ToolContext, ws: Workspace, initiative: Initiative, issues: IssueRow[]) {
  return compact({
    id: initiative.id,
    name: initiative.name,
    summary: initiative.summary,
    status: initiative.status,
    owner: personLabel(ws, initiative.owner_id),
    target_date: initiative.target_date,
    progress: progress(issues),
    url: linkTo(ctx, ws, "initiative", initiative.id),
  });
}

function summarizeDocument(ctx: ToolContext, ws: Workspace, doc: DocumentInfo, initiatives: Pick<Initiative, "id" | "name">[]) {
  return compact({
    id: doc.id,
    title: doc.title,
    project: ws.projects.find((project) => project.id === doc.project_id)?.name,
    initiative: initiatives.find((initiative) => initiative.id === doc.initiative_id)?.name,
    updated_by: personLabel(ws, doc.updated_by),
    updated_at: doc.updated_at,
    url: linkTo(ctx, ws, "document", doc.id),
  });
}

/** Issues for a project or initiative page: open ones first. Archived ones are left out. */
function listed(ws: Workspace, issues: IssueRow[]) {
  const current = issues.filter((issue) => !issue.archived_at);
  const ordered = [...current.filter((i) => !isDoneStatus(i.status)), ...current.filter((i) => isDoneStatus(i.status))];
  return {
    issues: ordered.slice(0, ISSUES_SHOWN).map((issue) =>
      compact({
        key: keyOf(ws, issue.item_number),
        title: issue.title,
        status: issue.status,
        assignee: personLabel(ws, issue.assignee_id),
      })
    ),
    issues_not_shown: Math.max(0, ordered.length - ISSUES_SHOWN) || null,
  };
}

async function documentsIn(ctx: ToolContext, column: "project_id" | "initiative_id", id: string) {
  const rows = check(
    await ctx.supabase.from("documents").select(DOCUMENT_COLUMNS).eq(column, id).order("title"),
    "Couldn't load documents"
  ) as unknown as DocumentInfo[];
  return rows.map((doc) => ({ id: doc.id, title: doc.title, updated_at: doc.updated_at }));
}

async function describeProject(ctx: ToolContext, ws: Workspace, project: Project) {
  const [allIssues, allProjects, dependencies, documents, links, initiatives, added] = await Promise.all([
    workspaceIssues(ctx, ws),
    ctx.supabase.from("projects").select("*").eq("workspace_id", ws.id),
    loadProjectDependencies(ctx, ws),
    documentsIn(ctx, "project_id", project.id),
    ctx.supabase.from("initiative_projects").select("*").eq("project_id", project.id),
    loadInitiatives(ctx, ws),
    ctx.supabase.from("project_contributors").select("*").eq("project_id", project.id),
  ]);
  const issuesByProject = groupIssuesByProject(allIssues);
  const issues = issuesByProject.get(project.id) ?? [];
  const projects = (check(allProjects, "Couldn't load projects") as Project[]).map(normalizeProject);
  const depSummary = projectDependenciesOf(project.id, projects, dependencies, issuesByProject);
  const contributors = projectContributors(
    project.id,
    issues,
    check(added, "Couldn't load contributors") as ProjectContributor[]
  );
  const linked = new Set((check(links, "Couldn't load initiatives") as InitiativeProject[]).map((link) => link.initiative_id));
  const formatDep = (entry: ProjectDependencySummary["blockedBy"][number]) =>
    compact({
      id: entry.project.id,
      name: entry.project.name,
      status: entry.project.status,
      start_date: entry.project.start_date,
      target_date: entry.project.target_date,
      progress: { done: entry.progress.done, total: entry.progress.total },
      complete: entry.complete,
      date_conflict: entry.dateConflict,
      url: linkTo(ctx, ws, "project", entry.project.id),
    });
  return compact({
    ...summarizeProject(ctx, ws, project, issues),
    blocked: depSummary.blockedBy.length > 0 ? depSummary.isBlocked : undefined,
    blocked_by: depSummary.blockedBy.length > 0 ? depSummary.blockedBy.map(formatDep) : undefined,
    blocking: depSummary.blocking.length > 0 ? depSummary.blocking.map(formatDep) : undefined,
    workspace: ws.name,
    created_by: personLabel(ws, project.created_by),
    created_at: project.created_at,
    updated_at: project.updated_at,
    description: project.description,
    contributors: contributors.map((person) => ({
      member: personLabel(ws, person.userId),
      issues: person.issues,
      ...(person.added ? { added: true } : {}),
    })),
    initiatives: initiatives.filter((initiative) => linked.has(initiative.id)).map((initiative) => initiative.name),
    documents,
    ...listed(ws, issues),
  });
}

async function describeInitiative(ctx: ToolContext, ws: Workspace, initiative: Initiative) {
  const [issues, links, documents, projectRows] = await Promise.all([
    workspaceIssues(ctx, ws),
    initiativeLinks(ctx, ws),
    documentsIn(ctx, "initiative_id", initiative.id),
    ctx.supabase.from("projects").select("*").eq("workspace_id", ws.id),
  ]);
  const projectIds = new Set(links.projects.filter((l) => l.initiative_id === initiative.id).map((l) => l.project_id));
  const itemIds = new Set(links.items.filter((l) => l.initiative_id === initiative.id).map((l) => l.item_id));
  const projects = sortProjects((check(projectRows, "Couldn't load projects") as Project[]).map(normalizeProject).filter((p) => projectIds.has(p.id)));
  return compact({
    ...summarizeInitiative(ctx, ws, initiative, initiativeIssues(initiative.id, issues, links.projects, links.items)),
    workspace: ws.name,
    created_by: personLabel(ws, initiative.created_by),
    created_at: initiative.created_at,
    updated_at: initiative.updated_at,
    description: initiative.description,
    documents,
    projects: projects.map((project) =>
      summarizeProject(
        ctx,
        ws,
        project,
        issues.filter((issue) => issue.project_id === project.id)
      )
    ),
    ...listed(
      ws,
      issues.filter((issue) => itemIds.has(issue.id))
    ),
  });
}

async function describeDocument(ctx: ToolContext, ws: Workspace, doc: PlanningDocument) {
  const initiatives = doc.initiative_id ? await loadInitiatives(ctx, ws) : [];
  return {
    ...summarizeDocument(ctx, ws, doc, initiatives),
    workspace: ws.name,
    created_by: personLabel(ws, doc.created_by),
    created_at: doc.created_at,
    version: doc.version,
    content: doc.content,
  };
}

/** Where a document goes. Naming a project takes it out of its initiative, and the other way round. */
async function readPlace(ctx: ToolContext, ws: Workspace, args: Args) {
  const project = clearableText(args, "project");
  const initiative = clearableText(args, "initiative");
  if (project && initiative) throw new ToolError("A document is in a project or in an initiative, not both");
  if (project) return { project_id: findProject(ws, project).id, initiative_id: null };
  if (initiative) {
    const { row } = await findRow<Initiative>(ctx, { initiative, workspace: ws.id }, "initiative");
    if (row.workspace_id !== ws.id) throw new ToolError(`That initiative isn't in the workspace ${ws.name}`);
    return { project_id: null, initiative_id: row.id };
  }
  return defined({ project_id: project, initiative_id: initiative });
}

/** A list argument, which may also be a single value. */
function readList(args: Args, key: string) {
  const value = args[key];
  if (value === undefined || value === null) return [];
  return (Array.isArray(value) ? value : [value]).map((entry) => {
    if (typeof entry !== "string" && typeof entry !== "number") throw new ToolError(`"${key}" must be a list of text`);
    return String(entry).trim();
  });
}

interface ContributorChanges {
  add: string[];
  remove: string[];
}

function readContributors(ctx: ToolContext, ws: Workspace, args: Args): ContributorChanges {
  const people = (key: string) => Array.from(new Set(readList(args, key).map((ref) => findMember(ctx, ws, ref))));
  const changes = { add: people("add_contributors"), remove: people("remove_contributors") };
  if (changes.add.some((id) => changes.remove.includes(id))) throw new ToolError("Someone is both added and removed as a contributor");
  return changes;
}

async function saveContributors(ctx: ToolContext, ws: Workspace, projectId: string, { add, remove }: ContributorChanges) {
  if (remove.length > 0) {
    const { error } = await ctx.supabase.from("project_contributors").delete().eq("project_id", projectId).in("user_id", remove);
    if (error) throw new ToolError(`Couldn't remove contributors: ${error.message}`);
  }
  if (add.length === 0) return;
  const existing = check(
    await ctx.supabase.from("project_contributors").select("user_id").eq("project_id", projectId).in("user_id", add),
    "Couldn't load contributors"
  ) as { user_id: string }[];
  const rows = add
    .filter((id) => !existing.some((row) => row.user_id === id))
    .map((user_id) => ({ project_id: projectId, user_id, workspace_id: ws.id }));
  if (rows.length === 0) return;
  const { error } = await ctx.supabase.from("project_contributors").insert(rows);
  if (error) throw new ToolError(`Couldn't add contributors: ${error.message}`);
}

interface DependencyChanges {
  add: string[];
  remove: string[];
}

function readBlockedByChanges(ws: Workspace, args: Args): DependencyChanges {
  const projects = (key: string) => Array.from(new Set(readList(args, key).map((ref) => findProject(ws, ref).id)));
  const changes = { add: projects("add_blocked_by"), remove: projects("remove_blocked_by") };
  if (changes.add.some((id) => changes.remove.includes(id))) {
    throw new ToolError("A project is both added and removed in blocked_by");
  }
  return changes;
}

async function saveBlockedByChanges(ctx: ToolContext, ws: Workspace, projectId: string, { add, remove }: DependencyChanges) {
  if (!add.length && !remove.length) return;
  const current = await loadProjectDependencies(ctx, ws, true);
  const remaining = current.filter(
    (dep) => !(dep.blocked_project_id === projectId && remove.includes(dep.blocker_project_id))
  );
  const simulated = [...remaining];
  for (const blockerId of add) {
    if (blockerId === projectId) throw new ToolError("A project can't depend on itself");
    if (simulated.some((dep) => dep.blocker_project_id === blockerId && dep.blocked_project_id === projectId)) continue;
    if (projectDependencyCreatesCycle(simulated, blockerId, projectId)) {
      throw new ToolError("This dependency would create a circular dependency between projects");
    }
    simulated.push({
      id: "",
      workspace_id: ws.id,
      blocker_project_id: blockerId,
      blocked_project_id: projectId,
      created_by: ctx.userId,
      created_at: "",
    });
  }
  if (remove.length > 0) {
    const { error } = await ctx.supabase
      .from("project_dependencies")
      .delete()
      .eq("blocked_project_id", projectId)
      .in("blocker_project_id", remove);
    if (error) throw new ToolError(`Couldn't remove project dependencies: ${error.message}`);
  }
  const existingBlockers = new Set(
    remaining.filter((dep) => dep.blocked_project_id === projectId).map((dep) => dep.blocker_project_id)
  );
  const rows = add
    .filter((blockerId) => !existingBlockers.has(blockerId))
    .map((blocker_project_id) => ({
      workspace_id: ws.id,
      blocker_project_id,
      blocked_project_id: projectId,
      created_by: ctx.userId,
    }));
  if (rows.length === 0) return;
  const { error } = await ctx.supabase.from("project_dependencies").insert(rows);
  if (error) throw new ToolError(`Couldn't add project dependencies: ${error.message}`);
}

interface LinkChanges {
  addProjects: string[];
  removeProjects: string[];
  addIssues: string[];
  removeIssues: string[];
}

/** Resolves every reference before anything is written, so a typo changes nothing. */
async function readLinks(ctx: ToolContext, ws: Workspace, args: Args): Promise<LinkChanges> {
  const projects = (key: string) => readList(args, key).map((ref) => findProject(ws, ref).id);
  const issues = async (key: string) => {
    const found = await Promise.all(readList(args, key).map((ref) => findIssue(ctx, { issue: ref, workspace: ws.id })));
    const other = found.find(({ item }) => item.workspace_id !== ws.id);
    if (other) throw new ToolError(`${keyOf(other.ws, other.item.item_number)} isn't in the workspace ${ws.name}`);
    return found.map(({ item }) => item.id);
  };
  const [addIssues, removeIssues] = await Promise.all([issues("add_issues"), issues("remove_issues")]);
  return { addProjects: projects("add_projects"), removeProjects: projects("remove_projects"), addIssues, removeIssues };
}

function hasLinks(links: LinkChanges) {
  return Object.values(links).some((ids) => ids.length > 0);
}

async function saveLinks(ctx: ToolContext, ws: Workspace, initiativeId: string, links: LinkChanges) {
  const change = async (table: string, column: string, add: string[], remove: string[]) => {
    if (remove.length > 0) {
      const { error } = await ctx.supabase.from(table).delete().eq("initiative_id", initiativeId).in(column, remove);
      if (error) throw new ToolError(`Couldn't unlink from the initiative: ${error.message}`);
    }
    if (add.length === 0) return;
    const existing = check(
      await ctx.supabase.from(table).select(column).eq("initiative_id", initiativeId).in(column, add),
      "Couldn't load the initiative's links"
    ) as unknown as Record<string, string>[];
    const linked = new Set(existing.map((row) => row[column]));
    const rows = Array.from(new Set(add))
      .filter((id) => !linked.has(id))
      .map((id) => ({ initiative_id: initiativeId, [column]: id, workspace_id: ws.id }));
    if (rows.length === 0) return;
    const { error } = await ctx.supabase.from(table).insert(rows);
    if (error) throw new ToolError(`Couldn't link to the initiative: ${error.message}`);
  };
  await change("initiative_projects", "project_id", links.addProjects, links.removeProjects);
  await change("initiative_items", "item_id", links.addIssues, links.removeIssues);
}

const STATE_ARG = {
  type: "string",
  enum: ["open", "done", "all"],
  description: "open (default): not finished. done: finished.",
};
const PROJECT_STATUS_ARG = {
  type: "string",
  enum: PROJECT_STATUSES.map((status) => status.value),
  description: "Project health: on_track, at_risk or off_track.",
};
const INITIATIVE_STATUS_ARG = { type: "string", enum: INITIATIVE_STATUSES.map((status) => status.value) };
const INITIATIVE_ARG = { type: "string", description: "Initiative name, id or link" };
const DOCUMENT_ARG = { type: "string", description: "Document title, id or link" };
const PERSON_ARG = { type: "string", description: '"me", "none", or a member\'s email or name' };
const SUMMARY_ARG = { type: "string", description: "One line, shown in lists" };
const DESCRIPTION_ARG = { type: "string", description: "The overview: goal, scope and plan, in Markdown" };
const DATE_ARG = { type: "string", description: 'YYYY-MM-DD, or "none"' };
const list = (description: string) => ({ type: "array", items: { type: "string" }, description });

const PROJECT_FIELDS = {
  summary: SUMMARY_ARG,
  description: DESCRIPTION_ARG,
  status: PROJECT_STATUS_ARG,
  lead: PERSON_ARG,
  start_date: DATE_ARG,
  target_date: { type: "string", description: 'Target (due) date as YYYY-MM-DD, or "none"' },
  add_contributors: list('Members to add: "me", emails or names. People assigned to the project\'s issues are contributors already.'),
  add_blocked_by: list("Prerequisite projects that must complete before this one, by name, id or link"),
};
const INITIATIVE_FIELDS = {
  summary: SUMMARY_ARG,
  description: DESCRIPTION_ARG,
  status: INITIATIVE_STATUS_ARG,
  owner: PERSON_ARG,
  target_date: DATE_ARG,
  add_projects: list("Projects to link, by name, id or link"),
  add_issues: list("Issues to link directly, by key"),
};

export const PLANNING_TOOLS: Tool[] = [
  {
    name: "list_projects",
    title: "List projects",
    description:
      "A workspace's projects with their health, lead, dates and progress. A project groups issues towards an outcome. " +
      "Shows unfinished ones unless `state` or `status` says otherwise.",
    inputSchema: { type: "object", properties: { workspace: WORKSPACE_ARG, state: STATE_ARG, status: PROJECT_STATUS_ARG } },
    readOnly: true,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const status = readStatus(args, PROJECT_STATUSES);
      const wanted = readState(args, status);
      const [rows, issues, dependencies] = await Promise.all([
        ctx.supabase.from("projects").select("*").eq("workspace_id", ws.id),
        workspaceIssues(ctx, ws),
        loadProjectDependencies(ctx, ws),
      ]);
      const allProjects = (check(rows, "Couldn't load projects") as Project[]).map(normalizeProject);
      const issuesByProject = groupIssuesByProject(issues);
      const projects = allProjects.filter(
        (project) => (!status || project.status === status) && wanted(isClosedProject(project.status))
      );
      return {
        workspace: ws.name,
        projects: sortProjects(projects).map((project) =>
          summarizeProject(
            ctx,
            ws,
            project,
            issuesByProject.get(project.id) ?? [],
            projectDependenciesOf(project.id, allProjects, dependencies, issuesByProject)
          )
        ),
      };
    },
  },
  {
    name: "get_project",
    title: "Get project",
    description:
      "One project in full: its Markdown overview, progress, dependencies (blocked_by and blocking), contributors, documents, issues and the initiatives it belongs to.",
    inputSchema: { type: "object", properties: { project: PROJECT_ARG, workspace: WORKSPACE_ARG }, required: ["project"] },
    readOnly: true,
    run: async (ctx, args) => {
      const { ws, row } = await findRow<Project>(ctx, args, "project");
      return describeProject(ctx, ws, row);
    },
  },
  {
    name: "create_project",
    title: "Create project",
    description:
      "Creates a project. Then add issues with create_issue or update_issue and their `project`, and write plans and specs " +
      "with create_document. Pass `template` to fill the summary and overview from a project template and create its " +
      "documents inside the new project; fields you pass win, and `{{project}}` in template text becomes the project's name.",
    inputSchema: {
      type: "object",
      properties: { workspace: WORKSPACE_ARG, name: { type: "string" }, template: TEMPLATE_ARG, ...PROJECT_FIELDS },
      required: ["name"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const name = requiredText(args, "name");
      const preset = await resolveProjectTemplate(ctx, ws, args);
      const fields = readProjectFields(ctx, ws, args);
      if (preset) {
        if (!has(args, "summary") && preset.template.summary !== null) {
          fields.summary = fillProjectTemplate(preset.template.summary, name) ?? undefined;
        }
        if (!has(args, "description") && preset.template.description !== null) {
          fields.description = fillProjectTemplate(preset.template.description, name) ?? undefined;
        }
      }
      const row = { ...fields, name, workspace_id: ws.id, created_by: ctx.userId };
      const contributors = readContributors(ctx, ws, args);
      const blockedBy = readBlockedByChanges(ws, args);
      const project = await insertRow<Project>(ctx, "project", row);
      await saveContributors(ctx, ws, project.id, contributors);
      await saveBlockedByChanges(ctx, ws, project.id, blockedBy);
      if (preset && preset.documents.length > 0) {
        const rows = preset.documents.map((doc) => ({
          workspace_id: ws.id,
          project_id: project.id,
          title: fillProjectTemplate(doc.title, name) ?? name,
          content: fillProjectTemplate(doc.content, name) ?? "",
          version: 1,
          created_by: ctx.userId,
          updated_by: ctx.userId,
        }));
        const { error } = await ctx.supabase.from("documents").insert(rows);
        if (error) {
          throw new ToolError(`The project was created, but its template's documents couldn't be added: ${error.message}`);
        }
      }
      return describeProject(ctx, ws, project);
    },
  },
  {
    name: "update_project",
    title: "Update project",
    description:
      "Changes a project. Only the fields you pass change. `description` replaces the whole overview, so read it with " +
      "get_project first when editing. Projects can still change status or dates even while blocked.",
    inputSchema: {
      type: "object",
      properties: {
        project: PROJECT_ARG,
        workspace: WORKSPACE_ARG,
        name: { type: "string" },
        ...PROJECT_FIELDS,
        remove_contributors: list("Members who were added by hand. Anyone still assigned to the project's issues stays a contributor."),
        remove_blocked_by: list("Prerequisite projects to unlink from this project, by name, id or link"),
      },
      required: ["project"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const { ws, row } = await findRow<Project>(ctx, args, "project");
      const patch = readProjectFields(ctx, ws, args);
      const contributors = readContributors(ctx, ws, args);
      const blockedBy = readBlockedByChanges(ws, args);
      const changed = Object.keys(patch).length > 0;
      if (
        !changed &&
        !contributors.add.length &&
        !contributors.remove.length &&
        !blockedBy.add.length &&
        !blockedBy.remove.length
      ) {
        throw new ToolError("Nothing to change: pass at least one field");
      }
      const project = changed ? await patchRow<Project>(ctx, "project", row.id, patch) : row;
      await saveContributors(ctx, ws, project.id, contributors);
      await saveBlockedByChanges(ctx, ws, project.id, blockedBy);
      return describeProject(ctx, ws, project);
    },
  },
  {
    name: "link_projects",
    title: "Link projects",
    description:
      "Adds a dependency between two projects in the same workspace: `project` either `blocks` or is `blocked_by` `other`. " +
      "Rejects circular dependencies. Blocked projects remain free to update status, dates and issues.",
    inputSchema: {
      type: "object",
      properties: {
        project: PROJECT_ARG,
        relation: { type: "string", enum: ["blocks", "blocked_by"] },
        other: { type: "string", description: "Other project name, id or link" },
        workspace: WORKSPACE_ARG,
      },
      required: ["project", "relation", "other"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const relation = requiredText(args, "relation");
      if (relation !== "blocks" && relation !== "blocked_by") {
        throw new ToolError('"relation" must be "blocks" or "blocked_by"');
      }
      const { ws, row: project } = await findRow<Project>(ctx, args, "project");
      const { row: other } = await findRow<Project>(ctx, { project: requiredText(args, "other"), workspace: ws.id }, "project");
      if (other.workspace_id !== ws.id) throw new ToolError(`That project isn't in the workspace ${ws.name}`);
      if (other.id === project.id) throw new ToolError("A project can't depend on itself");

      const blockerId = relation === "blocks" ? project.id : other.id;
      const blockedId = relation === "blocks" ? other.id : project.id;
      const existing = await loadProjectDependencies(ctx, ws, true);
      if (!existing.some((dep) => dep.blocker_project_id === blockerId && dep.blocked_project_id === blockedId)) {
        if (projectDependencyCreatesCycle(existing, blockerId, blockedId)) {
          throw new ToolError("This dependency would create a circular dependency between projects");
        }
        const { error } = await ctx.supabase.from("project_dependencies").insert({
          workspace_id: ws.id,
          blocker_project_id: blockerId,
          blocked_project_id: blockedId,
          created_by: ctx.userId,
        });
        if (error) throw new ToolError(`Couldn't link the projects: ${error.message}`);
      }
      return describeProject(ctx, ws, project);
    },
  },
  {
    name: "unlink_projects",
    title: "Unlink projects",
    description: "Removes any dependency between two projects.",
    inputSchema: {
      type: "object",
      properties: {
        project: PROJECT_ARG,
        other: { type: "string", description: "Other project name, id or link" },
        workspace: WORKSPACE_ARG,
      },
      required: ["project", "other"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const { ws, row: project } = await findRow<Project>(ctx, args, "project");
      const { row: other } = await findRow<Project>(ctx, { project: requiredText(args, "other"), workspace: ws.id }, "project");
      if (other.workspace_id !== ws.id) throw new ToolError(`That project isn't in the workspace ${ws.name}`);
      const between =
        `and(blocker_project_id.eq.${project.id},blocked_project_id.eq.${other.id}),` +
        `and(blocker_project_id.eq.${other.id},blocked_project_id.eq.${project.id})`;
      const { data, error } = await ctx.supabase.from("project_dependencies").delete().or(between).select();
      if (error) throw new ToolError(`Couldn't unlink the projects: ${error.message}`);
      return { removed: (data ?? []).length, project: await describeProject(ctx, ws, project) };
    },
  },
  {
    name: "list_documents",
    title: "List documents",
    description:
      "A workspace's documents, latest changes first: plans, specs and notes in Markdown. Their content is left out: read it with get_document.",
    inputSchema: {
      type: "object",
      properties: {
        workspace: WORKSPACE_ARG,
        query: { type: "string", description: "Text to find in titles and content" },
        project: { type: "string", description: "Only documents in this project (name, id or link)" },
        initiative: { type: "string", description: "Only documents in this initiative" },
        limit: { type: "integer", minimum: 1, maximum: 200, description: "Default 50" },
        offset: { type: "integer", minimum: 0 },
      },
    },
    readOnly: true,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const limit = optionalInteger(args, "limit", 1, 200) ?? 50;
      const offset = optionalInteger(args, "offset", 0, 1_000_000) ?? 0;
      const place = await readPlace(ctx, ws, args);
      let query = ctx.supabase.from("documents").select(DOCUMENT_COLUMNS, { count: "exact" }).eq("workspace_id", ws.id);
      if (place.project_id) query = query.eq("project_id", place.project_id);
      if (place.initiative_id) query = query.eq("initiative_id", place.initiative_id);
      const text = optionalText(args, "query");
      if (text) {
        const pattern = `"%${text.replace(/[\\"]/g, "\\$&")}%"`;
        query = query.or(`title.ilike.${pattern},content.ilike.${pattern}`);
      }
      const [{ data, error, count }, initiatives] = await Promise.all([
        query
          .order("updated_at", { ascending: false })
          .order("id")
          .range(offset, offset + limit - 1),
        loadInitiatives(ctx, ws),
      ]);
      if (error) throw new ToolError(`Couldn't list documents: ${error.message}`);
      const documents = (data ?? []) as unknown as DocumentInfo[];
      return {
        workspace: ws.name,
        total: count ?? documents.length,
        offset,
        documents: documents.map((doc) => summarizeDocument(ctx, ws, doc, initiatives)),
      };
    },
  },
  {
    name: "get_document",
    title: "Get document",
    description: "One document with its Markdown content, and the `version` that update_document needs to change that content.",
    inputSchema: { type: "object", properties: { document: DOCUMENT_ARG, workspace: WORKSPACE_ARG }, required: ["document"] },
    readOnly: true,
    run: async (ctx, args) => {
      const { ws, row } = await findRow<PlanningDocument>(ctx, args, "document");
      return describeDocument(ctx, ws, row);
    },
  },
  {
    name: "create_document",
    title: "Create document",
    description:
      "Writes a document: a plan, a spec, a decision or notes, in Markdown. It goes in a project, in an initiative, or in the " +
      "workspace itself. Pass `template` to fill the title and content from a document template (see list_templates); " +
      "`title` and `content` you pass win. Issue keys like NET-12 in the text show as links.",
    inputSchema: {
      type: "object",
      properties: {
        workspace: WORKSPACE_ARG,
        title: { type: "string", description: "Required unless the template sets one" },
        content: { type: "string", description: "Markdown. Leave the title out of it." },
        template: TEMPLATE_ARG,
        project: PROJECT_ARG,
        initiative: INITIATIVE_ARG,
      },
    },
    readOnly: false,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const template = await resolveDocumentTemplate(ctx, ws, args);
      const title = optionalText(args, "title") ?? template?.title;
      if (!title) throw new ToolError('"title" is required (or pass a template that sets one)');
      const doc = await insertRow<PlanningDocument>(ctx, "document", {
        title,
        content: readContent(args) ?? template?.content ?? "",
        ...(await readPlace(ctx, ws, args)),
        workspace_id: ws.id,
        created_by: ctx.userId,
        updated_by: ctx.userId,
      });
      return describeDocument(ctx, ws, doc);
    },
  },
  {
    name: "update_document",
    title: "Update document",
    description:
      "Renames, moves or rewrites a document. `content` replaces all of it, and needs the `version` you read with get_document: " +
      "if someone saved a newer one since, nothing is written, so their changes aren't lost.",
    inputSchema: {
      type: "object",
      properties: {
        document: DOCUMENT_ARG,
        workspace: WORKSPACE_ARG,
        title: { type: "string", description: "A new title" },
        content: { type: "string", description: "Markdown. Replaces the current content." },
        version: { type: "integer", description: "The version the new content is based on. Required with `content`." },
        project: { type: "string", description: 'Move it to this project (name, id or link), or "none"' },
        initiative: { type: "string", description: 'Move it to this initiative, or "none"' },
      },
      required: ["document"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const { ws, row } = await findRow<PlanningDocument>(ctx, args, "document");
      const content = readContent(args);
      const patch = { ...defined({ title: optionalText(args, "title"), content }), ...(await readPlace(ctx, ws, args)) };
      if (Object.keys(patch).length === 0) throw new ToolError("Nothing to change: pass at least one field");
      if (content === undefined) {
        const saved = await patchRow<PlanningDocument>(ctx, "document", row.id, { ...patch, updated_by: ctx.userId });
        return describeDocument(ctx, ws, saved);
      }

      const version = optionalInteger(args, "version", 0, 2 ** 31 - 2);
      if (version === undefined) throw new ToolError('Changing "content" needs the "version" you read with get_document');
      const { data, error } = await ctx.supabase
        .from("documents")
        .update({ ...patch, version: version + 1, updated_by: ctx.userId })
        .eq("id", row.id)
        .eq("version", version)
        .select();
      if (error) throw new ToolError(`Couldn't update the document: ${error.message}`);
      const saved = (data as PlanningDocument[] | null)?.[0];
      if (!saved) {
        throw new ToolError(
          `Nothing was saved: the document isn't at version ${version} any more. Read it again with get_document and redo your changes on top of it.`
        );
      }
      return describeDocument(ctx, ws, saved);
    },
  },
  {
    name: "list_initiatives",
    title: "List initiatives",
    description:
      "A workspace's initiatives with their status, owner, target date and progress. An initiative tracks a company goal across " +
      "projects and issues. Shows unfinished ones unless `state` or `status` says otherwise.",
    inputSchema: { type: "object", properties: { workspace: WORKSPACE_ARG, state: STATE_ARG, status: INITIATIVE_STATUS_ARG } },
    readOnly: true,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const status = readStatus(args, INITIATIVE_STATUSES);
      const wanted = readState(args, status);
      const [rows, issues, links] = await Promise.all([loadInitiatives(ctx, ws), workspaceIssues(ctx, ws), initiativeLinks(ctx, ws)]);
      const initiatives = rows.filter((row) => (!status || row.status === status) && wanted(row.status === "completed"));
      return {
        workspace: ws.name,
        initiatives: sortInitiatives(initiatives).map((initiative) =>
          compact({
            ...summarizeInitiative(ctx, ws, initiative, initiativeIssues(initiative.id, issues, links.projects, links.items)),
            projects: links.projects
              .filter((link) => link.initiative_id === initiative.id)
              .flatMap((link) => ws.projects.find((project) => project.id === link.project_id)?.name ?? []),
          })
        ),
      };
    },
  },
  {
    name: "get_initiative",
    title: "Get initiative",
    description:
      "One initiative in full: its Markdown overview, documents, linked projects with their progress, and the issues linked to it " +
      "directly. Its progress counts both, each issue once.",
    inputSchema: { type: "object", properties: { initiative: INITIATIVE_ARG, workspace: WORKSPACE_ARG }, required: ["initiative"] },
    readOnly: true,
    run: async (ctx, args) => {
      const { ws, row } = await findRow<Initiative>(ctx, args, "initiative");
      return describeInitiative(ctx, ws, row);
    },
  },
  {
    name: "create_initiative",
    title: "Create initiative",
    description: "Creates an initiative, and links projects and issues to it.",
    inputSchema: {
      type: "object",
      properties: { workspace: WORKSPACE_ARG, name: { type: "string" }, ...INITIATIVE_FIELDS },
      required: ["name"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const name = requiredText(args, "name");
      const fields = readInitiativeFields(ctx, ws, args);
      const links = await readLinks(ctx, ws, args);
      const row = { ...fields, name, workspace_id: ws.id, created_by: ctx.userId };
      const initiative = await insertRow<Initiative>(ctx, "initiative", row);
      await saveLinks(ctx, ws, initiative.id, links);
      return describeInitiative(ctx, ws, initiative);
    },
  },
  {
    name: "update_initiative",
    title: "Update initiative",
    description:
      "Changes an initiative, and links or unlinks projects and issues. Only what you pass changes. `description` replaces the " +
      "whole overview, so read it with get_initiative first when editing.",
    inputSchema: {
      type: "object",
      properties: {
        initiative: INITIATIVE_ARG,
        workspace: WORKSPACE_ARG,
        name: { type: "string" },
        ...INITIATIVE_FIELDS,
        remove_projects: list("Projects to unlink. They aren't deleted."),
        remove_issues: list("Directly linked issues to unlink, by key. They aren't deleted."),
      },
      required: ["initiative"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const { ws, row } = await findRow<Initiative>(ctx, args, "initiative");
      const patch = readInitiativeFields(ctx, ws, args);
      const links = await readLinks(ctx, ws, args);
      const changes = Object.keys(patch).length > 0;
      if (!changes && !hasLinks(links)) throw new ToolError("Nothing to change: pass at least one field");
      const after = changes ? await patchRow<Initiative>(ctx, "initiative", row.id, patch) : row;
      await saveLinks(ctx, ws, row.id, links);
      return describeInitiative(ctx, ws, after);
    },
  },
];
