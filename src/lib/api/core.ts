import type { SupabaseClient } from "@supabase/supabase-js";
import {
  PRIORITIES,
  isDoneStatus,
  priorityLabel,
  relationFrom,
  reporterText,
  workspacePrefix,
} from "@/lib/tracker";
import {
  DEFAULT_ITEM_STATUSES,
  REPORTER_SOURCES,
  type ActivityLog,
  type Category,
  type Comment,
  type Company,
  type Component,
  type Item,
  type ItemRelation,
  type Profile,
  type Project,
  type GithubIssue,
  type PullRequest,
} from "@/lib/types";

/**
 * What the API's tools share: reading arguments, finding things by name or key, and describing and changing issues.
 * Every query runs as the token's owner, so row level security decides what a tool can see and change.
 */

export interface ToolContext {
  supabase: SupabaseClient;
  userId: string;
  /** The site's address, for links to issues. */
  origin: string;
}

/** A mistake the caller can fix. Its message is returned as the tool's result. */
export class ToolError extends Error {}

export type Args = Record<string, unknown>;
export type JsonSchema = Record<string, unknown>;

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  readOnly: boolean;
  /** True when the tool deletes something. */
  destructive?: boolean;
  run: (ctx: ToolContext, args: Args) => Promise<unknown>;
}

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

export function has(args: Args, key: string) {
  return args[key] !== undefined;
}

export function optionalText(args: Args, key: string) {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") throw new ToolError(`"${key}" must be text`);
  return value.trim() || undefined;
}

export function requiredText(args: Args, key: string) {
  const value = optionalText(args, key);
  if (!value) throw new ToolError(`"${key}" is required`);
  return value;
}

/** For fields that can be cleared: null, "" and "none" all mean "no value". */
export function clearableText(args: Args, key: string) {
  if (!has(args, key)) return undefined;
  const value = optionalText(args, key);
  return !value || value.toLowerCase() === "none" ? null : value;
}

export function optionalBoolean(args: Args, key: string) {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "false") return value === "true";
  throw new ToolError(`"${key}" must be true or false`);
}

export function optionalInteger(args: Args, key: string, min: number, max: number) {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  const number = typeof value === "string" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isInteger(number)) throw new ToolError(`"${key}" must be a whole number`);
  return Math.min(max, Math.max(min, number));
}

export function parsePriority(value: unknown) {
  if (value === null) return 0;
  const match =
    typeof value === "number"
      ? PRIORITIES.find((p) => p.value === value)
      : typeof value === "string"
        ? PRIORITIES.find(
            (p) =>
              p.label.toLowerCase() === value.trim().toLowerCase() ||
              String(p.value) === value.trim() ||
              (p.value === 0 && value.trim().toLowerCase() === "none")
          )
        : undefined;
  if (!match) throw new ToolError('"priority" must be one of: urgent, high, medium, low, none');
  return match.value;
}

export function parseSource(value: string) {
  const found = REPORTER_SOURCES.find((source) => source.toLowerCase() === value.toLowerCase());
  if (!found) throw new ToolError(`"reporter_source" must be one of: ${REPORTER_SOURCES.join(", ")}`);
  return found;
}

export function parseDate(key: string, value: string) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ToolError(`"${key}" must be a date like 2026-03-31`);
  }
  return value;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// Workspaces
// ---------------------------------------------------------------------------

export interface WorkspaceRef {
  id: string;
  name: string;
  /** The prefix of issue keys, e.g. "NET" in NET-12. */
  key: string;
  role: string;
}

export interface Member {
  user_id: string;
  role: string;
  profile: Pick<Profile, "id" | "email" | "full_name"> | null;
}

export type ProjectRef = Pick<Project, "id" | "name" | "status">;

/** A workspace with everything needed to read and write its issues. */
export interface Workspace extends WorkspaceRef {
  statuses: string[];
  labels: Category[];
  components: Component[];
  companies: Company[];
  projects: ProjectRef[];
  members: Member[];
}

export function check<T>(result: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (result.error) throw new ToolError(`${what}: ${result.error.message}`);
  return (result.data ?? []) as NonNullable<T>;
}

export async function listWorkspaces(ctx: ToolContext): Promise<WorkspaceRef[]> {
  const memberships = check(
    await ctx.supabase.from("workspace_members").select("workspace_id, role").eq("user_id", ctx.userId),
    "Couldn't load your workspaces"
  ) as { workspace_id: string; role: string }[];
  if (memberships.length === 0) return [];
  const rows = check(
    await ctx.supabase
      .from("workspaces")
      .select("id, name")
      .in(
        "id",
        memberships.map((m) => m.workspace_id)
      )
      .order("name"),
    "Couldn't load your workspaces"
  ) as { id: string; name: string }[];
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    key: workspacePrefix(row.name),
    role: memberships.find((m) => m.workspace_id === row.id)?.role ?? "member",
  }));
}

export function describeWorkspaces(all: WorkspaceRef[]) {
  return all.map((ws) => `${ws.name} (${ws.key})`).join(", ");
}

export function pickWorkspace(all: WorkspaceRef[], ref: string | undefined): WorkspaceRef {
  if (all.length === 0) throw new ToolError("You aren't a member of any workspace");
  if (!ref) {
    if (all.length === 1) return all[0];
    throw new ToolError(`Say which workspace: ${describeWorkspaces(all)}`);
  }
  const value = ref.toLowerCase();
  const matches = all.filter((ws) => ws.id === value || ws.name.toLowerCase() === value);
  const found = matches.length > 0 ? matches : all.filter((ws) => ws.key.toLowerCase() === value);
  if (found.length === 1) return found[0];
  if (found.length > 1) throw new ToolError(`More than one workspace matches "${ref}". Use its id.`);
  throw new ToolError(`No workspace "${ref}". Yours: ${describeWorkspaces(all)}`);
}

export async function loadWorkspace(ctx: ToolContext, ref: WorkspaceRef): Promise<Workspace> {
  const db = ctx.supabase;
  const [statuses, labels, components, companies, projects, memberships] = await Promise.all([
    db.from("statuses").select("name").eq("workspace_id", ref.id).order("sort_order"),
    db.from("categories").select("*").eq("workspace_id", ref.id).order("name"),
    db.from("components").select("*").eq("workspace_id", ref.id).order("name"),
    db.from("companies").select("*").eq("workspace_id", ref.id).order("name"),
    db.from("projects").select("id, name, status").eq("workspace_id", ref.id).order("name"),
    db.from("workspace_members").select("user_id, role").eq("workspace_id", ref.id),
  ]);
  const memberRows = check(memberships, "Couldn't load members") as { user_id: string; role: string }[];
  const profiles =
    memberRows.length > 0
      ? (check(
          await db
            .from("profiles")
            .select("id, email, full_name")
            .in(
              "id",
              memberRows.map((m) => m.user_id)
            ),
          "Couldn't load members"
        ) as Member["profile"][])
      : [];
  const statusNames = (check(statuses, "Couldn't load statuses") as { name: string }[]).map((s) => s.name);
  return {
    ...ref,
    statuses: statusNames.length > 0 ? statusNames : DEFAULT_ITEM_STATUSES,
    labels: check(labels, "Couldn't load labels") as Category[],
    components: check(components, "Couldn't load components") as Component[],
    companies: check(companies, "Couldn't load owner companies") as Company[],
    projects: (projects.data ?? []) as ProjectRef[],
    members: memberRows.map((m) => ({ ...m, profile: profiles.find((p) => p?.id === m.user_id) ?? null })),
  };
}

export async function workspaceFor(ctx: ToolContext, args: Args) {
  return loadWorkspace(ctx, pickWorkspace(await listWorkspaces(ctx), optionalText(args, "workspace")));
}

export function personLabel(ws: Workspace, userId: string | null | undefined) {
  if (!userId) return null;
  const profile = ws.members.find((m) => m.user_id === userId)?.profile;
  if (!profile) return "Former member";
  return profile.full_name ? `${profile.full_name} <${profile.email}>` : profile.email;
}

/** A member by "me", email, the part of the email before the @, name or id. */
export function findMember(ctx: ToolContext, ws: Workspace, ref: string) {
  const value = ref.toLowerCase();
  if (value === "me") return ctx.userId;
  const by = (test: (m: Member) => boolean) => ws.members.filter(test);
  const candidates = [
    by((m) => m.user_id === value),
    by((m) => m.profile?.email.toLowerCase() === value),
    by((m) => m.profile?.full_name?.toLowerCase() === value),
    by((m) => m.profile?.email.toLowerCase().split("@")[0] === value),
    by((m) => !!m.profile?.full_name?.toLowerCase().split(/\s+/).includes(value)),
  ];
  const found = candidates.find((list) => list.length > 0);
  if (found?.length === 1) return found[0].user_id;
  const names = ws.members.map((m) => personLabel(ws, m.user_id)).join(", ");
  throw new ToolError(
    found ? `More than one member matches "${ref}". Use an email. Members: ${names}` : `No member "${ref}". Members: ${names}`
  );
}

export function findStatus(ws: Workspace, ref: string) {
  const found = ws.statuses.find((name) => name.toLowerCase() === ref.toLowerCase());
  if (!found) throw new ToolError(`No status "${ref}". Statuses: ${ws.statuses.join(", ")}`);
  return found;
}

export function findLabel(ws: Workspace, ref: string) {
  const found = ws.labels.find((label) => label.name.toLowerCase() === ref.toLowerCase() || label.id === ref);
  if (!found) {
    const names = ws.labels.map((label) => label.name).join(", ") || "none yet";
    throw new ToolError(`No label "${ref}". Labels: ${names}. An admin can add one with create_label.`);
  }
  return found;
}

export function findComponent(ws: Workspace, ref: string) {
  const found = ws.components.find((component) => component.name.toLowerCase() === ref.toLowerCase() || component.id === ref);
  if (!found) {
    const names = ws.components.map((component) => component.name).join(", ") || "none yet";
    throw new ToolError(`No component "${ref}". Components: ${names}`);
  }
  return found;
}

export function findOwnerCompany(ws: Workspace, ref: string) {
  const found = ws.companies.find((company) => company.name.toLowerCase() === ref.toLowerCase() || company.id === ref);
  if (!found) {
    const names = ws.companies.map((company) => company.name).join(", ") || "none yet";
    throw new ToolError(`No owner "${ref}". Owners: ${names}`);
  }
  return found;
}

/** A project by name, id or link. */
export function findProject(ws: Workspace, ref: string) {
  const id = idFrom(ref);
  const found = ws.projects.filter((project) => (id ? project.id === id : project.name.toLowerCase() === ref.toLowerCase()));
  if (found.length === 1) return found[0];
  if (found.length > 1) throw new ToolError(`More than one project is called "${ref}". Use an id: ${found.map((p) => p.id).join(", ")}`);
  const names = ws.projects.map((project) => project.name).join(", ") || "none yet";
  throw new ToolError(`No project "${ref}" in ${ws.name}. Projects: ${names}`);
}

/** The id in "<id>" or in a link such as "https://…/workspaces/…?project=<id>". */
export function idFrom(ref: string) {
  if (UUID.test(ref)) return ref.toLowerCase();
  const id = ref.match(/[?&](?:project|initiative|document)=([^&#]+)/)?.[1];
  return id && UUID.test(id) ? id.toLowerCase() : null;
}

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------

export function keyOf(ws: WorkspaceRef, itemNumber: number) {
  return `${ws.key}-${itemNumber}`;
}

export function urlOf(ctx: ToolContext, ws: WorkspaceRef, itemNumber: number) {
  return `${ctx.origin}/workspaces/${ws.id}?issue=${itemNumber}`;
}

/** Splits "NET-12" into its workspace key and number. A bare "12" has no key. */
export function parseIssueRef(ref: string) {
  const match = ref.match(/^(?:([A-Za-z0-9]+)-)?#?(\d+)$/);
  return match ? { key: match[1]?.toUpperCase() ?? null, number: Number(match[2]) } : null;
}

/** An issue by key ("NET-12"), by number within `workspace`, or by id. */
export async function findIssue(ctx: ToolContext, args: Args, field = "issue"): Promise<{ ws: Workspace; item: Item }> {
  const ref = requiredText(args, field);
  const all = await listWorkspaces(ctx);
  const workspaceArg = optionalText(args, "workspace");

  if (UUID.test(ref)) {
    const { data } = await ctx.supabase.from("items").select("*").eq("id", ref).maybeSingle();
    const item = data as Item | null;
    const owner = item && all.find((ws) => ws.id === item.workspace_id);
    if (!item || !owner) throw new ToolError(`No issue with id ${ref}`);
    return { ws: await loadWorkspace(ctx, owner), item };
  }

  const parsed = parseIssueRef(ref);
  if (!parsed) throw new ToolError(`"${ref}" isn't an issue. Use a key like NET-12.`);
  let target: WorkspaceRef;
  if (workspaceArg) {
    target = pickWorkspace(all, workspaceArg);
    if (parsed.key && parsed.key !== target.key) throw new ToolError(`${ref} isn't in the workspace ${target.name}`);
  } else if (parsed.key) {
    const matches = all.filter((ws) => ws.key === parsed.key);
    if (matches.length === 0) throw new ToolError(`No workspace uses the key ${parsed.key}. Yours: ${describeWorkspaces(all)}`);
    if (matches.length > 1) throw new ToolError(`More than one workspace uses the key ${parsed.key}. Pass "workspace" too.`);
    target = matches[0];
  } else target = pickWorkspace(all, undefined);

  const { data, error } = await ctx.supabase
    .from("items")
    .select("*")
    .eq("workspace_id", target.id)
    .eq("item_number", parsed.number)
    .maybeSingle();
  if (error) throw new ToolError(`Couldn't load the issue: ${error.message}`);
  if (!data) throw new ToolError(`No issue ${keyOf(target, parsed.number)}`);
  return { ws: await loadWorkspace(ctx, target), item: data as Item };
}

export type ItemBrief = Pick<Item, "id" | "item_number" | "title" | "status">;

export async function briefs(ctx: ToolContext, ids: (string | null)[]) {
  const wanted = Array.from(new Set(ids.filter((id): id is string => !!id)));
  if (wanted.length === 0) return new Map<string, ItemBrief>();
  const rows = check(
    await ctx.supabase.from("items").select("id, item_number, title, status").in("id", wanted),
    "Couldn't load related issues"
  ) as ItemBrief[];
  return new Map(rows.map((row) => [row.id, row]));
}

/** Drops empty fields, so results stay short. */
export function compact<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0))
  );
}

export function summarize(ws: Workspace, item: Item, parents: Map<string, ItemBrief>) {
  const parent = item.parent_id ? parents.get(item.parent_id) : null;
  return compact({
    key: keyOf(ws, item.item_number),
    title: item.title,
    status: item.status,
    priority: item.priority ? priorityLabel(item.priority) : null,
    assignee: personLabel(ws, item.assignee_id),
    owner: ws.companies.find((company) => company.id === item.owner_company_id)?.name,
    label: ws.labels.find((label) => label.id === item.category_id)?.name,
    component: ws.components.find((component) => component.id === item.component_id)?.name,
    project: ws.projects.find((project) => project.id === item.project_id)?.name,
    due_date: item.due_date,
    parent: parent ? keyOf(ws, parent.item_number) : null,
    archived: item.archived_at ? true : null,
    updated_at: item.updated_at,
  });
}

export async function describeIssue(ctx: ToolContext, ws: Workspace, item: Item, withComments = true) {
  const db = ctx.supabase;
  const [children, relations, pulls, githubIssues, comments] = await Promise.all([
    db.from("items").select("id, item_number, title, status").eq("parent_id", item.id).order("item_number"),
    db.from("item_relations").select("*").or(`item_id.eq.${item.id},related_item_id.eq.${item.id}`),
    db.from("pull_requests").select("*").eq("item_id", item.id).order("created_at"),
    db.from("github_issues").select("*").eq("item_id", item.id).order("created_at"),
    withComments
      ? db.from("comments").select("*").eq("item_id", item.id).order("created_at")
      : Promise.resolve({ data: [], error: null }),
  ]);
  const relationRows = (relations.data ?? []) as ItemRelation[];
  const sides = relationRows.flatMap((row) => relationFrom(item.id, row) ?? []);
  const others = await briefs(ctx, [item.parent_id, ...sides.map((side) => side.otherId)]);
  const brief = (row: ItemBrief) => ({ key: keyOf(ws, row.item_number), title: row.title, status: row.status });
  const parent = item.parent_id ? others.get(item.parent_id) : null;

  return compact({
    ...summarize(ws, item, others),
    id: item.id,
    url: urlOf(ctx, ws, item.item_number),
    workspace: ws.name,
    done: isDoneStatus(item.status),
    parent: parent ? brief(parent) : null,
    reporter:
      item.reporter_name || item.reporter_email || item.reporter_source
        ? compact({ name: item.reporter_name, email: item.reporter_email, source: item.reporter_source })
        : null,
    created_by: personLabel(ws, item.created_by),
    created_at: item.created_at,
    description: item.description,
    sub_issues: ((children.data ?? []) as ItemBrief[]).map(brief),
    relations: sides.flatMap((side) => {
      const other = others.get(side.otherId);
      return other ? [{ relation: side.kind, ...brief(other) }] : [];
    }),
    pull_requests: ((pulls.data ?? []) as PullRequest[]).map((pr) => ({
      repository: pr.repository,
      number: pr.number,
      title: pr.title,
      state: pr.state,
      url: pr.url,
    })),
    github_issues: ((githubIssues.data ?? []) as GithubIssue[]).map((row) => ({
      repository: row.repository,
      number: row.number,
      url: row.url,
    })),
    comments: ((comments.data ?? []) as Comment[]).map((comment) => ({
      id: comment.id,
      author: personLabel(ws, comment.user_id),
      created_at: comment.created_at,
      body: comment.body,
    })),
  });
}

export type ItemPatch = Partial<
  Pick<Item, "title" | "description" | "status" | "priority" | "assignee_id" | "category_id" | "component_id" | "owner_company_id" | "project_id" | "parent_id" | "due_date" | "archived_at" | "reporter_name" | "reporter_email" | "reporter_source">
>;
export type Change = [ActivityLog["action_type"], string | null, string | null];

/** The activity entries for a patch, worded like the ones the app writes. */
export function describeChanges(ws: Workspace, before: Item, patch: ItemPatch, parents: Map<string, ItemBrief>) {
  const changes: Change[] = [];
  const changed = <K extends keyof ItemPatch>(key: K) => key in patch && (patch[key] ?? null) !== (before[key] ?? null);
  const labelName = (id: string | null | undefined) => ws.labels.find((label) => label.id === id)?.name ?? "None";
  const parentKey = (id: string | null | undefined) => {
    const parent = id ? parents.get(id) : null;
    return parent ? keyOf(ws, parent.item_number) : null;
  };
  const person = (id: string | null | undefined) => {
    const profile = id ? ws.members.find((m) => m.user_id === id)?.profile : null;
    return id ? (profile?.full_name || profile?.email || "Former member") : "Unassigned";
  };

  if (changed("status")) changes.push(["status_change", before.status, patch.status!]);
  if (changed("priority")) {
    changes.push(["priority_change", priorityLabel(before.priority ?? 0), priorityLabel(patch.priority ?? 0)]);
  }
  if (changed("assignee_id")) changes.push(["assignee_change", person(before.assignee_id), person(patch.assignee_id)]);
  if (changed("category_id")) changes.push(["category_change", labelName(before.category_id), labelName(patch.category_id)]);
  if (changed("component_id")) {
    const name = (id: string | null | undefined) => ws.components.find((component) => component.id === id)?.name ?? "None";
    changes.push(["component_change", name(before.component_id), name(patch.component_id)]);
  }
  if (changed("owner_company_id")) {
    const name = (id: string | null | undefined) => ws.companies.find((company) => company.id === id)?.name ?? "None";
    changes.push(["owner_company_change", name(before.owner_company_id), name(patch.owner_company_id)]);
  }
  if (changed("parent_id")) changes.push(["parent_change", parentKey(before.parent_id), parentKey(patch.parent_id)]);
  if (changed("project_id")) {
    const name = (id: string | null | undefined) => ws.projects.find((project) => project.id === id)?.name ?? null;
    changes.push(["project_change", name(before.project_id), name(patch.project_id)]);
  }
  if (changed("due_date")) changes.push(["due_date_change", before.due_date ?? null, patch.due_date ?? null]);
  if (changed("archived_at")) {
    changes.push(["archive_change", before.archived_at ? "archived" : null, patch.archived_at ? "archived" : null]);
  }
  if (changed("title")) changes.push(["title_change", before.title, patch.title!]);
  if (changed("description")) changes.push(["description_change", before.description ?? "", patch.description ?? ""]);
  if (changed("reporter_name") || changed("reporter_email") || changed("reporter_source")) {
    changes.push(["reporter_update", reporterText(before), reporterText({ ...before, ...patch })]);
  }
  return changes;
}

export async function logActivity(ctx: ToolContext, itemId: string, changes: Change[]) {
  if (changes.length === 0) return;
  const { error } = await ctx.supabase.from("activity_log").insert(
    changes.map(([type, from, to]) => ({
      item_id: itemId,
      user_id: ctx.userId,
      action_type: type,
      from_value: from,
      to_value: to,
    }))
  );
  if (error) console.error("Failed to log activity:", error.message);
}

/** Saves a patch and records what changed. Returns the issue as it is afterwards. */
export async function applyPatch(ctx: ToolContext, ws: Workspace, before: Item, patch: ItemPatch) {
  const parents = await briefs(ctx, [before.parent_id, patch.parent_id ?? null]);
  const changes = describeChanges(ws, before, patch, parents);
  if (changes.length === 0) return before;
  const { data, error } = await ctx.supabase.from("items").update(patch).eq("id", before.id).select();
  if (error) throw new ToolError(`Couldn't update ${keyOf(ws, before.item_number)}: ${error.message}`);
  const after = (data as Item[] | null)?.[0];
  if (!after) throw new ToolError(`You can't change ${keyOf(ws, before.item_number)}`);
  await logActivity(ctx, before.id, changes);
  return after;
}

/** The fields create_issue and update_issue share. */
export async function readIssueFields(ctx: ToolContext, ws: Workspace, args: Args, current: Item | null) {
  const patch: ItemPatch = {};
  const status = optionalText(args, "status");
  if (status) patch.status = findStatus(ws, status);
  if (has(args, "priority")) patch.priority = parsePriority(args.priority);

  const assignee = clearableText(args, "assignee");
  if (assignee !== undefined) patch.assignee_id = assignee === null ? null : findMember(ctx, ws, assignee);

  const label = clearableText(args, "label");
  if (label !== undefined) patch.category_id = label === null ? null : findLabel(ws, label).id;

  const component = clearableText(args, "component");
  if (component !== undefined) patch.component_id = component === null ? null : findComponent(ws, component).id;

  const owner = clearableText(args, "owner");
  if (owner !== undefined) patch.owner_company_id = owner === null ? null : findOwnerCompany(ws, owner).id;

  const project = clearableText(args, "project");
  if (project !== undefined) patch.project_id = project === null ? null : findProject(ws, project).id;

  const due = clearableText(args, "due_date");
  if (due !== undefined) patch.due_date = due === null ? null : parseDate("due_date", due);

  const reporterName = clearableText(args, "reporter_name");
  if (reporterName !== undefined) patch.reporter_name = reporterName;
  const reporterEmail = clearableText(args, "reporter_email");
  if (reporterEmail !== undefined) patch.reporter_email = reporterEmail?.toLowerCase() ?? null;
  const source = clearableText(args, "reporter_source");
  if (source !== undefined) patch.reporter_source = source === null ? null : parseSource(source);

  const parent = clearableText(args, "parent");
  if (parent !== undefined) {
    if (parent === null) patch.parent_id = null;
    else {
      const found = await findIssue(ctx, { issue: parent, workspace: ws.id });
      if (found.item.id === current?.id) throw new ToolError("An issue can't be its own parent");
      patch.parent_id = found.item.id;
    }
  }
  return patch;
}

// ---------------------------------------------------------------------------
// Argument schemas
// ---------------------------------------------------------------------------

export const WORKSPACE_ARG = {
  type: "string",
  description: "Workspace name, key (the prefix of its issue keys) or id. Only needed when you belong to several.",
};
export const ISSUE_ARG = { type: "string", description: 'Issue key like "NET-12" (or its number or id)' };
export const PRIORITY_ARG = { type: "string", enum: ["urgent", "high", "medium", "low", "none"] };
export const REPORTER_ARGS = {
  reporter_name: { type: "string", description: "Who raised the issue, when that isn't you" },
  reporter_email: { type: "string" },
  reporter_source: { type: "string", description: `Where the issue came from: ${REPORTER_SOURCES.join(", ")}. New top-level issues from Client go to triage.` },
};
export const PROJECT_ARG = { type: "string", description: "Project name, id or link" };
export const TEMPLATE_ARG = { type: "string", description: "Template name or id" };
export const TEMPLATE_KIND_ARG = {
  type: "string",
  enum: ["issue", "document", "project"],
  description: "What the template creates: an issue, a document or a project.",
};
