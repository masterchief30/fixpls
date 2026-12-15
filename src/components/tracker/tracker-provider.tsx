"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  DEFAULT_ITEM_STATUSES,
  type ActivityLog,
  type Category,
  type Comment,
  type Company,
  type CompanyDomain,
  type Component,
  type Item,
  type Profile,
  type Status,
  type WorkspaceMember,
} from "@/lib/types";
import { issueKey, normalizeItem, personName, priorityLabel, workspacePrefix } from "@/lib/tracker";
import { toast } from "./toaster";

export type Member = WorkspaceMember & { profile: Profile | null };
export type IssuePatch = Partial<
  Pick<
    Item,
    | "title"
    | "description"
    | "status"
    | "priority"
    | "assignee_id"
    | "category_id"
    | "component_id"
    | "owner_company_id"
    | "reporter_name"
    | "reporter_email"
    | "reporter_source"
    | "sort_order"
    | "parent_id"
    | "due_date"
  >
>;

export interface IssueDraft {
  title: string;
  description: string | null;
  status: string;
  priority: number;
  assignee_id: string | null;
  category_id: string | null;
  component_id: string | null;
  owner_company_id: string | null;
  reporter_name: string | null;
  reporter_email: string | null;
  reporter_source: string | null;
  parent_id: string | null;
  due_date: string | null;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
}

export interface TrackerInit {
  workspace: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
  currentUser: { id: string; email: string | null };
  userRole: "admin" | "member";
  initialItems: Item[];
  initialStatuses: Status[];
  initialCategories: Category[];
  initialComponents: Component[];
  initialCompanies: Company[];
  initialCompanyDomains: CompanyDomain[];
  initialMembers: Member[];
  initialProfiles: Profile[];
}

export interface TrackerData {
  workspace: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
  prefix: string;
  currentUser: { id: string; email: string | null };
  isAdmin: boolean;
  items: Item[];
  itemById: Map<string, Item>;
  /** Sub-issues per parent id, in issue number order. */
  childrenById: Map<string, Item[]>;
  statuses: Status[];
  statusNames: string[];
  categories: Category[];
  components: Component[];
  companies: Company[];
  companyDomains: CompanyDomain[];
  members: Member[];
  profilesById: Map<string, Profile>;
  categoryById: Map<string, Category>;
  componentById: Map<string, Component>;
  companyById: Map<string, Company>;
  personLabel: (userId: string | null | undefined) => string;
  /** Bumped whenever this client writes comments or activity entries. */
  activityVersion: number;
}

export interface IssueUpdate {
  id: string;
  patch: IssuePatch;
}

export interface TrackerActions {
  updateIssue: (id: string, patch: IssuePatch) => Promise<boolean>;
  updateIssues: (updates: IssueUpdate[]) => Promise<boolean>;
  createIssue: (draft: IssueDraft) => Promise<Item | null>;
  /** Resolves to the ids that were actually deleted. */
  deleteIssues: (ids: string[]) => Promise<string[]>;
  swapOrder: (moving: Item, target: Item, direction: "up" | "down") => Promise<void>;
  addComment: (itemId: string, body: string) => Promise<Comment | null>;
  deleteComment: (commentId: string) => Promise<boolean>;
  ensureProfiles: (ids: string[]) => Promise<void>;
  refetchItems: () => Promise<void>;
  refetchCategories: () => Promise<void>;
  refetchComponents: () => Promise<void>;
  refetchCompanies: () => Promise<void>;
  refetchStatuses: () => Promise<void>;
  refetchCompanyDomains: () => Promise<void>;
}

const DataContext = createContext<TrackerData | null>(null);
const ActionsContext = createContext<TrackerActions | null>(null);

export function useTracker() {
  const value = useContext(DataContext);
  if (!value) throw new Error("useTracker must be used inside <TrackerProvider>");
  return value;
}

export function useTrackerActions() {
  const value = useContext(ActionsContext);
  if (!value) throw new Error("useTrackerActions must be used inside <TrackerProvider>");
  return value;
}

type ActivityType = ActivityLog["action_type"];

const COLUMN_MIGRATIONS = [
  { column: "priority", label: "Priority isn't", migration: "0015_item_priority.sql" },
  { column: "parent_id", label: "Sub-issues aren't", migration: "0016_sub_issues_and_due_dates.sql" },
  { column: "due_date", label: "Due dates aren't", migration: "0016_sub_issues_and_due_dates.sql" },
];

/** The migration a failed write needs, when the error is about a column that doesn't exist yet. */
function missingMigration(message: string | undefined) {
  if (!message || !/(column|schema|exist)/i.test(message)) return null;
  return COLUMN_MIGRATIONS.find((entry) => message.includes(entry.column)) ?? null;
}

export function TrackerProvider({ init, children }: { init: TrackerInit; children: ReactNode }) {
  const [supabase] = useState(() => createClient());
  const workspaceId = init.workspace.id;

  const [items, setItems] = useState<Item[]>(() => init.initialItems.map(normalizeItem));
  const [statuses, setStatuses] = useState<Status[]>(init.initialStatuses);
  const [categories, setCategories] = useState<Category[]>(init.initialCategories);
  const [components, setComponents] = useState<Component[]>(init.initialComponents);
  const [companies, setCompanies] = useState<Company[]>(init.initialCompanies);
  const [companyDomains, setCompanyDomains] = useState<CompanyDomain[]>(init.initialCompanyDomains);
  const [extraProfiles, setExtraProfiles] = useState<Profile[]>(init.initialProfiles);
  const [activityVersion, setActivityVersion] = useState(0);

  const members = useMemo(
    () => init.initialMembers.filter((m, i, all) => all.findIndex((c) => c.user_id === m.user_id) === i),
    [init.initialMembers]
  );

  const profilesById = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const profile of extraProfiles) map.set(profile.id, profile);
    for (const member of members) if (member.profile) map.set(member.user_id, member.profile);
    return map;
  }, [extraProfiles, members]);

  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const childrenById = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const item of items) {
      if (!item.parent_id || !itemById.has(item.parent_id)) continue;
      const list = map.get(item.parent_id);
      if (list) list.push(item);
      else map.set(item.parent_id, [item]);
    }
    for (const list of map.values()) list.sort((a, b) => a.item_number - b.item_number);
    return map;
  }, [items, itemById]);
  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const componentById = useMemo(() => new Map(components.map((c) => [c.id, c])), [components]);
  const companyById = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);

  const statusNames = useMemo(() => {
    const base = statuses.length
      ? statuses
          .slice()
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((s) => s.name)
      : [...DEFAULT_ITEM_STATUSES];
    for (const item of items) if (!base.includes(item.status)) base.push(item.status);
    return base;
  }, [statuses, items]);

  const personLabel = useCallback(
    (userId: string | null | undefined) => (userId ? personName(profilesById.get(userId)) : "Unassigned"),
    [profilesById]
  );

  const data: TrackerData = useMemo(
    () => ({
      workspace: init.workspace,
      workspaces: init.workspaces,
      prefix: workspacePrefix(init.workspace.name),
      currentUser: init.currentUser,
      isAdmin: init.userRole === "admin",
      items,
      itemById,
      childrenById,
      statuses,
      statusNames,
      categories,
      components,
      companies,
      companyDomains,
      members,
      profilesById,
      categoryById,
      componentById,
      companyById,
      personLabel,
      activityVersion,
    }),
    [
      activityVersion,
      init.workspace,
      init.workspaces,
      init.currentUser,
      init.userRole,
      items,
      itemById,
      childrenById,
      statuses,
      statusNames,
      categories,
      components,
      companies,
      companyDomains,
      members,
      profilesById,
      categoryById,
      componentById,
      companyById,
      personLabel,
    ]
  );

  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  // Optimistic patches survive refetches that started before the server confirmed them.
  const pending = useRef(new Map<string, { patch: IssuePatch; settledAt: number | null }>());
  const clock = useRef(0);

  const ensureProfiles = useCallback(
    async (ids: string[]) => {
      const missing = Array.from(new Set(ids.filter((id) => id && !dataRef.current.profilesById.has(id))));
      if (missing.length === 0) return;
      const { data: rows } = await supabase.from("profiles").select("*").in("id", missing);
      if (rows?.length) {
        setExtraProfiles((previous) => [
          ...previous.filter((p) => !rows.some((r: Profile) => r.id === p.id)),
          ...(rows as Profile[]),
        ]);
      }
    },
    [supabase]
  );

  const refetchItems = useCallback(async () => {
    const startedAt = ++clock.current;
    const { data: rows, error } = await supabase.from("items").select("*").eq("workspace_id", workspaceId);
    if (error) {
      console.error("Failed to fetch issues:", error.message);
      return;
    }
    for (const [id, entry] of pending.current) {
      if (entry.settledAt !== null && entry.settledAt < startedAt) pending.current.delete(id);
    }
    const merged = ((rows ?? []) as Item[]).map((raw) => {
      const row = normalizeItem(raw);
      const entry = pending.current.get(row.id);
      return entry ? { ...row, ...entry.patch } : row;
    });
    setItems(merged);
    void ensureProfiles(merged.flatMap((row) => [row.assignee_id ?? "", row.created_by]));
  }, [supabase, workspaceId, ensureProfiles]);

  const refetchCategories = useCallback(async () => {
    const { data: rows } = await supabase.from("categories").select("*").eq("workspace_id", workspaceId).order("name");
    if (rows) setCategories(rows as Category[]);
  }, [supabase, workspaceId]);

  const refetchComponents = useCallback(async () => {
    const { data: rows } = await supabase.from("components").select("*").eq("workspace_id", workspaceId).order("name");
    if (rows) setComponents(rows as Component[]);
  }, [supabase, workspaceId]);

  const refetchCompanies = useCallback(async () => {
    const { data: rows } = await supabase.from("companies").select("*").eq("workspace_id", workspaceId).order("name");
    if (rows) setCompanies(rows as Company[]);
  }, [supabase, workspaceId]);

  const refetchStatuses = useCallback(async () => {
    const { data: rows } = await supabase.from("statuses").select("*").eq("workspace_id", workspaceId).order("sort_order");
    if (rows) setStatuses(rows as Status[]);
  }, [supabase, workspaceId]);

  const refetchCompanyDomains = useCallback(async () => {
    const { data: rows } = await supabase
      .from("company_domains")
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("domain");
    if (rows) setCompanyDomains(rows as CompanyDomain[]);
  }, [supabase, workspaceId]);

  const logActivity = useCallback(
    async (itemId: string, actionType: ActivityType, from: string | null, to: string | null) => {
      const { error } = await supabase.from("activity_log").insert({
        item_id: itemId,
        user_id: init.currentUser.id,
        action_type: actionType,
        from_value: from,
        to_value: to,
      });
      if (error) console.error(`Failed to log ${actionType}:`, error.message);
    },
    [supabase, init.currentUser.id]
  );

  const describeChanges = useCallback((before: Item, patch: IssuePatch) => {
    const d = dataRef.current;
    const changes: [ActivityType, string | null, string | null][] = [];
    const changed = <K extends keyof IssuePatch>(key: K) =>
      key in patch && (patch[key] ?? null) !== ((before[key] as IssuePatch[K]) ?? null);

    if (changed("status")) changes.push(["status_change", before.status, patch.status!]);
    if (changed("priority")) {
      changes.push(["priority_change", priorityLabel(before.priority ?? 0), priorityLabel(patch.priority ?? 0)]);
    }
    if (changed("assignee_id")) {
      changes.push(["assignee_change", d.personLabel(before.assignee_id), d.personLabel(patch.assignee_id)]);
    }
    if (changed("category_id")) {
      const name = (id: string | null | undefined) => (id ? d.categoryById.get(id)?.name ?? "None" : "None");
      changes.push(["category_change", name(before.category_id), name(patch.category_id)]);
    }
    if (changed("component_id")) {
      const name = (id: string | null | undefined) => (id ? d.componentById.get(id)?.name ?? "None" : "None");
      changes.push(["component_change", name(before.component_id), name(patch.component_id)]);
    }
    if (changed("owner_company_id")) {
      const name = (id: string | null | undefined) => (id ? d.companyById.get(id)?.name ?? "None" : "None");
      changes.push(["owner_company_change", name(before.owner_company_id), name(patch.owner_company_id)]);
    }
    if (changed("parent_id")) {
      const key = (id: string | null | undefined) => {
        const parent = id ? d.itemById.get(id) : null;
        return parent ? issueKey(d.prefix, parent) : null;
      };
      changes.push(["parent_change", key(before.parent_id), key(patch.parent_id)]);
    }
    if (changed("due_date")) changes.push(["due_date_change", before.due_date ?? null, patch.due_date ?? null]);
    if (changed("title")) changes.push(["title_change", before.title, patch.title!]);
    if (changed("description")) changes.push(["description_change", before.description ?? "", patch.description ?? ""]);
    if (changed("reporter_name") || changed("reporter_email") || changed("reporter_source")) {
      const after = { ...before, ...patch };
      const fmt = (i: Item) => [i.reporter_name ?? "—", i.reporter_email ?? "—", i.reporter_source ?? "—"].join(" | ");
      changes.push(["reporter_update", fmt(before), fmt(after)]);
    }
    return changes;
  }, []);

  const updateIssues = useCallback(
    async (updates: IssueUpdate[]) => {
      const prepared = updates.flatMap(({ id, patch }) => {
        const before = dataRef.current.items.find((item) => item.id === id);
        if (!before) return [];
        const changes = describeChanges(before, patch);
        const isReorder = "sort_order" in patch && patch.sort_order !== before.sort_order;
        return changes.length > 0 || isReorder ? [{ id, patch, changes }] : [];
      });
      if (prepared.length === 0) return true;

      for (const { id, patch } of prepared) {
        const existing = pending.current.get(id);
        pending.current.set(id, { patch: { ...existing?.patch, ...patch }, settledAt: null });
      }
      const patches = new Map(prepared.map(({ id, patch }) => [id, patch]));
      const now = new Date().toISOString();
      setItems((previous) =>
        previous.map((item) => {
          const patch = patches.get(item.id);
          return patch ? { ...item, ...patch, updated_at: now } : item;
        })
      );

      // Issues receiving an identical patch share one request.
      const batches = new Map<string, { patch: IssuePatch; ids: string[] }>();
      for (const { id, patch } of prepared) {
        const key = JSON.stringify(patch);
        const batch = batches.get(key);
        if (batch) batch.ids.push(id);
        else batches.set(key, { patch, ids: [id] });
      }
      const results = await Promise.all(
        Array.from(batches.values()).map(({ patch, ids }) =>
          ids.length === 1
            ? supabase.from("items").update(patch).eq("id", ids[0])
            : supabase.from("items").update(patch).in("id", ids)
        )
      );
      const settledAt = ++clock.current;
      for (const { id } of prepared) {
        const entry = pending.current.get(id);
        if (entry) entry.settledAt = settledAt;
      }

      const error = results.find((result) => result.error)?.error;
      if (error) {
        for (const { id } of prepared) pending.current.delete(id);
        const missing = missingMigration(error.message);
        if (missing) {
          toast.error(`${missing.label} set up yet`, `Run supabase migration ${missing.migration}, then try again.`);
        } else if (/parent/i.test(error.message)) {
          toast.error("Couldn't set parent issue", error.message);
        } else {
          toast.error(prepared.length > 1 ? "Couldn't update issues" : "Couldn't update issue", error.message);
        }
        await refetchItems();
        return false;
      }

      const entries = prepared.flatMap(({ id, changes }) =>
        changes.map(([type, from, to]) => ({
          item_id: id,
          user_id: init.currentUser.id,
          action_type: type,
          from_value: from,
          to_value: to,
        }))
      );
      if (entries.length > 0) {
        const { error: logError } = await supabase.from("activity_log").insert(entries);
        if (logError) console.error("Failed to log activity:", logError.message);
        setActivityVersion((v) => v + 1);
      }
      return true;
    },
    [supabase, describeChanges, refetchItems, init.currentUser.id]
  );

  const updateIssue = useCallback(
    (id: string, patch: IssuePatch) => updateIssues([{ id, patch }]),
    [updateIssues]
  );

  const createIssue = useCallback(
    async (draft: IssueDraft) => {
      const base = {
        workspace_id: workspaceId,
        title: draft.title.trim(),
        description: draft.description?.trim() || null,
        status: draft.status,
        assignee_id: draft.assignee_id,
        category_id: draft.category_id,
        component_id: draft.component_id,
        owner_company_id: draft.owner_company_id,
        reporter_name: draft.reporter_name?.trim() || null,
        reporter_email: draft.reporter_email?.trim().toLowerCase() || null,
        reporter_source: draft.reporter_source,
        created_by: init.currentUser.id,
      };

      // Optional columns are only sent when set, so creating keeps working before migrations 0015/0016.
      const optional: Partial<Pick<Item, "priority" | "parent_id" | "due_date">> = {};
      if (draft.priority) optional.priority = draft.priority;
      if (draft.parent_id) optional.parent_id = draft.parent_id;
      if (draft.due_date) optional.due_date = draft.due_date;

      let result = await supabase
        .from("items")
        .insert({ ...base, ...optional })
        .select()
        .single();
      for (let attempt = 0; attempt < 3 && result.error; attempt++) {
        const missing = missingMigration(result.error.message);
        if (!missing || !(missing.column in optional)) break;
        delete optional[missing.column as keyof typeof optional];
        toast.error(`${missing.label} set up yet`, `Creating the issue without it. Run supabase migration ${missing.migration}.`);
        result = await supabase
          .from("items")
          .insert({ ...base, ...optional })
          .select()
          .single();
      }
      if (result.error || !result.data) {
        toast.error("Couldn't create issue", result.error?.message);
        return null;
      }

      const created: Item = normalizeItem(result.data as Item);
      setItems((previous) => [created, ...previous.filter((item) => item.id !== created.id)]);

      const linkWrites: PromiseLike<{ error: { message: string } | null }>[] = [];
      if (created.component_id) {
        linkWrites.push(
          supabase
            .from("item_component_links")
            .upsert(
              [{ item_id: created.id, workspace_id: workspaceId, component_id: created.component_id }],
              { onConflict: "item_id,component_id" }
            )
        );
      }
      if (created.owner_company_id) {
        linkWrites.push(
          supabase
            .from("item_owner_company_links")
            .upsert(
              [{ item_id: created.id, workspace_id: workspaceId, company_id: created.owner_company_id }],
              { onConflict: "item_id,company_id" }
            )
        );
      }
      const linkResults = await Promise.all(linkWrites);
      for (const { error } of linkResults) if (error) console.error("Issue link write failed:", error.message);
      await logActivity(created.id, "created", null, created.title);
      return created;
    },
    [supabase, workspaceId, init.currentUser.id, logActivity]
  );

  const deleteIssues = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return [];
      const { data: rows, error } = await supabase.from("items").delete().in("id", ids).select("id");
      if (error) {
        toast.error(ids.length > 1 ? "Couldn't delete issues" : "Couldn't delete issue", error.message);
        return [];
      }
      // Row-level security turns a forbidden delete into "0 rows deleted" rather than an error.
      const deleted = ((rows ?? []) as { id: string }[]).map((row) => row.id);
      if (deleted.length < ids.length) {
        toast.error(
          deleted.length === 0 ? "Nothing was deleted" : `${ids.length - deleted.length} of ${ids.length} issues weren't deleted`,
          "Only workspace admins can delete issues."
        );
      }
      const gone = new Set(deleted);
      for (const id of gone) pending.current.delete(id);
      // The database detaches sub-issues of deleted parents (ON DELETE SET NULL); mirror that locally.
      setItems((previous) =>
        previous
          .filter((item) => !gone.has(item.id))
          .map((item) => (item.parent_id && gone.has(item.parent_id) ? { ...item, parent_id: null } : item))
      );
      return deleted;
    },
    [supabase]
  );

  const swapOrder = useCallback(
    async (moving: Item, target: Item, direction: "up" | "down") => {
      let movingOrder = target.sort_order ?? 0;
      let targetOrder = moving.sort_order ?? 0;
      if (movingOrder === targetOrder) {
        movingOrder = direction === "up" ? targetOrder - 1 : targetOrder + 1;
        targetOrder = moving.sort_order ?? 0;
      }
      await updateIssues([
        { id: moving.id, patch: { sort_order: movingOrder } },
        { id: target.id, patch: { sort_order: targetOrder } },
      ]);
    },
    [updateIssues]
  );

  const addComment = useCallback(
    async (itemId: string, body: string) => {
      const { data: row, error } = await supabase
        .from("comments")
        .insert({ item_id: itemId, user_id: init.currentUser.id, body })
        .select()
        .single();
      if (error) {
        toast.error("Couldn't post comment", error.message);
        return null;
      }
      setActivityVersion((v) => v + 1);
      return row as Comment;
    },
    [supabase, init.currentUser.id]
  );

  const deleteComment = useCallback(
    async (commentId: string) => {
      const { data: rows, error } = await supabase.from("comments").delete().eq("id", commentId).select("id");
      if (error || !rows?.length) {
        toast.error("Couldn't delete comment", error?.message ?? "Only the author or a workspace admin can delete it.");
        return false;
      }
      setActivityVersion((v) => v + 1);
      return true;
    },
    [supabase]
  );

  useEffect(() => {
    const channel = supabase
      .channel(`tracker-${workspaceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "items", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchItems()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "categories", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchCategories()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "companies", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchCompanies()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "components", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchComponents()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "statuses", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchStatuses()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "company_domains", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchCompanyDomains()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [
    supabase,
    workspaceId,
    refetchItems,
    refetchCategories,
    refetchCompanies,
    refetchComponents,
    refetchStatuses,
    refetchCompanyDomains,
  ]);

  const actions: TrackerActions = useMemo(
    () => ({
      updateIssue,
      updateIssues,
      createIssue,
      deleteIssues,
      swapOrder,
      addComment,
      deleteComment,
      ensureProfiles,
      refetchItems,
      refetchCategories,
      refetchComponents,
      refetchCompanies,
      refetchStatuses,
      refetchCompanyDomains,
    }),
    [
      updateIssue,
      updateIssues,
      createIssue,
      deleteIssues,
      swapOrder,
      addComment,
      deleteComment,
      ensureProfiles,
      refetchItems,
      refetchCategories,
      refetchComponents,
      refetchCompanies,
      refetchStatuses,
      refetchCompanyDomains,
    ]
  );

  return (
    <DataContext.Provider value={data}>
      <ActionsContext.Provider value={actions}>{children}</ActionsContext.Provider>
    </DataContext.Provider>
  );
}
