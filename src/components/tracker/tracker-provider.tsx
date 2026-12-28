"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { pullRequestRef, type GithubLink, type GithubLinkKind } from "@/lib/github";
import { createClient, usingDemoData } from "@/lib/supabase/client";
import {
  DEFAULT_ITEM_STATUSES,
  type ActivityLog,
  type Category,
  type Comment,
  type Company,
  type CompanyDomain,
  type Component,
  type DocumentTemplate,
  type IssueTemplate,
  type Item,
  type ProjectTemplate,
  type ItemRelation,
  type Notification,
  type Profile,
  type GithubIssue,
  type PullRequest,
  type Status,
  type WorkspaceMember,
} from "@/lib/types";
import {
  attachmentUrl,
  duplicateStatus,
  isDoneStatus,
  issueKey,
  newUuid,
  normalizeItem,
  personName,
  priorityLabel,
  relationFrom,
  relationRow,
  reporterText,
  workspacePrefix,
  type RelationKind,
} from "@/lib/tracker";
import { toast } from "./toaster";
import { usePlanning, type PlanningActions, type PlanningData, type PlanningInit } from "./use-planning";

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
    | "archived_at"
    | "milestone_id"
    | "project_id"
  >
>;

/** A relation as seen from one issue, e.g. "blocked by" the issue `otherId`. */
export interface RelationEntry {
  relation: ItemRelation;
  kind: RelationKind;
  otherId: string;
}

export type TemplateDraft = Pick<
  IssueTemplate,
  "name" | "title" | "description" | "status" | "priority" | "category_id" | "component_id"
>;
export type DocumentTemplateDraft = Pick<DocumentTemplate, "name" | "title" | "content">;
export type ProjectTemplateDraft = Pick<ProjectTemplate, "name" | "summary" | "description">;
export interface TemplateDocumentDraft {
  title: string;
  content: string;
}

export interface UploadedAttachment {
  id: string;
  url: string;
  name: string;
  image: boolean;
}

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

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
  project_id: string | null;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
}

export interface TrackerInit extends PlanningInit {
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
  initialRelations: ItemRelation[];
  initialNotifications: Notification[];
  initialFavorites: string[];
  initialTemplates: IssueTemplate[];
  initialDocumentTemplates: DocumentTemplate[];
  initialProjectTemplates: ProjectTemplate[];
  initialSubscriptions: string[];
  initialPullRequests: PullRequest[];
  initialGithubIssues: GithubIssue[];
}

export interface TrackerData extends PlanningData {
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
  relationsByItem: Map<string, RelationEntry[]>;
  /** The current user's notifications in this workspace, newest first. */
  notifications: Notification[];
  unreadCount: number;
  /** Favourite issue ids, oldest favourite first. */
  favoriteIds: string[];
  templates: IssueTemplate[];
  documentTemplates: DocumentTemplate[];
  projectTemplates: ProjectTemplate[];
  /** Issues the current user gets notified about. */
  subscribedIds: Set<string>;
  /** Linked GitHub pull requests per issue id, newest first. */
  pullRequestsByItem: Map<string, PullRequest[]>;
  /** Linked GitHub issues per issue id, oldest first. */
  githubIssuesByItem: Map<string, GithubIssue[]>;
}

export interface IssueUpdate {
  id: string;
  patch: IssuePatch;
}

export interface TrackerActions extends PlanningActions {
  updateIssue: (id: string, patch: IssuePatch) => Promise<boolean>;
  updateIssues: (updates: IssueUpdate[]) => Promise<boolean>;
  createIssue: (draft: IssueDraft) => Promise<Item | null>;
  /** Resolves to the ids that were actually deleted. */
  deleteIssues: (ids: string[]) => Promise<string[]>;
  swapOrder: (moving: Item, target: Item, direction: "up" | "down") => Promise<void>;
  addComment: (itemId: string, body: string) => Promise<Comment | null>;
  editComment: (commentId: string, body: string) => Promise<boolean>;
  deleteComment: (commentId: string) => Promise<boolean>;
  toggleReaction: (commentId: string, emoji: string, add: boolean) => Promise<boolean>;
  setSubscribed: (itemId: string, subscribed: boolean) => Promise<boolean>;
  /** Adds "itemId <kind> otherId" for each of `itemIds`. */
  addRelation: (kind: RelationKind, itemIds: string[], otherId: string) => Promise<boolean>;
  removeRelation: (relation: ItemRelation) => Promise<boolean>;
  linkGithub: (itemId: string, link: GithubLink) => Promise<boolean>;
  unlinkGithub: (kind: GithubLinkKind, id: string) => Promise<boolean>;
  markNotificationsRead: (ids: string[], read: boolean) => Promise<void>;
  deleteNotifications: (ids: string[]) => Promise<void>;
  toggleFavorite: (itemId: string) => Promise<boolean>;
  saveTemplate: (draft: TemplateDraft, id?: string) => Promise<IssueTemplate | null>;
  deleteTemplate: (id: string) => Promise<boolean>;
  saveDocumentTemplate: (draft: DocumentTemplateDraft, id?: string) => Promise<DocumentTemplate | null>;
  deleteDocumentTemplate: (id: string) => Promise<boolean>;
  saveProjectTemplate: (
    draft: ProjectTemplateDraft,
    documents: TemplateDocumentDraft[],
    id?: string
  ) => Promise<ProjectTemplate | null>;
  deleteProjectTemplate: (id: string) => Promise<boolean>;
  loadProjectTemplateDocuments: (templateId: string) => Promise<TemplateDocumentDraft[]>;
  uploadAttachment: (file: File, itemId: string | null) => Promise<UploadedAttachment | null>;
  ensureProfiles: (ids: string[]) => Promise<void>;
  refetchItems: () => Promise<void>;
  refetchCategories: () => Promise<void>;
  refetchComponents: () => Promise<void>;
  refetchCompanies: () => Promise<void>;
  refetchStatuses: () => Promise<void>;
  refetchCompanyDomains: () => Promise<void>;
  refetchMembers: () => Promise<void>;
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
  { column: "archived_at", label: "Archiving isn't", migration: "0017_inbox_relations_attachments.sql" },
  { column: "milestone_id", label: "Milestones aren't", migration: "0030_project_milestones.sql" },
  { column: "project_id", label: "Projects aren't", migration: "0022_projects_documents_initiatives.sql" },
];

/** The migration a failed write needs, when the error is about a column that doesn't exist yet. */
function missingMigration(message: string | undefined) {
  if (!message || !/(column|schema|exist)/i.test(message)) return null;
  return COLUMN_MIGRATIONS.find((entry) => message.includes(entry.column)) ?? null;
}

function groupByItem<T extends { item_id: string }>(rows: T[]) {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.item_id);
    if (list) list.push(row);
    else map.set(row.item_id, [row]);
  }
  return map;
}

function githubError(title: string, message: string) {
  const missing = /(could not find the function|does not exist|schema cache)/i.test(message);
  toast.error(title, missing ? "Run supabase migration 0028_github_links.sql, then try again." : message);
}

const MIGRATION_0017 = "0017_inbox_relations_attachments.sql";

/** Error toast that points at migration 0017 when its tables or bucket don't exist yet. */
function writeError(title: string, message: string | undefined) {
  if (message && /(does not exist|could not find the table|schema cache|bucket not found)/i.test(message)) {
    toast.error(title, `Run supabase migration ${MIGRATION_0017}, then try again.`);
  } else {
    toast.error(title, message);
  }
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
  const [relations, setRelations] = useState<ItemRelation[]>(init.initialRelations);
  const [notifications, setNotifications] = useState<Notification[]>(init.initialNotifications);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(init.initialFavorites);
  const [templates, setTemplates] = useState<IssueTemplate[]>(init.initialTemplates);
  const [documentTemplates, setDocumentTemplates] = useState<DocumentTemplate[]>(init.initialDocumentTemplates);
  const [projectTemplates, setProjectTemplates] = useState<ProjectTemplate[]>(init.initialProjectTemplates);
  const [subscriptions, setSubscriptions] = useState<string[]>(init.initialSubscriptions);
  const subscribedIds = useMemo(() => new Set(subscriptions), [subscriptions]);
  const [pullRequests, setPullRequests] = useState<PullRequest[]>(init.initialPullRequests);
  const pullRequestsByItem = useMemo(
    () => groupByItem(pullRequests.slice().sort((a, b) => b.created_at.localeCompare(a.created_at))),
    [pullRequests]
  );
  const [githubIssues, setGithubIssues] = useState<GithubIssue[]>(init.initialGithubIssues);
  const githubIssuesByItem = useMemo(
    () => groupByItem(githubIssues.slice().sort((a, b) => a.created_at.localeCompare(b.created_at))),
    [githubIssues]
  );
  const currentUserId = init.currentUser.id;

  const [memberRows, setMemberRows] = useState<Member[]>(init.initialMembers);
  const members = useMemo(
    () => memberRows.filter((m, i, all) => all.findIndex((c) => c.user_id === m.user_id) === i),
    [memberRows]
  );
  const myRole = members.find((m) => m.user_id === currentUserId)?.role ?? init.userRole;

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

  const relationsByItem = useMemo(() => {
    const map = new Map<string, RelationEntry[]>();
    for (const relation of relations) {
      for (const id of [relation.item_id, relation.related_item_id]) {
        const side = relationFrom(id, relation);
        if (!side || !itemById.has(id) || !itemById.has(side.otherId)) continue;
        const list = map.get(id);
        const entry = { relation, ...side };
        if (list) list.push(entry);
        else map.set(id, [entry]);
      }
    }
    return map;
  }, [relations, itemById]);

  const visibleFavorites = useMemo(() => favoriteIds.filter((id) => itemById.has(id)), [favoriteIds, itemById]);

  const profilesRef = useRef(profilesById);
  useEffect(() => {
    profilesRef.current = profilesById;
  }, [profilesById]);
  const ensureProfiles = useCallback(
    async (ids: string[]) => {
      const missing = Array.from(new Set(ids.filter((id) => id && !profilesRef.current.has(id))));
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

  const detachProject = useCallback((projectId: string) => {
    setItems((previous) => previous.map((item) => (item.project_id === projectId ? { ...item, project_id: null, milestone_id: null } : item)));
  }, []);
  const detachMilestone = useCallback((id: string) => {
    setItems((previous) => previous.map((item) => item.milestone_id === id ? { ...item, milestone_id: null } : item));
  }, []);
  const { planning, planningActions } = usePlanning({
    supabase,
    workspaceId,
    currentUserId,
    init,
    onProjectDeleted: detachProject,
    onMilestoneDeleted: detachMilestone,
    ensureProfiles,
  });

  const { projectById, initiativeById, documentById } = planning;
  const visibleNotifications = useMemo(
    () =>
      notifications.filter(
        (n) =>
          (n.item_id && itemById.has(n.item_id)) ||
          (n.document_id && documentById.has(n.document_id)) ||
          (n.project_id && projectById.has(n.project_id)) ||
          (n.initiative_id && initiativeById.has(n.initiative_id))
      ),
    [notifications, itemById, documentById, projectById, initiativeById]
  );
  const unreadCount = useMemo(() => visibleNotifications.filter((n) => !n.read_at).length, [visibleNotifications]);

  const data: TrackerData = useMemo(
    () => ({
      ...planning,
      workspace: init.workspace,
      workspaces: init.workspaces,
      prefix: workspacePrefix(init.workspace.name),
      currentUser: init.currentUser,
      isAdmin: myRole === "admin",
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
      relationsByItem,
      notifications: visibleNotifications,
      unreadCount,
      favoriteIds: visibleFavorites,
      templates,
      documentTemplates,
      projectTemplates,
      subscribedIds,
      pullRequestsByItem,
      githubIssuesByItem,
    }),
    [
      planning,
      activityVersion,
      relationsByItem,
      visibleNotifications,
      unreadCount,
      visibleFavorites,
      templates,
      documentTemplates,
      projectTemplates,
      subscribedIds,
      pullRequestsByItem,
      githubIssuesByItem,
      init.workspace,
      init.workspaces,
      init.currentUser,
      myRole,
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

  const lastItemsRead = useRef(0);
  const refetchItems = useCallback(async () => {
    const startedAt = ++clock.current;
    const { data: rows, error } = await supabase.from("items").select("*").eq("workspace_id", workspaceId);
    if (error) {
      console.error("Failed to fetch issues:", error.message);
      return;
    }
    if (startedAt < lastItemsRead.current) return;
    lastItemsRead.current = startedAt;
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

  const refetchMembers = useCallback(async () => {
    const { data: rows, error } = await supabase
      .from("workspace_members")
      .select("workspace_id, user_id, role, company_id, created_at")
      .eq("workspace_id", workspaceId);
    if (error || !rows) return;
    const memberList = rows as WorkspaceMember[];
    if (!memberList.some((m) => m.user_id === currentUserId)) {
      window.location.assign("/workspaces");
      return;
    }
    const ids = memberList.map((m) => m.user_id);
    const { data: profiles } = await supabase.from("profiles").select("*").in("id", ids);
    const byId = new Map(((profiles ?? []) as Profile[]).map((p) => [p.id, p]));
    setMemberRows(memberList.map((m) => ({ ...m, profile: byId.get(m.user_id) ?? null })));
  }, [supabase, workspaceId, currentUserId]);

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

  const refetchRelations = useCallback(async () => {
    const { data: rows, error } = await supabase.from("item_relations").select("*").eq("workspace_id", workspaceId);
    if (!error && rows) setRelations(rows as ItemRelation[]);
  }, [supabase, workspaceId]);

  const pullRead = useRef(0);
  const refetchPullRequests = useCallback(async () => {
    const read = ++pullRead.current;
    const { data: rows, error } = await supabase.from("pull_requests").select("*").eq("workspace_id", workspaceId);
    if (!error && rows && read === pullRead.current) setPullRequests(rows as PullRequest[]);
  }, [supabase, workspaceId]);

  const refetchGithubIssues = useCallback(async () => {
    const { data: rows, error } = await supabase.from("github_issues").select("*").eq("workspace_id", workspaceId);
    if (!error && rows) setGithubIssues(rows as GithubIssue[]);
  }, [supabase, workspaceId]);

  const refetchNotifications = useCallback(async () => {
    const { data: rows, error } = await supabase
      .from("notifications")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("user_id", currentUserId)
      .order("created_at", { ascending: false })
      .limit(300);
    if (error || !rows) return;
    setNotifications(rows as Notification[]);
    void ensureProfiles((rows as Notification[]).map((n) => n.actor_id ?? ""));
  }, [supabase, workspaceId, currentUserId, ensureProfiles]);

  const refetchFavorites = useCallback(async () => {
    const { data: rows, error } = await supabase
      .from("item_favorites")
      .select("item_id")
      .eq("workspace_id", workspaceId)
      .eq("user_id", currentUserId)
      .order("created_at");
    if (!error && rows) setFavoriteIds((rows as { item_id: string }[]).map((row) => row.item_id));
  }, [supabase, workspaceId, currentUserId]);

  const refetchSubscriptions = useCallback(async () => {
    const { data: rows, error } = await supabase
      .from("item_subscriptions")
      .select("item_id")
      .eq("workspace_id", workspaceId)
      .eq("user_id", currentUserId);
    if (!error && rows) setSubscriptions((rows as { item_id: string }[]).map((row) => row.item_id));
  }, [supabase, workspaceId, currentUserId]);

  const refetchTemplates = useCallback(async () => {
    const { data: rows, error } = await supabase
      .from("issue_templates")
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("name");
    if (!error && rows) setTemplates(rows as IssueTemplate[]);
  }, [supabase, workspaceId]);

  const refetchDocumentTemplates = useCallback(async () => {
    const { data: rows, error } = await supabase
      .from("document_templates")
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("name");
    if (!error && rows) setDocumentTemplates(rows as DocumentTemplate[]);
  }, [supabase, workspaceId]);

  const refetchProjectTemplates = useCallback(async () => {
    const { data: rows, error } = await supabase
      .from("project_templates")
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("name");
    if (!error && rows) setProjectTemplates(rows as ProjectTemplate[]);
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
    if (changed("project_id")) {
      const name = (id: string | null | undefined) => (id ? d.projectById.get(id)?.name ?? null : null);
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
  }, []);

  const updateIssues = useCallback(
    async (updates: IssueUpdate[]) => {
      const prepared = updates.flatMap(({ id, patch }) => {
        const before = dataRef.current.items.find((item) => item.id === id);
        if (!before) return [];
        if ("project_id" in patch && patch.project_id !== before.project_id && before.milestone_id && !("milestone_id" in patch)) {
          patch = { ...patch, milestone_id: null };
        }
        const reassigned = "milestone_id" in patch && patch.milestone_id !== before.milestone_id;
        const changes = describeChanges(before, patch);
        const isReorder = "sort_order" in patch && patch.sort_order !== before.sort_order;
        return changes.length > 0 || isReorder || reassigned ? [{ id, patch, changes }] : [];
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

      // Optional columns are only sent when set, so creating keeps working before migrations 0015, 0016 and 0022.
      const optional: Partial<Pick<Item, "priority" | "parent_id" | "due_date" | "project_id">> = {};
      if (draft.priority) optional.priority = draft.priority;
      if (draft.parent_id) optional.parent_id = draft.parent_id;
      if (draft.due_date) optional.due_date = draft.due_date;
      if (draft.project_id) optional.project_id = draft.project_id;

      let result = await supabase
        .from("items")
        .insert({ ...base, ...optional })
        .select()
        .single();
      for (let attempt = 0; attempt < 4 && result.error; attempt++) {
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
      void refetchSubscriptions();
      return created;
    },
    [supabase, workspaceId, init.currentUser.id, logActivity, refetchSubscriptions]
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
      void refetchSubscriptions();
      return row as Comment;
    },
    [supabase, init.currentUser.id, refetchSubscriptions]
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

  const editComment = useCallback(
    async (commentId: string, body: string) => {
      const { data: rows, error } = await supabase
        .from("comments")
        .update({ body, edited_at: new Date().toISOString() })
        .eq("id", commentId)
        .select("id");
      if (error || !rows?.length) {
        writeError(
          "Couldn't edit comment",
          error?.message ?? `Only the author can edit a comment. Editing needs supabase migration ${MIGRATION_0017}.`
        );
        return false;
      }
      setActivityVersion((v) => v + 1);
      return true;
    },
    [supabase]
  );

  const toggleReaction = useCallback(
    async (commentId: string, emoji: string, add: boolean) => {
      const { error } = add
        ? await supabase.from("comment_reactions").insert({ comment_id: commentId, user_id: currentUserId, emoji })
        : await supabase
            .from("comment_reactions")
            .delete()
            .eq("comment_id", commentId)
            .eq("user_id", currentUserId)
            .eq("emoji", emoji);
      if (error && !/duplicate key/i.test(error.message)) {
        writeError("Couldn't save reaction", error.message);
        return false;
      }
      return true;
    },
    [supabase, currentUserId]
  );

  const setSubscribed = useCallback(
    async (itemId: string, subscribed: boolean) => {
      setSubscriptions((previous) =>
        subscribed ? Array.from(new Set([...previous, itemId])) : previous.filter((id) => id !== itemId)
      );
      const { error } = subscribed
        ? await supabase
            .from("item_subscriptions")
            .upsert(
              { item_id: itemId, user_id: currentUserId, workspace_id: workspaceId },
              { onConflict: "item_id,user_id", ignoreDuplicates: true }
            )
        : await supabase.from("item_subscriptions").delete().eq("item_id", itemId).eq("user_id", currentUserId);
      if (error) {
        writeError(subscribed ? "Couldn't subscribe" : "Couldn't unsubscribe", error.message);
        await refetchSubscriptions();
        return false;
      }
      return true;
    },
    [supabase, currentUserId, workspaceId, refetchSubscriptions]
  );

  const logRelation = useCallback(
    async (row: Pick<ItemRelation, "item_id" | "related_item_id" | "type">, added: boolean) => {
      const d = dataRef.current;
      const entries = [row.item_id, row.related_item_id].flatMap((id) => {
        const side = relationFrom(id, row);
        const other = side ? d.itemById.get(side.otherId) : null;
        if (!side || !other) return [];
        const value = `${side.kind}:${issueKey(d.prefix, other)}`;
        return [
          {
            item_id: id,
            user_id: currentUserId,
            action_type: "relation_change" as const,
            from_value: added ? null : value,
            to_value: added ? value : null,
          },
        ];
      });
      if (entries.length === 0) return;
      const { error } = await supabase.from("activity_log").insert(entries);
      if (error) console.error("Failed to log relation change:", error.message);
      setActivityVersion((v) => v + 1);
    },
    [supabase, currentUserId]
  );

  const addRelation = useCallback(
    async (kind: RelationKind, itemIds: string[], otherId: string) => {
      const d = dataRef.current;
      const existing = relations;
      const rows = itemIds
        .filter((id) => id !== otherId && d.itemById.has(id) && d.itemById.has(otherId))
        .map((id) => relationRow(kind, id, otherId))
        .filter(
          (row, i, all) =>
            all.findIndex((r) => r.item_id === row.item_id && r.related_item_id === row.related_item_id) === i &&
            !existing.some(
              (r) => r.item_id === row.item_id && r.related_item_id === row.related_item_id && r.type === row.type
            )
        );
      // An issue is a duplicate of at most one other issue.
      const duplicates = rows.filter((row) => row.type === "duplicate");
      if (duplicates.length > 1 && new Set(duplicates.map((row) => row.item_id)).size < duplicates.length) {
        toast.error("Couldn't mark duplicates", "An issue can only be a duplicate of one other issue.");
        return false;
      }
      if (rows.length === 0) return true;

      const replaced = existing.filter(
        (r) => r.type === "duplicate" && duplicates.some((row) => row.item_id === r.item_id)
      );
      if (replaced.length > 0) {
        const { error } = await supabase
          .from("item_relations")
          .delete()
          .in(
            "id",
            replaced.map((r) => r.id)
          );
        if (error) {
          writeError("Couldn't update duplicate", error.message);
          return false;
        }
        for (const relation of replaced) void logRelation(relation, false);
      }

      const now = new Date().toISOString();
      const optimistic: ItemRelation[] = rows.map((row) => ({
        ...row,
        id: newUuid(),
        workspace_id: workspaceId,
        created_by: currentUserId,
        created_at: now,
      }));
      setRelations((previous) => [...previous.filter((r) => !replaced.includes(r)), ...optimistic]);

      const { data: inserted, error } = await supabase.from("item_relations").insert(optimistic).select();
      if (error) {
        setRelations((previous) => previous.filter((r) => !optimistic.includes(r)));
        writeError("Couldn't add relation", error.message);
        await refetchRelations();
        return false;
      }
      const saved = (inserted ?? []) as ItemRelation[];
      setRelations((previous) => [...previous.filter((r) => !optimistic.includes(r) && !saved.some((s) => s.id === r.id)), ...saved]);
      for (const row of rows) void logRelation(row, true);

      // Duplicates are closed, like in Linear.
      const closeTo = duplicateStatus(d.statusNames);
      if (closeTo) {
        const toClose = duplicates
          .map((row) => d.itemById.get(row.item_id))
          .filter((item): item is Item => !!item && !isDoneStatus(item.status));
        if (toClose.length > 0) await updateIssues(toClose.map((item) => ({ id: item.id, patch: { status: closeTo } })));
      }
      return true;
    },
    [supabase, workspaceId, currentUserId, relations, logRelation, refetchRelations, updateIssues]
  );

  const removeRelation = useCallback(
    async (relation: ItemRelation) => {
      setRelations((previous) => previous.filter((r) => r.id !== relation.id));
      const { data: rows, error } = await supabase.from("item_relations").delete().eq("id", relation.id).select("id");
      if (error || !rows?.length) {
        writeError("Couldn't remove relation", error?.message ?? "It may already have been removed.");
        await refetchRelations();
        return false;
      }
      void logRelation(relation, false);
      return true;
    },
    [supabase, logRelation, refetchRelations]
  );

  const linkGithub = useCallback(
    async (itemId: string, link: GithubLink) => {
      const { data: added, error } = await supabase.rpc("link_github", {
        p_item_id: itemId,
        p_kind: link.kind,
        p_repository: link.repository,
        p_number: link.number,
      });
      if (error) {
        githubError(`Couldn't link ${pullRequestRef(link)}`, error.message);
        return false;
      }
      await (link.kind === "issue" ? refetchGithubIssues() : refetchPullRequests());
      if (!added) toast(`${pullRequestRef(link)} is already linked`);
      return true;
    },
    [supabase, refetchPullRequests, refetchGithubIssues]
  );

  const unlinkGithub = useCallback(
    async (kind: GithubLinkKind, id: string) => {
      if (kind === "issue") setGithubIssues((previous) => previous.filter((row) => row.id !== id));
      else setPullRequests((previous) => previous.filter((row) => row.id !== id));
      const { data: removed, error } = await supabase.rpc("unlink_github", { p_kind: kind, p_id: id });
      if (error || !removed) {
        githubError("Couldn't unlink it", error?.message ?? "It may already have been unlinked.");
        await (kind === "issue" ? refetchGithubIssues() : refetchPullRequests());
        return false;
      }
      return true;
    },
    [supabase, refetchPullRequests, refetchGithubIssues]
  );

  const markNotificationsRead = useCallback(
    async (ids: string[], read: boolean) => {
      const targets = new Set(
        notifications.filter((n) => ids.includes(n.id) && (read ? !n.read_at : !!n.read_at)).map((n) => n.id)
      );
      if (targets.size === 0) return;
      const readAt = read ? new Date().toISOString() : null;
      setNotifications((previous) => previous.map((n) => (targets.has(n.id) ? { ...n, read_at: readAt } : n)));
      const { error } = await supabase
        .from("notifications")
        .update({ read_at: readAt })
        .in("id", Array.from(targets));
      if (error) {
        writeError("Couldn't update notifications", error.message);
        await refetchNotifications();
      }
    },
    [supabase, notifications, refetchNotifications]
  );

  const deleteNotifications = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const gone = new Set(ids);
      setNotifications((previous) => previous.filter((n) => !gone.has(n.id)));
      const { error } = await supabase.from("notifications").delete().in("id", ids);
      if (error) {
        writeError("Couldn't delete notifications", error.message);
        await refetchNotifications();
      }
    },
    [supabase, refetchNotifications]
  );

  const toggleFavorite = useCallback(
    async (itemId: string) => {
      const wasFavorite = favoriteIds.includes(itemId);
      setFavoriteIds((previous) => (wasFavorite ? previous.filter((id) => id !== itemId) : [...previous, itemId]));
      const { error } = wasFavorite
        ? await supabase.from("item_favorites").delete().eq("item_id", itemId).eq("user_id", currentUserId)
        : await supabase
            .from("item_favorites")
            .insert({ item_id: itemId, user_id: currentUserId, workspace_id: workspaceId });
      if (error && !/duplicate key/i.test(error.message)) {
        writeError(wasFavorite ? "Couldn't remove favourite" : "Couldn't add favourite", error.message);
        await refetchFavorites();
        return false;
      }
      return true;
    },
    [supabase, favoriteIds, currentUserId, workspaceId, refetchFavorites]
  );

  const saveTemplate = useCallback(
    async (draft: TemplateDraft, id?: string) => {
      const payload = {
        ...draft,
        name: draft.name.trim(),
        title: draft.title.trim(),
        description: draft.description?.trim() || null,
      };
      const result = id
        ? await supabase.from("issue_templates").update(payload).eq("id", id).select().single()
        : await supabase
            .from("issue_templates")
            .insert({ ...payload, workspace_id: workspaceId, created_by: currentUserId })
            .select()
            .single();
      if (result.error || !result.data) {
        writeError("Couldn't save template", result.error?.message);
        return null;
      }
      const saved = result.data as IssueTemplate;
      setTemplates((previous) =>
        [...previous.filter((t) => t.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name))
      );
      return saved;
    },
    [supabase, workspaceId, currentUserId]
  );

  const deleteTemplate = useCallback(
    async (id: string) => {
      const { data: rows, error } = await supabase.from("issue_templates").delete().eq("id", id).select("id");
      if (error || !rows?.length) {
        writeError("Couldn't delete template", error?.message);
        return false;
      }
      setTemplates((previous) => previous.filter((t) => t.id !== id));
      return true;
    },
    [supabase]
  );

  const templateError = useCallback((title: string, message: string | undefined) => {
    if (message && /(does not exist|could not find the table|schema cache)/i.test(message)) {
      toast.error(title, "Run supabase migration 0032_planning_templates.sql, then try again.");
    } else {
      toast.error(title, message);
    }
  }, []);

  const saveDocumentTemplate = useCallback(
    async (draft: DocumentTemplateDraft, id?: string) => {
      const payload = { name: draft.name.trim(), title: draft.title.trim(), content: draft.content };
      const result = id
        ? await supabase.from("document_templates").update(payload).eq("id", id).select().single()
        : await supabase
            .from("document_templates")
            .insert({ ...payload, workspace_id: workspaceId, created_by: currentUserId })
            .select()
            .single();
      if (result.error || !result.data) {
        templateError("Couldn't save template", result.error?.message);
        return null;
      }
      const saved = result.data as DocumentTemplate;
      setDocumentTemplates((previous) =>
        [...previous.filter((t) => t.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name))
      );
      return saved;
    },
    [supabase, workspaceId, currentUserId, templateError]
  );

  const deleteDocumentTemplate = useCallback(
    async (id: string) => {
      const { data: rows, error } = await supabase.from("document_templates").delete().eq("id", id).select("id");
      if (error || !rows?.length) {
        templateError("Couldn't delete template", error?.message);
        return false;
      }
      setDocumentTemplates((previous) => previous.filter((t) => t.id !== id));
      return true;
    },
    [supabase, templateError]
  );

  const saveProjectTemplate = useCallback(
    async (draft: ProjectTemplateDraft, documents: TemplateDocumentDraft[], id?: string) => {
      const payload = {
        name: draft.name.trim(),
        summary: draft.summary?.trim() || null,
        description: draft.description?.trim() || null,
      };
      const result = id
        ? await supabase.from("project_templates").update(payload).eq("id", id).select().single()
        : await supabase
            .from("project_templates")
            .insert({ ...payload, workspace_id: workspaceId, created_by: currentUserId })
            .select()
            .single();
      if (result.error || !result.data) {
        templateError("Couldn't save template", result.error?.message);
        return null;
      }
      const saved = result.data as ProjectTemplate;
      const cleaned = documents
        .map((doc) => ({ title: doc.title.trim(), content: doc.content }))
        .filter((doc) => doc.title);
      const removed = await supabase.from("project_template_documents").delete().eq("template_id", saved.id);
      if (removed.error) {
        templateError("Couldn't save the template's documents", removed.error.message);
        return null;
      }
      if (cleaned.length > 0) {
        const { error } = await supabase.from("project_template_documents").insert(
          cleaned.map((doc, position) => ({
            template_id: saved.id,
            workspace_id: workspaceId,
            position,
            title: doc.title,
            content: doc.content,
          }))
        );
        if (error) {
          templateError("Couldn't save the template's documents", error.message);
          return null;
        }
      }
      setProjectTemplates((previous) =>
        [...previous.filter((t) => t.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name))
      );
      return saved;
    },
    [supabase, workspaceId, currentUserId, templateError]
  );

  const deleteProjectTemplate = useCallback(
    async (id: string) => {
      const { data: rows, error } = await supabase.from("project_templates").delete().eq("id", id).select("id");
      if (error || !rows?.length) {
        templateError("Couldn't delete template", error?.message);
        return false;
      }
      setProjectTemplates((previous) => previous.filter((t) => t.id !== id));
      return true;
    },
    [supabase, templateError]
  );

  const loadProjectTemplateDocuments = useCallback(
    async (templateId: string) => {
      const { data, error } = await supabase
        .from("project_template_documents")
        .select("title, content")
        .eq("template_id", templateId)
        .order("position")
        .order("created_at");
      if (error) {
        templateError("Couldn't load the template's documents", error.message);
        return [];
      }
      return (data ?? []) as TemplateDocumentDraft[];
    },
    [supabase, templateError]
  );

  // Its own channel, so a database without migration 0032 can't break the others.
  useEffect(() => {
    const channel = supabase
      .channel(`tracker-planning-templates-${workspaceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "document_templates", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchDocumentTemplates()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "project_templates", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchProjectTemplates()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, workspaceId, refetchDocumentTemplates, refetchProjectTemplates]);

  const uploadAttachment = useCallback(
    async (file: File, itemId: string | null) => {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        toast.error(`${file.name} is too large`, "Files can be up to 25 MB.");
        return null;
      }
      const id = newUuid();
      const safeName = file.name.replace(/[^\w.-]+/g, "_").slice(-120) || "file";
      const path = `${workspaceId}/${id}/${safeName}`;
      const { error: uploadError } = await supabase.storage
        .from("attachments")
        .upload(path, file, { contentType: file.type || undefined, upsert: false });
      if (uploadError) {
        writeError(`Couldn't upload ${file.name}`, uploadError.message);
        return null;
      }
      const { error } = await supabase.from("attachments").insert({
        id,
        workspace_id: workspaceId,
        item_id: itemId,
        path,
        name: file.name,
        content_type: file.type || null,
        size: file.size,
        uploaded_by: currentUserId,
      });
      if (error) {
        await supabase.storage.from("attachments").remove([path]);
        writeError(`Couldn't upload ${file.name}`, error.message);
        return null;
      }
      return { id, url: attachmentUrl(id), name: file.name, image: file.type.startsWith("image/") };
    },
    [supabase, workspaceId, currentUserId]
  );

  // Kept apart from the main channel so a missing migration 0017 can't break live issue updates.
  useEffect(() => {
    const channel = supabase
      .channel(`tracker-collab-${workspaceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${currentUserId}` },
        () => refetchNotifications()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "item_relations", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchRelations()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "item_favorites", filter: `user_id=eq.${currentUserId}` },
        () => refetchFavorites()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "issue_templates", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchTemplates()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "item_subscriptions", filter: `user_id=eq.${currentUserId}` },
        () => refetchSubscriptions()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [
    supabase,
    workspaceId,
    currentUserId,
    refetchNotifications,
    refetchRelations,
    refetchFavorites,
    refetchTemplates,
    refetchSubscriptions,
  ]);

  // Realtime does not replay changes missed while a tab was asleep.
  useEffect(() => {
    if (usingDemoData()) void refetchItems();
    const catchUp = () => {
      if (document.visibilityState !== "visible") return;
      void refetchPullRequests();
      void refetchItems();
    };
    document.addEventListener("visibilitychange", catchUp);
    window.addEventListener("online", catchUp);
    return () => {
      document.removeEventListener("visibilitychange", catchUp);
      window.removeEventListener("online", catchUp);
    };
  }, [refetchItems, refetchPullRequests]);

  // Its own channel, so a database without migration 0019 can't break the others.
  useEffect(() => {
    const channel = supabase
      .channel(`tracker-github-${workspaceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pull_requests", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchPullRequests()
      )
      // Deletes carry only the row's id, so they never match the filter above.
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "pull_requests" }, () => refetchPullRequests())
      .subscribe((status: string) => {
        if (status === "SUBSCRIBED") void refetchPullRequests();
      });
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, workspaceId, refetchPullRequests]);

  // Its own channel too, for a database without migration 0028.
  useEffect(() => {
    const channel = supabase
      .channel(`tracker-github-issues-${workspaceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "github_issues", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchGithubIssues()
      )
      // Deletes carry only the row's id, so they never match the filter above.
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "github_issues" }, () => refetchGithubIssues())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, workspaceId, refetchGithubIssues]);

  useEffect(() => {
    const channel = supabase
      .channel(`tracker-${workspaceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "items", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchItems()
      )
      // Deletes only carry the row's id, so the workspace filter above never matches them.
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "items" }, () => refetchItems())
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
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "workspace_members", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchMembers()
      )
      .subscribe((status: string) => {
        if (status === "SUBSCRIBED") void refetchItems();
      });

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
    refetchMembers,
  ]);

  const actions: TrackerActions = useMemo(
    () => ({
      ...planningActions,
      updateIssue,
      updateIssues,
      createIssue,
      deleteIssues,
      swapOrder,
      addComment,
      editComment,
      deleteComment,
      toggleReaction,
      setSubscribed,
      addRelation,
      removeRelation,
      linkGithub,
      unlinkGithub,
      markNotificationsRead,
      deleteNotifications,
      toggleFavorite,
      saveTemplate,
      deleteTemplate,
      saveDocumentTemplate,
      deleteDocumentTemplate,
      saveProjectTemplate,
      deleteProjectTemplate,
      loadProjectTemplateDocuments,
      uploadAttachment,
      ensureProfiles,
      refetchItems,
      refetchCategories,
      refetchComponents,
      refetchCompanies,
      refetchStatuses,
      refetchCompanyDomains,
      refetchMembers,
    }),
    [
      planningActions,
      updateIssue,
      updateIssues,
      createIssue,
      deleteIssues,
      swapOrder,
      addComment,
      editComment,
      deleteComment,
      toggleReaction,
      setSubscribed,
      addRelation,
      removeRelation,
      linkGithub,
      unlinkGithub,
      markNotificationsRead,
      deleteNotifications,
      toggleFavorite,
      saveTemplate,
      deleteTemplate,
      saveDocumentTemplate,
      deleteDocumentTemplate,
      saveProjectTemplate,
      deleteProjectTemplate,
      loadProjectTemplateDocuments,
      uploadAttachment,
      ensureProfiles,
      refetchItems,
      refetchCategories,
      refetchComponents,
      refetchCompanies,
      refetchStatuses,
      refetchCompanyDomains,
      refetchMembers,
    ]
  );

  return (
    <DataContext.Provider value={data}>
      <ActionsContext.Provider value={actions}>{children}</ActionsContext.Provider>
    </DataContext.Provider>
  );
}
