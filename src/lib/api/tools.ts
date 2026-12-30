import { duplicateStatus, isDoneStatus, relationFrom, relationRow, reporterForNew, statusMeta, type RelationKind } from "@/lib/tracker";
import { isClosedProject } from "@/lib/planning";
import { CATEGORY_COLORS, type Category, type Comment, type Item, type ItemRelation } from "@/lib/types";
import {
  applyPatch,
  briefs,
  check,
  clearableText,
  compact,
  describeIssue,
  findComponent,
  findIssue,
  findLabel,
  findMember,
  findOwnerCompany,
  findProject,
  findStatus,
  has,
  ISSUE_ARG,
  keyOf,
  listWorkspaces,
  logActivity,
  optionalBoolean,
  optionalInteger,
  optionalText,
  parseIssueRef,
  parsePriority,
  personLabel,
  PRIORITY_ARG,
  PROJECT_ARG,
  readIssueFields,
  REPORTER_ARGS,
  requiredText,
  summarize,
  TEMPLATE_ARG,
  type Tool,
  type ToolContext,
  ToolError,
  urlOf,
  type Workspace,
  WORKSPACE_ARG,
  workspaceFor,
} from "./core";
import { PLANNING_TOOLS } from "./planning-tools";
import { resolveIssueTemplate, TEMPLATE_TOOLS } from "./template-tools";

/**
 * The tools behind the MCP endpoint (/api/mcp), which the fixpls command line tool calls too.
 * This file has the ones for workspaces and issues; planning-tools.ts has projects, documents and initiatives.
 */

export { ToolError, type ToolContext } from "./core";

const SORTS = {
  updated: { column: "updated_at", ascending: false },
  created: { column: "created_at", ascending: false },
  number: { column: "item_number", ascending: true },
  due: { column: "due_date", ascending: true },
} as const;

const RELATIONS: RelationKind[] = ["blocks", "blocked_by", "related", "duplicate_of"];

const ISSUE_TOOLS: Tool[] = [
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
      "A workspace's statuses, labels, components, owner companies, open projects and members: the values that list_issues, create_issue and update_issue accept.",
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
        owners: ws.companies.map((company) => company.name),
        projects: ws.projects.filter((project) => !isClosedProject(project.status)).map((project) => project.name),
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
        owner: { type: "string", description: 'An owner company name or id, or "none"' },
        component: { type: "string", description: 'A component name or id, or "none"' },
        label: { type: "string", description: 'A label name, or "none"' },
        priority: PRIORITY_ARG,
        project: { type: "string", description: 'Only issues in this project (a name, id or link), or "none"' },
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

      const owner = clearableText(args, "owner");
      if (owner === null) query = query.is("owner_company_id", null);
      else if (owner) query = query.eq("owner_company_id", findOwnerCompany(ws, owner).id);

      const component = clearableText(args, "component");
      if (component === null) query = query.is("component_id", null);
      else if (component) query = query.eq("component_id", findComponent(ws, component).id);

      const label = clearableText(args, "label");
      if (label === null) query = query.is("category_id", null);
      else if (label) query = query.eq("category_id", findLabel(ws, label).id);

      if (has(args, "priority")) query = query.eq("priority", parsePriority(args.priority));

      const project = clearableText(args, "project");
      if (project === null) query = query.is("project_id", null);
      else if (project) query = query.eq("project_id", findProject(ws, project).id);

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
      "One issue in full: its Markdown description, properties, sub-issues, relations, linked pull requests, linked GitHub issues and comments.",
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
      "Creates an issue: a bug, a task or any other piece of work. The description is Markdown and can be as long as it needs to be. " +
      "Put it in a project with `project`, and break it into steps by creating sub-issues with `parent`. " +
      "Pass `template` to fill defaults from an issue template (see list_templates); fields you pass win. " +
      "You are recorded as its reporter. When someone else raised it, such as a client, pass the reporter fields, with `reporter_source`.",
    inputSchema: {
      type: "object",
      properties: {
        workspace: WORKSPACE_ARG,
        title: { type: "string", description: "Required unless the template sets one" },
        description: { type: "string", description: "Markdown" },
        status: { type: "string", description: "Defaults to the workspace's first open status" },
        priority: PRIORITY_ARG,
        assignee: { type: "string", description: '"me", or a member\'s email or name' },
        owner: { type: "string", description: "An owner company name or id (see get_workspace)" },
        component: { type: "string", description: "A component name or id (see get_workspace)" },
        label: { type: "string", description: "A label name (see get_workspace)" },
        project: PROJECT_ARG,
        parent: { type: "string", description: "Key of the issue this is a sub-issue of" },
        due_date: { type: "string", description: "YYYY-MM-DD" },
        template: TEMPLATE_ARG,
        ...REPORTER_ARGS,
      },
    },
    readOnly: false,
    run: async (ctx, args) => {
      const ws = await workspaceFor(ctx, args);
      const template = await resolveIssueTemplate(ctx, ws, args);
      const title = optionalText(args, "title") ?? template?.title;
      if (!title) throw new ToolError('"title" is required (or pass a template that sets one)');
      const fields = await readIssueFields(ctx, ws, args, null);
      if (template) {
        const status = template.status
          ? ws.statuses.find((name) => name.toLowerCase() === template.status!.toLowerCase())
          : undefined;
        if (!has(args, "status") && status) fields.status = status;
        if (!has(args, "priority") && template.priority > 0) fields.priority = template.priority;
        if (!has(args, "label") && template.category_id && ws.labels.some((label) => label.id === template.category_id)) {
          fields.category_id = template.category_id;
        }
        if (
          !has(args, "component") &&
          template.component_id &&
          ws.components.some((component) => component.id === template.component_id)
        ) {
          fields.component_id = template.component_id;
        }
      }
      const description = has(args, "description") ? optionalText(args, "description") ?? null : template?.description ?? null;
      const me = ws.members.find((m) => m.user_id === ctx.userId)?.profile;
      const { data, error } = await ctx.supabase
        .from("items")
        .insert({
          workspace_id: ws.id,
          title,
          description,
          created_by: ctx.userId,
          ...fields,
          ...reporterForNew(fields, me),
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
      'get_issue first when editing. Clear assignee, owner, component, label, project, parent, due_date or a reporter field with "none".',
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
        owner: { type: "string", description: 'An owner company name or id, or "none"' },
        component: { type: "string", description: 'A component name or id, or "none"' },
        label: { type: "string", description: 'A label name, or "none"' },
        project: { type: "string", description: 'Project name, id or link, or "none"' },
        parent: { type: "string", description: 'Key of the parent issue, or "none"' },
        due_date: { type: "string", description: 'YYYY-MM-DD, or "none"' },
        ...REPORTER_ARGS,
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

export const TOOLS: Tool[] = [...ISSUE_TOOLS, ...PLANNING_TOOLS, ...TEMPLATE_TOOLS];

export function findTool(name: string) {
  return TOOLS.find((tool) => tool.name === name);
}
