import type { SupabaseClient } from "@supabase/supabase-js";
import {
  PRIORITIES,
  duplicateStatus,
  isDoneStatus,
  priorityLabel,
  relationFrom,
  relationRow,
  statusMeta,
  workspacePrefix,
  type RelationKind,
} from "@/lib/tracker";
import {
  CATEGORY_COLORS,
  DEFAULT_ITEM_STATUSES,
  type ActivityLog,
  type Category,
  type Comment,
  type Component,
  type Item,
  type ItemRelation,
  type Profile,
  type PullRequest,
} from "@/lib/types";

/**
 * The tools behind the MCP endpoint (/api/mcp), which the fixpls command line tool calls too.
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

type Args = Record<string, unknown>;
type JsonSchema = Record<string, unknown>;

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  readOnly: boolean;
  run: (ctx: ToolContext, args: Args) => Promise<unknown>;
}

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

function has(args: Args, key: string) {
  return args[key] !== undefined;
}

function optionalText(args: Args, key: string) {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") throw new ToolError(`"${key}" must be text`);
  return value.trim() || undefined;
}

function requiredText(args: Args, key: string) {
  const value = optionalText(args, key);
  if (!value) throw new ToolError(`"${key}" is required`);
  return value;
}

/** For fields that can be cleared: null, "" and "none" all mean "no value". */
function clearableText(args: Args, key: string) {
  if (!has(args, key)) return undefined;
  const value = optionalText(args, key);
  return !value || value.toLowerCase() === "none" ? null : value;
}

function optionalBoolean(args: Args, key: string) {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "false") return value === "true";
  throw new ToolError(`"${key}" must be true or false`);
}

function optionalInteger(args: Args, key: string, min: number, max: number) {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  const number = typeof value === "string" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isInteger(number)) throw new ToolError(`"${key}" must be a whole number`);
  return Math.min(max, Math.max(min, number));
}

function parsePriority(value: unknown) {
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

function parseDueDate(value: string) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ToolError('"due_date" must be a date like 2026-03-31');
  }
  return value;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// Workspaces
// ---------------------------------------------------------------------------

interface WorkspaceRef {
  id: string;
  name: string;
  /** The prefix of issue keys, e.g. "NET" in NET-12. */
  key: string;
  role: string;
}

interface Member {
  user_id: string;
  role: string;
  profile: Pick<Profile, "id" | "email" | "full_name"> | null;
}

/** A workspace with everything needed to read and write its issues. */
interface Workspace extends WorkspaceRef {
  statuses: string[];
  labels: Category[];
  components: Component[];
  members: Member[];
}

function check<T>(result: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (result.error) throw new ToolError(`${what}: ${result.error.message}`);
  return (result.data ?? []) as NonNullable<T>;
}

async function listWorkspaces(ctx: ToolContext): Promise<WorkspaceRef[]> {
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

function describeWorkspaces(all: WorkspaceRef[]) {
  return all.map((ws) => `${ws.name} (${ws.key})`).join(", ");
}

function pickWorkspace(all: WorkspaceRef[], ref: string | undefined): WorkspaceRef {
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

async function loadWorkspace(ctx: ToolContext, ref: WorkspaceRef): Promise<Workspace> {
  const db = ctx.supabase;
  const [statuses, labels, components, memberships] = await Promise.all([
    db.from("statuses").select("name").eq("workspace_id", ref.id).order("sort_order"),
    db.from("categories").select("*").eq("workspace_id", ref.id).order("name"),
    db.from("components").select("*").eq("workspace_id", ref.id).order("name"),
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
    components: (components.data ?? []) as Component[],
    members: memberRows.map((m) => ({ ...m, profile: profiles.find((p) => p?.id === m.user_id) ?? null })),
  };
}

async function workspaceFor(ctx: ToolContext, args: Args) {
  return loadWorkspace(ctx, pickWorkspace(await listWorkspaces(ctx), optionalText(args, "workspace")));
}

function personLabel(ws: Workspace, userId: string | null | undefined) {
  if (!userId) return null;
  const profile = ws.members.find((m) => m.user_id === userId)?.profile;
  if (!profile) return "Former member";
  return profile.full_name ? `${profile.full_name} <${profile.email}>` : profile.email;
}

/** A member by "me", email, the part of the email before the @, name or id. */
function findMember(ctx: ToolContext, ws: Workspace, ref: string) {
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

function findStatus(ws: Workspace, ref: string) {
  const found = ws.statuses.find((name) => name.toLowerCase() === ref.toLowerCase());
  if (!found) throw new ToolError(`No status "${ref}". Statuses: ${ws.statuses.join(", ")}`);
  return found;
}

function findLabel(ws: Workspace, ref: string) {
  const found = ws.labels.find((label) => label.name.toLowerCase() === ref.toLowerCase() || label.id === ref);
  if (!found) {
    const names = ws.labels.map((label) => label.name).join(", ") || "none yet";
    throw new ToolError(`No label "${ref}". Labels: ${names}. An admin can add one with create_label.`);
  }
  return found;
}

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------

function keyOf(ws: WorkspaceRef, itemNumber: number) {
  return `${ws.key}-${itemNumber}`;
}

function urlOf(ctx: ToolContext, ws: WorkspaceRef, itemNumber: number) {
  return `${ctx.origin}/workspaces/${ws.id}?issue=${itemNumber}`;
}

/** Splits "NET-12" into its workspace key and number. A bare "12" has no key. */
function parseIssueRef(ref: string) {
  const match = ref.match(/^(?:([A-Za-z0-9]+)-)?#?(\d+)$/);
  return match ? { key: match[1]?.toUpperCase() ?? null, number: Number(match[2]) } : null;
}

/** An issue by key ("NET-12"), by number within `workspace`, or by id. */
async function findIssue(ctx: ToolContext, args: Args, field = "issue"): Promise<{ ws: Workspace; item: Item }> {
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

type ItemBrief = Pick<Item, "id" | "item_number" | "title" | "status">;

async function briefs(ctx: ToolContext, ids: (string | null)[]) {
  const wanted = Array.from(new Set(ids.filter((id): id is string => !!id)));
  if (wanted.length === 0) return new Map<string, ItemBrief>();
  const rows = check(
    await ctx.supabase.from("items").select("id, item_number, title, status").in("id", wanted),
    "Couldn't load related issues"
  ) as ItemBrief[];
  return new Map(rows.map((row) => [row.id, row]));
}

/** Drops empty fields, so results stay short. */
function compact<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0))
  );
}

function summarize(ws: Workspace, item: Item, parents: Map<string, ItemBrief>) {
  const parent = item.parent_id ? parents.get(item.parent_id) : null;
  return compact({
    key: keyOf(ws, item.item_number),
    title: item.title,
    status: item.status,
    priority: item.priority ? priorityLabel(item.priority) : null,
    assignee: personLabel(ws, item.assignee_id),
    label: ws.labels.find((label) => label.id === item.category_id)?.name,
    due_date: item.due_date,
    parent: parent ? keyOf(ws, parent.item_number) : null,
    archived: item.archived_at ? true : null,
    updated_at: item.updated_at,
  });
}

async function describeIssue(ctx: ToolContext, ws: Workspace, item: Item, withComments = true) {
  const db = ctx.supabase;
  const [children, relations, pulls, comments] = await Promise.all([
    db.from("items").select("id, item_number, title, status").eq("parent_id", item.id).order("item_number"),
    db.from("item_relations").select("*").or(`item_id.eq.${item.id},related_item_id.eq.${item.id}`),
    db.from("pull_requests").select("*").eq("item_id", item.id).order("created_at"),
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
    component: ws.components.find((component) => component.id === item.component_id)?.name,
    parent: parent ? brief(parent) : null,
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
    comments: ((comments.data ?? []) as Comment[]).map((comment) => ({
      id: comment.id,
      author: personLabel(ws, comment.user_id),
      created_at: comment.created_at,
      body: comment.body,
    })),
  });
}

type ItemPatch = Partial<
  Pick<Item, "title" | "description" | "status" | "priority" | "assignee_id" | "category_id" | "parent_id" | "due_date" | "archived_at">
>;
type Change = [ActivityLog["action_type"], string | null, string | null];

/** The activity entries for a patch, worded like the ones the app writes. */
function describeChanges(ws: Workspace, before: Item, patch: ItemPatch, parents: Map<string, ItemBrief>) {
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
  if (changed("parent_id")) changes.push(["parent_change", parentKey(before.parent_id), parentKey(patch.parent_id)]);
  if (changed("due_date")) changes.push(["due_date_change", before.due_date ?? null, patch.due_date ?? null]);
  if (changed("archived_at")) {
    changes.push(["archive_change", before.archived_at ? "archived" : null, patch.archived_at ? "archived" : null]);
  }
  if (changed("title")) changes.push(["title_change", before.title, patch.title!]);
  if (changed("description")) changes.push(["description_change", before.description ?? "", patch.description ?? ""]);
  return changes;
}

async function logActivity(ctx: ToolContext, itemId: string, changes: Change[]) {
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
async function applyPatch(ctx: ToolContext, ws: Workspace, before: Item, patch: ItemPatch) {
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
async function readIssueFields(ctx: ToolContext, ws: Workspace, args: Args, current: Item | null) {
  const patch: ItemPatch = {};
  const status = optionalText(args, "status");
  if (status) patch.status = findStatus(ws, status);
  if (has(args, "priority")) patch.priority = parsePriority(args.priority);

  const assignee = clearableText(args, "assignee");
  if (assignee !== undefined) patch.assignee_id = assignee === null ? null : findMember(ctx, ws, assignee);

  const label = clearableText(args, "label");
  if (label !== undefined) patch.category_id = label === null ? null : findLabel(ws, label).id;

  const due = clearableText(args, "due_date");
  if (due !== undefined) patch.due_date = due === null ? null : parseDueDate(due);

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
// Tools
// ---------------------------------------------------------------------------

const WORKSPACE_ARG = {
  type: "string",
  description: "Workspace name, key (the prefix of its issue keys) or id. Only needed when you belong to several.",
};
const ISSUE_ARG = { type: "string", description: 'Issue key like "NET-12" (or its number or id)' };
const PRIORITY_ARG = { type: "string", enum: ["urgent", "high", "medium", "low", "none"] };

const SORTS = {
  updated: { column: "updated_at", ascending: false },
  created: { column: "created_at", ascending: false },
  number: { column: "item_number", ascending: true },
  due: { column: "due_date", ascending: true },
} as const;

const RELATIONS: RelationKind[] = ["blocks", "blocked_by", "related", "duplicate_of"];

export const TOOLS: Tool[] = [
  {
    name: "list_workspaces",
    title: "List workspaces",
    description: "The workspaces you belong to, with the key that prefixes their issue keys, and who the API token acts as.",
    inputSchema: { type: "object", properties: {} },
    readOnly: true,
    run: async (ctx) => {
      const [all, profile] = await Promise.all([
        listWorkspaces(ctx),
        ctx.supabase.from("profiles").select("email, full_name").eq("id", ctx.userId).maybeSingle(),
      ]);
      return {
        acting_as: compact({ name: profile.data?.full_name, email: profile.data?.email }),
        workspaces: all.map((ws) => ({ ...ws, url: `${ctx.origin}/workspaces/${ws.id}` })),
      };
    },
  },
  {
    name: "get_workspace",
    title: "Get workspace",
    description:
      "A workspace's statuses, labels, components and members: the values that list_issues, create_issue and update_issue accept.",
    inputSchema: { type: "object", properties: { workspace: WORKSPACE_ARG } },
    readOnly: true,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      return {
        id: ws.id,
        name: ws.name,
        key: ws.key,
        your_role: ws.role,
        url: `${ctx.origin}/workspaces/${ws.id}`,
        statuses: ws.statuses.map((name) => ({ name, type: statusMeta(name).type })),
        priorities: ["urgent", "high", "medium", "low", "none"],
        labels: ws.labels.map((label) => label.name),
        components: ws.components.map((component) => component.name),
        members: ws.members.map((m) =>
          compact({ name: m.profile?.full_name, email: m.profile?.email, role: m.role, you: m.user_id === ctx.userId || null })
        ),
      };
    },
  },
  {
    name: "list_issues",
    title: "List issues",
    description:
      "Lists and searches a workspace's issues, newest changes first. Shows open issues unless `state`, `status` or `archived` says otherwise. " +
      "Descriptions and comments are left out: read them with get_issue.",
    inputSchema: {
      type: "object",
      properties: {
        workspace: WORKSPACE_ARG,
        query: { type: "string", description: "Text to find in titles and descriptions" },
        state: {
          type: "string",
          enum: ["open", "done", "all"],
          description: "open (default): not completed or canceled. done: completed or canceled.",
        },
        status: {
          description: "Only these statuses (exact names, see get_workspace)",
          anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
        },
        assignee: { type: "string", description: '"me", "none", or a member\'s email or name' },
        label: { type: "string", description: 'A label name, or "none"' },
        priority: PRIORITY_ARG,
        parent: { type: "string", description: "Only sub-issues of this issue (a key like NET-12)" },
        archived: { type: "boolean", description: "List archived issues instead of current ones" },
        sort: { type: "string", enum: Object.keys(SORTS), description: "Default: updated" },
        limit: { type: "integer", minimum: 1, maximum: 200, description: "Default 50" },
        offset: { type: "integer", minimum: 0 },
      },
    },
    readOnly: true,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const limit = optionalInteger(args, "limit", 1, 200) ?? 50;
      const offset = optionalInteger(args, "offset", 0, 1_000_000) ?? 0;
      const sortName = optionalText(args, "sort") ?? "updated";
      const sort = SORTS[sortName as keyof typeof SORTS];
      if (!sort) throw new ToolError(`"sort" must be one of: ${Object.keys(SORTS).join(", ")}`);

      const archived = optionalBoolean(args, "archived") ?? false;
      let query = ctx.supabase.from("items").select("*", { count: "exact" }).eq("workspace_id", ws.id);
      query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);

      const statusArg = args.status;
      const wanted = (Array.isArray(statusArg) ? statusArg : statusArg == null ? [] : [statusArg]).map((name) =>
        findStatus(ws, String(name))
      );
      const state = optionalText(args, "state") ?? (wanted.length > 0 || archived ? "all" : "open");
      if (!["open", "done", "all"].includes(state)) throw new ToolError('"state" must be open, done or all');
      const names = (wanted.length > 0 ? wanted : ws.statuses).filter(
        (name) => state === "all" || isDoneStatus(name) === (state === "done")
      );
      if (wanted.length > 0 || state !== "all") query = query.in("status", names);

      const assignee = clearableText(args, "assignee");
      if (assignee === null) query = query.is("assignee_id", null);
      else if (assignee) query = query.eq("assignee_id", findMember(ctx, ws, assignee));

      const label = clearableText(args, "label");
      if (label === null) query = query.is("category_id", null);
      else if (label) query = query.eq("category_id", findLabel(ws, label).id);

      if (has(args, "priority")) query = query.eq("priority", parsePriority(args.priority));

      const parent = optionalText(args, "parent");
      if (parent) query = query.eq("parent_id", (await findIssue(ctx, { issue: parent, workspace: ws.id })).item.id);

      const text = optionalText(args, "query");
      if (text) {
        const pattern = `"%${text.replace(/[\\"]/g, "\\$&")}%"`;
        const asKey = parseIssueRef(text);
        const filters = [`title.ilike.${pattern}`, `description.ilike.${pattern}`];
        if (asKey && asKey.number < 2 ** 31) filters.push(`item_number.eq.${asKey.number}`);
        query = query.or(filters.join(","));
      }

      const { data, error, count } = await query
        .order(sort.column, { ascending: sort.ascending, nullsFirst: false })
        .order("item_number", { ascending: false })
        .range(offset, offset + limit - 1);
      if (error) throw new ToolError(`Couldn't list issues: ${error.message}`);
      const items = (data ?? []) as Item[];
      const parents = await briefs(
        ctx,
        items.map((item) => item.parent_id)
      );
      return {
        workspace: ws.name,
        total: count ?? items.length,
        offset,
        issues: items.map((item) => summarize(ws, item, parents)),
      };
    },
  },
  {
    name: "get_issue",
    title: "Get issue",
    description:
      "One issue in full: its Markdown description, properties, sub-issues, relations, linked pull requests and comments.",
    inputSchema: {
      type: "object",
      properties: {
        issue: ISSUE_ARG,
        workspace: WORKSPACE_ARG,
        comments: { type: "boolean", description: "Include comments (default true)" },
      },
      required: ["issue"],
    },
    readOnly: true,
    run: async (ctx, args) => {
      const { ws, item } = await findIssue(ctx, args);
      return describeIssue(ctx, ws, item, optionalBoolean(args, "comments") ?? true);
    },
  },
  {
    name: "create_issue",
    title: "Create issue",
    description:
      "Creates an issue: a bug, a task, a spec or a plan. The description is Markdown and can be as long as it needs to be. " +
      "Break a plan into steps by creating sub-issues with `parent`.",
    inputSchema: {
      type: "object",
      properties: {
        workspace: WORKSPACE_ARG,
        title: { type: "string" },
        description: { type: "string", description: "Markdown" },
        status: { type: "string", description: "Defaults to the workspace's first open status" },
        priority: PRIORITY_ARG,
        assignee: { type: "string", description: '"me", or a member\'s email or name' },
        label: { type: "string", description: "A label name (see get_workspace)" },
        parent: { type: "string", description: "Key of the issue this is a sub-issue of" },
        due_date: { type: "string", description: "YYYY-MM-DD" },
      },
      required: ["title"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const title = requiredText(args, "title");
      const fields = await readIssueFields(ctx, ws, args, null);
      const { data, error } = await ctx.supabase
        .from("items")
        .insert({
          workspace_id: ws.id,
          title,
          description: optionalText(args, "description") ?? null,
          created_by: ctx.userId,
          ...fields,
          status: fields.status ?? ws.statuses.find((name) => !isDoneStatus(name)) ?? ws.statuses[0],
        })
        .select()
        .single();
      if (error || !data) throw new ToolError(`Couldn't create the issue: ${error?.message ?? "nothing was saved"}`);
      const item = data as Item;
      await logActivity(ctx, item.id, [["created", null, item.title]]);
      return describeIssue(ctx, ws, item, false);
    },
  },
  {
    name: "update_issue",
    title: "Update issue",
    description:
      "Changes an issue. Only the fields you pass change. `description` replaces the whole description, so read it with " +
      'get_issue first when editing. Clear assignee, label, parent or due_date with "none".',
    inputSchema: {
      type: "object",
      properties: {
        issue: ISSUE_ARG,
        workspace: WORKSPACE_ARG,
        title: { type: "string" },
        description: { type: "string", description: "Markdown. Replaces the current description." },
        status: { type: "string", description: "A status name (see get_workspace)" },
        priority: PRIORITY_ARG,
        assignee: { type: "string", description: '"me", "none", or a member\'s email or name' },
        label: { type: "string", description: 'A label name, or "none"' },
        parent: { type: "string", description: 'Key of the parent issue, or "none"' },
        due_date: { type: "string", description: 'YYYY-MM-DD, or "none"' },
        archived: { type: "boolean", description: "true archives the issue, false restores it" },
      },
      required: ["issue"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const { ws, item } = await findIssue(ctx, args);
      const patch = await readIssueFields(ctx, ws, args, item);
      const title = optionalText(args, "title");
      if (title) patch.title = title;
      if (has(args, "description")) patch.description = optionalText(args, "description") ?? null;
      const archived = optionalBoolean(args, "archived");
      if (archived !== undefined && archived !== !!item.archived_at) {
        patch.archived_at = archived ? new Date().toISOString() : null;
      }
      if (Object.keys(patch).length === 0) throw new ToolError("Nothing to change: pass at least one field");
      const after = await applyPatch(ctx, ws, item, patch);
      return describeIssue(ctx, ws, after, false);
    },
  },
  {
    name: "add_comment",
    title: "Add comment",
    description: "Comments on an issue, in Markdown. Mention a member with @ and the part of their email before the @.",
    inputSchema: {
      type: "object",
      properties: { issue: ISSUE_ARG, workspace: WORKSPACE_ARG, body: { type: "string", description: "Markdown" } },
      required: ["issue", "body"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const { ws, item } = await findIssue(ctx, args);
      const { data, error } = await ctx.supabase
        .from("comments")
        .insert({ item_id: item.id, user_id: ctx.userId, body: requiredText(args, "body") })
        .select()
        .single();
      if (error || !data) throw new ToolError(`Couldn't post the comment: ${error?.message ?? "nothing was saved"}`);
      const comment = data as Comment;
      return {
        issue: keyOf(ws, item.item_number),
        url: urlOf(ctx, ws, item.item_number),
        comment: { id: comment.id, author: personLabel(ws, comment.user_id), created_at: comment.created_at, body: comment.body },
      };
    },
  },
  {
    name: "link_issues",
    title: "Link issues",
    description:
      "Relates two issues in the same workspace: `issue` blocks, is blocked_by, is related to, or is a duplicate_of `other`. " +
      "Marking an issue as a duplicate also closes it.",
    inputSchema: {
      type: "object",
      properties: {
        issue: ISSUE_ARG,
        relation: { type: "string", enum: RELATIONS },
        other: { type: "string", description: "Key of the other issue" },
        workspace: WORKSPACE_ARG,
      },
      required: ["issue", "relation", "other"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const relation = requiredText(args, "relation") as RelationKind;
      if (!RELATIONS.includes(relation)) throw new ToolError(`"relation" must be one of: ${RELATIONS.join(", ")}`);
      const { ws, item } = await findIssue(ctx, args);
      const { item: other } = await findIssue(ctx, { issue: requiredText(args, "other"), workspace: ws.id });
      if (other.id === item.id) throw new ToolError("An issue can't be related to itself");

      const row = relationRow(relation, item.id, other.id);
      const existing = check(
        await ctx.supabase.from("item_relations").select("*").or(`item_id.eq.${item.id},related_item_id.eq.${item.id}`),
        "Couldn't load relations"
      ) as ItemRelation[];
      const same = (r: ItemRelation) => r.item_id === row.item_id && r.related_item_id === row.related_item_id && r.type === row.type;
      const numbers = new Map([item, other].map((i) => [i.id, i.item_number]));

      if (!existing.some(same)) {
        // An issue is a duplicate of at most one other issue.
        const replaced = row.type === "duplicate" ? existing.filter((r) => r.type === "duplicate" && r.item_id === item.id) : [];
        if (replaced.length > 0) {
          const { error } = await ctx.supabase
            .from("item_relations")
            .delete()
            .in(
              "id",
              replaced.map((r) => r.id)
            );
          if (error) throw new ToolError(`Couldn't replace the duplicate: ${error.message}`);
          const olds = await briefs(
            ctx,
            replaced.map((r) => r.related_item_id)
          );
          for (const r of replaced) {
            const old = olds.get(r.related_item_id);
            if (old) numbers.set(old.id, old.item_number);
            await logRelation(ctx, ws, r, false, numbers);
          }
        }
        const { error } = await ctx.supabase
          .from("item_relations")
          .insert({ ...row, workspace_id: ws.id, created_by: ctx.userId });
        if (error) throw new ToolError(`Couldn't link the issues: ${error.message}`);
        await logRelation(ctx, ws, row, true, numbers);
      }

      let after = item;
      const closeTo = row.type === "duplicate" ? duplicateStatus(ws.statuses) : null;
      if (closeTo && !isDoneStatus(item.status)) after = await applyPatch(ctx, ws, item, { status: closeTo });
      return describeIssue(ctx, ws, after, false);
    },
  },
  {
    name: "unlink_issues",
    title: "Unlink issues",
    description: "Removes the relations between two issues.",
    inputSchema: {
      type: "object",
      properties: { issue: ISSUE_ARG, other: { type: "string", description: "Key of the other issue" }, workspace: WORKSPACE_ARG },
      required: ["issue", "other"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const { ws, item } = await findIssue(ctx, args);
      const { item: other } = await findIssue(ctx, { issue: requiredText(args, "other"), workspace: ws.id });
      const between = `and(item_id.eq.${item.id},related_item_id.eq.${other.id}),and(item_id.eq.${other.id},related_item_id.eq.${item.id})`;
      const { data, error } = await ctx.supabase.from("item_relations").delete().or(between).select();
      if (error) throw new ToolError(`Couldn't unlink the issues: ${error.message}`);
      const removed = (data ?? []) as ItemRelation[];
      const numbers = new Map([item, other].map((i) => [i.id, i.item_number]));
      for (const row of removed) await logRelation(ctx, ws, row, false, numbers);
      return { removed: removed.length, issue: await describeIssue(ctx, ws, item, false) };
    },
  },
  {
    name: "create_label",
    title: "Create label",
    description: 'Adds a label to a workspace, e.g. "Spec" or "Plan", to tell kinds of issues apart. Workspace admins only.',
    inputSchema: {
      type: "object",
      properties: {
        workspace: WORKSPACE_ARG,
        name: { type: "string" },
        color: { type: "string", description: "Hex color like #3b82f6. Picked for you when left out." },
      },
      required: ["name"],
    },
    readOnly: false,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const name = requiredText(args, "name");
      const existing = ws.labels.find((label) => label.name.toLowerCase() === name.toLowerCase());
      if (existing) return { label: existing.name, color: existing.color, created: false };
      const color = optionalText(args, "color") ?? CATEGORY_COLORS[ws.labels.length % CATEGORY_COLORS.length];
      if (!/^#[0-9a-f]{6}$/i.test(color)) throw new ToolError('"color" must be a hex color like #3b82f6');
      const { data, error } = await ctx.supabase
        .from("categories")
        .insert({ workspace_id: ws.id, name, color })
        .select()
        .single();
      if (error || !data) {
        const denied = !error || /row-level security/i.test(error.message);
        throw new ToolError(denied ? "Only workspace admins can add labels" : `Couldn't add the label: ${error.message}`);
      }
      return { label: (data as Category).name, color: (data as Category).color, created: true };
    },
  },
];

async function logRelation(
  ctx: ToolContext,
  ws: Workspace,
  row: Pick<ItemRelation, "item_id" | "related_item_id" | "type">,
  added: boolean,
  numbers: Map<string, number>
) {
  const entries = [row.item_id, row.related_item_id].flatMap((id) => {
    const side = relationFrom(id, row);
    const otherNumber = side ? numbers.get(side.otherId) : undefined;
    if (!side || otherNumber === undefined) return [];
    const value = `${side.kind}:${keyOf(ws, otherNumber)}`;
    return [
      {
        item_id: id,
        user_id: ctx.userId,
        action_type: "relation_change" as const,
        from_value: added ? null : value,
        to_value: added ? value : null,
      },
    ];
  });
  if (entries.length === 0) return;
  const { error } = await ctx.supabase.from("activity_log").insert(entries);
  if (error) console.error("Failed to log relation change:", error.message);
}

export function findTool(name: string) {
  return TOOLS.find((tool) => tool.name === name);
}
