"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { normalizeProject, projectDependencyCreatesCycle } from "@/lib/planning";
import { usingDemoData, type createClient } from "@/lib/supabase/client";
import type {
  DocumentInfo,
  Initiative,
  InitiativeItem,
  InitiativeProject,
  Milestone,
  PlanningDocument,
  PlanningSubscription,
  Project,
  ProjectContributor,
  ProjectDependency,
} from "@/lib/types";
import { toast } from "./toaster";

/** Projects, documents and initiatives (migration 0022), kept beside the issues in TrackerProvider. */

const MIGRATION = "0022_projects_documents_initiatives.sql";
/** Everything but the content, which can be long and is loaded when a document is opened. */
export const DOCUMENT_COLUMNS =
  "id, workspace_id, project_id, initiative_id, title, version, created_by, updated_by, created_at, updated_at";

export type ProjectDraft = Pick<Project, "name" | "summary" | "status" | "lead_id" | "start_date" | "target_date"> & {
  description?: string | null;
};
/** A document template, or the documents a project template starts with. */
export interface TemplateDocumentText {
  title: string;
  content: string;
}
export type ProjectPatch = Partial<ProjectDraft & Pick<Project, "description">>;
export type InitiativeDraft = Pick<Initiative, "name" | "summary" | "status" | "owner_id" | "target_date">;
export type InitiativePatch = Partial<InitiativeDraft & Pick<Initiative, "description">>;
/** Where a document lives. Both null: in the workspace itself. */
export type DocumentPlace = Pick<DocumentInfo, "project_id" | "initiative_id">;
export type DocumentPatch = Partial<DocumentPlace & Pick<DocumentInfo, "title">>;
export type DocumentBody = Pick<PlanningDocument, "content" | "version">;

/** The kinds of page people can subscribe to, like issues. */
export type PageKind = "document" | "project" | "initiative";

const pageColumn = (kind: PageKind) => `${kind}_id` as const;

/** Everyone who subscribes to a page. */
export function pageSubscribers(subscriptions: PlanningSubscription[], kind: PageKind, id: string) {
  return subscriptions.filter((s) => s[pageColumn(kind)] === id).map((s) => s.user_id);
}

export interface PlanningInit {
  initialMilestones: Milestone[];
  initialProjects: Project[];
  initialProjectContributors: ProjectContributor[];
  initialProjectDependencies: ProjectDependency[];
  initialInitiatives: Initiative[];
  initialInitiativeProjects: InitiativeProject[];
  initialInitiativeItems: InitiativeItem[];
  initialDocuments: DocumentInfo[];
  initialPlanningSubscriptions: PlanningSubscription[];
}

export interface PlanningData {
  milestones: Milestone[];
  projects: Project[];
  projectById: Map<string, Project>;
  /** Added by hand; projectContributors() adds the people assigned to the project's issues. */
  projectContributors: ProjectContributor[];
  /** Project dependencies: blocker_project_id must complete before blocked_project_id. */
  projectDependencies: ProjectDependency[];
  initiatives: Initiative[];
  initiativeById: Map<string, Initiative>;
  initiativeProjects: InitiativeProject[];
  initiativeItems: InitiativeItem[];
  documents: DocumentInfo[];
  documentById: Map<string, DocumentInfo>;
  /** Who gets notified about which page; the database adds most of them. */
  planningSubscriptions: PlanningSubscription[];
}

export type MilestoneDraft = Pick<Milestone, "name" | "description" | "target_date">;

export interface PlanningActions {
  saveMilestone: (projectId: string, id: string | null, draft: MilestoneDraft) => Promise<Milestone | null>;
  deleteMilestone: (id: string) => Promise<boolean>;
  createProject: (draft: ProjectDraft, documents?: TemplateDocumentText[]) => Promise<Project | null>;
  updateProject: (id: string, patch: ProjectPatch) => Promise<boolean>;
  deleteProject: (id: string) => Promise<boolean>;
  /** Adds people to a project by hand, or takes them off again. */
  setProjectContributors: (projectId: string, userIds: string[], added: boolean) => Promise<boolean>;
  /** Marks `blockerProjectId` as required to complete before `blockedProjectId`. */
  addProjectDependency: (blockerProjectId: string, blockedProjectId: string) => Promise<boolean>;
  removeProjectDependency: (dependencyId: string) => Promise<boolean>;
  /** Subscribes the current user to a page, or unsubscribes them. */
  setPageSubscribed: (kind: PageKind, id: string, subscribed: boolean) => Promise<boolean>;
  createInitiative: (draft: InitiativeDraft) => Promise<Initiative | null>;
  updateInitiative: (id: string, patch: InitiativePatch) => Promise<boolean>;
  deleteInitiative: (id: string) => Promise<boolean>;
  setInitiativeProject: (initiativeId: string, projectId: string, linked: boolean) => Promise<boolean>;
  setInitiativeItem: (initiativeId: string, itemId: string, linked: boolean) => Promise<boolean>;
  createDocument: (place: DocumentPlace, template?: Pick<TemplateDocumentText, "title" | "content">) => Promise<DocumentInfo | null>;
  updateDocument: (id: string, patch: DocumentPatch) => Promise<boolean>;
  deleteDocument: (id: string) => Promise<boolean>;
  loadDocument: (id: string) => Promise<DocumentBody | null>;
  /** Saves over `version`. "conflict" means someone saved a newer one, and nothing was written. */
  saveDocument: (id: string, content: string, version: number) => Promise<"saved" | "conflict" | "error">;
}

export function planningError(title: string, message: string | undefined, migration = MIGRATION) {
  const missing = !!message && /(does not exist|could not find the|schema cache)/i.test(message);
  toast.error(title, missing ? `Run supabase migration ${migration}, then try again.` : message);
}

function withRow<T extends { id: string }>(rows: T[], row: T) {
  return rows.some((r) => r.id === row.id) ? rows.map((r) => (r.id === row.id ? row : r)) : [...rows, row];
}

export function usePlanning({
  supabase,
  workspaceId,
  currentUserId,
  init,
  onMilestoneDeleted,
  onProjectDeleted,
  ensureProfiles,
}: {
  supabase: ReturnType<typeof createClient>;
  workspaceId: string;
  currentUserId: string;
  init: PlanningInit;
  onMilestoneDeleted: (id: string) => void;
  onProjectDeleted: (id: string) => void;
  ensureProfiles: (ids: string[]) => Promise<void>;
}): { planning: PlanningData; planningActions: PlanningActions } {
  const [milestones, setMilestones] = useState(init.initialMilestones);
  const [projects, setProjects] = useState(() => init.initialProjects.map(normalizeProject));
  const [contributors, setContributors] = useState(init.initialProjectContributors);
  const [projectDependencies, setProjectDependencies] = useState(init.initialProjectDependencies);
  const [initiatives, setInitiatives] = useState(init.initialInitiatives);
  const [initiativeProjects, setInitiativeProjects] = useState(init.initialInitiativeProjects);
  const [initiativeItems, setInitiativeItems] = useState(init.initialInitiativeItems);
  const [documents, setDocuments] = useState(init.initialDocuments);
  const [subscriptions, setSubscriptions] = useState(init.initialPlanningSubscriptions);

  useEffect(() => {
    let disposed = false;
    let request = 0;
    const refresh = async () => {
      const version = ++request;
      const { data, error } = await supabase.from("milestones").select("*").eq("workspace_id", workspaceId);
      if (!disposed && version === request && !error && data) setMilestones(data as Milestone[]);
    };
    // Server-rendered demo data cannot see edits in the browser's local store.
    if (usingDemoData()) void refresh();
    const channel = supabase.channel(`tracker-milestones-${workspaceId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "milestones" }, refresh)
      .subscribe();
    return () => {
      disposed = true;
      void supabase.removeChannel(channel);
    };
  }, [supabase, workspaceId]);

  const saveMilestone = useCallback(async (projectId: string, id: string | null, draft: MilestoneDraft) => {
    const table = supabase.from("milestones");
    const query = id
      ? table.update(draft).eq("id", id).eq("project_id", projectId)
      : table.insert({ ...draft, project_id: projectId, workspace_id: workspaceId });
    const { data, error } = await query.select().single();
    if (error || !data) {
      toast.error("Couldn't save milestone", error?.message);
      return null;
    }
    const saved = data as Milestone;
    setMilestones((rows) => withRow(rows, saved));
    return saved;
  }, [supabase, workspaceId]);

  const deleteMilestone = useCallback(async (id: string) => {
    const { error } = await supabase.from("milestones").delete().eq("id", id);
    if (error) {
      toast.error("Couldn't delete milestone", error.message);
      return false;
    }
    setMilestones((rows) => rows.filter((row) => row.id !== id));
    onMilestoneDeleted(id);
    return true;
  }, [supabase, onMilestoneDeleted]);

  const refetchProjects = useCallback(async () => {
    const { data, error } = await supabase.from("projects").select("*").eq("workspace_id", workspaceId);
    if (error || !data) return;
    const rows = (data as Project[]).map(normalizeProject);
    setProjects(rows);
    void ensureProfiles(rows.map((p) => p.lead_id ?? ""));
  }, [supabase, workspaceId, ensureProfiles]);

  const refetchContributors = useCallback(async () => {
    const { data, error } = await supabase.from("project_contributors").select("*").eq("workspace_id", workspaceId);
    if (error || !data) return;
    setContributors(data as ProjectContributor[]);
    void ensureProfiles((data as ProjectContributor[]).map((c) => c.user_id));
  }, [supabase, workspaceId, ensureProfiles]);

  const refetchProjectDependencies = useCallback(async () => {
    const { data, error } = await supabase.from("project_dependencies").select("*").eq("workspace_id", workspaceId);
    if (!error && data) setProjectDependencies(data as ProjectDependency[]);
  }, [supabase, workspaceId]);

  const refetchInitiatives = useCallback(async () => {
    const { data, error } = await supabase.from("initiatives").select("*").eq("workspace_id", workspaceId);
    if (error || !data) return;
    setInitiatives(data as Initiative[]);
    void ensureProfiles((data as Initiative[]).map((i) => i.owner_id ?? ""));
  }, [supabase, workspaceId, ensureProfiles]);

  const refetchLinks = useCallback(async () => {
    const [projectLinks, itemLinks] = await Promise.all([
      supabase.from("initiative_projects").select("*").eq("workspace_id", workspaceId),
      supabase.from("initiative_items").select("*").eq("workspace_id", workspaceId),
    ]);
    if (!projectLinks.error && projectLinks.data) setInitiativeProjects(projectLinks.data as InitiativeProject[]);
    if (!itemLinks.error && itemLinks.data) setInitiativeItems(itemLinks.data as InitiativeItem[]);
  }, [supabase, workspaceId]);

  const refetchDocuments = useCallback(async () => {
    const { data, error } = await supabase.from("documents").select(DOCUMENT_COLUMNS).eq("workspace_id", workspaceId);
    if (error || !data) return;
    const rows = data as unknown as DocumentInfo[];
    setDocuments(rows);
    void ensureProfiles(rows.flatMap((d) => [d.created_by ?? "", d.updated_by ?? ""]));
  }, [supabase, workspaceId, ensureProfiles]);

  const refetchSubscriptions = useCallback(async () => {
    const { data, error } = await supabase.from("planning_subscriptions").select("*").eq("workspace_id", workspaceId);
    if (!error && data) setSubscriptions(data as PlanningSubscription[]);
  }, [supabase, workspaceId]);

  // Server-rendered demo data can't see edits stored in this browser's local store.
  useEffect(() => {
    // Deferred so the local mock client's synchronous reads don't cascade through this effect.
    if (usingDemoData()) void Promise.resolve().then(() => {
      void refetchProjects();
      void refetchContributors();
      void refetchProjectDependencies();
      void refetchInitiatives();
      void refetchLinks();
      void refetchDocuments();
      void refetchSubscriptions();
    });
  }, [
    refetchProjects,
    refetchContributors,
    refetchProjectDependencies,
    refetchInitiatives,
    refetchLinks,
    refetchDocuments,
    refetchSubscriptions,
  ]);

  // On its own too: a channel with a table the database doesn't have delivers nothing.
  useEffect(() => {
    const channel = supabase
      .channel(`tracker-project-dependencies-${workspaceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "project_dependencies", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchProjectDependencies()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, workspaceId, refetchProjectDependencies]);

  // On its own too: a channel with a table the database doesn't have delivers nothing.
  useEffect(() => {
    const channel = supabase
      .channel(`tracker-planning-subscriptions-${workspaceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "planning_subscriptions", filter: `workspace_id=eq.${workspaceId}` },
        () => refetchSubscriptions()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, workspaceId, refetchSubscriptions]);

  // Its own channel, so a database without migration 0022 can't break the others.
  useEffect(() => {
    const filter = `workspace_id=eq.${workspaceId}`;
    const watch = (table: string) => ({ event: "*" as const, schema: "public", table, filter });
    const channel = supabase
      .channel(`tracker-planning-${workspaceId}`)
      .on("postgres_changes", watch("projects"), () => refetchProjects())
      .on("postgres_changes", watch("project_contributors"), () => refetchContributors())
      .on("postgres_changes", watch("initiatives"), () => refetchInitiatives())
      .on("postgres_changes", watch("initiative_projects"), () => refetchLinks())
      .on("postgres_changes", watch("initiative_items"), () => refetchLinks())
      .on("postgres_changes", watch("documents"), () => refetchDocuments())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, workspaceId, refetchProjects, refetchContributors, refetchInitiatives, refetchLinks, refetchDocuments]);

  const createProject = useCallback(
    async (draft: ProjectDraft, documents: TemplateDocumentText[] = []) => {
      const { description, ...rest } = draft;
      const { data, error } = await supabase
        .from("projects")
        .insert({ ...rest, description: description ?? null, workspace_id: workspaceId, created_by: currentUserId })
        .select()
        .single();
      if (error || !data) {
        planningError("Couldn't create project", error?.message);
        return null;
      }
      const created = normalizeProject(data as Project);
      setProjects((rows) => withRow(rows, created));
      if (documents.length > 0) {
        const rows = documents.map((doc) => ({
          project_id: created.id,
          initiative_id: null,
          title: doc.title,
          content: doc.content,
          version: 1,
          workspace_id: workspaceId,
          created_by: currentUserId,
          updated_by: currentUserId,
        }));
        const { data: saved, error: docsError } = await supabase.from("documents").insert(rows).select(DOCUMENT_COLUMNS);
        if (docsError || !saved) {
          planningError("Project created, but its template's documents weren't added", docsError?.message);
        } else {
          const added = saved as unknown as DocumentInfo[];
          setDocuments((previous) => added.reduce((list, doc) => withRow(list, doc), previous));
        }
      }
      return created;
    },
    [supabase, workspaceId, currentUserId]
  );

  const updateProject = useCallback(
    async (id: string, patch: ProjectPatch) => {
      setProjects((rows) => rows.map((p) => (p.id === id ? { ...p, ...patch, updated_at: new Date().toISOString() } : p)));
      const { data, error } = await supabase.from("projects").update(patch).eq("id", id).select("id");
      if (error || !data?.length) {
        planningError("Couldn't update project", error?.message ?? "It may have been deleted.");
        await refetchProjects();
        return false;
      }
      return true;
    },
    [supabase, refetchProjects]
  );

  const deleteProject = useCallback(
    async (id: string) => {
      const { data, error } = await supabase.from("projects").delete().eq("id", id).select("id");
      if (error || !data?.length) {
        planningError("Couldn't delete project", error?.message ?? "Only workspace admins can delete projects.");
        return false;
      }
      // The database detaches issues and documents, and removes links; mirror that locally.
      setMilestones((rows) => rows.filter((row) => row.project_id !== id));
      setProjects((rows) => rows.filter((p) => p.id !== id));
      setContributors((rows) => rows.filter((c) => c.project_id !== id));
      setProjectDependencies((rows) => rows.filter((d) => d.blocker_project_id !== id && d.blocked_project_id !== id));
      setInitiativeProjects((rows) => rows.filter((l) => l.project_id !== id));
      setDocuments((rows) => rows.map((d) => (d.project_id === id ? { ...d, project_id: null } : d)));
      onProjectDeleted(id);
      return true;
    },
    [supabase, onProjectDeleted]
  );

  const setProjectContributors = useCallback(
    async (projectId: string, userIds: string[], added: boolean) => {
      if (userIds.length === 0) return true;
      const rows = userIds.map((user_id) => ({ project_id: projectId, user_id, workspace_id: workspaceId }));
      setContributors((previous) => [
        ...previous.filter((c) => c.project_id !== projectId || !userIds.includes(c.user_id)),
        ...(added ? rows.map((row) => ({ ...row, created_at: new Date().toISOString() })) : []),
      ]);
      const { error } = added
        ? await supabase.from("project_contributors").insert(rows)
        : await supabase.from("project_contributors").delete().eq("project_id", projectId).in("user_id", userIds);
      if (error && !/duplicate key/i.test(error.message)) {
        planningError("Couldn't change contributors", error.message);
        await refetchContributors();
        return false;
      }
      return true;
    },
    [supabase, workspaceId, refetchContributors]
  );

  const addProjectDependency = useCallback(
    async (blockerProjectId: string, blockedProjectId: string) => {
      if (blockerProjectId === blockedProjectId) {
        toast.error("A project can't depend on itself");
        return false;
      }
      if (
        projectDependencies.some(
          (dep) => dep.blocker_project_id === blockerProjectId && dep.blocked_project_id === blockedProjectId
        )
      ) {
        return true;
      }
      if (projectDependencyCreatesCycle(projectDependencies, blockerProjectId, blockedProjectId)) {
        toast.error("Couldn't add dependency", "This would create a circular dependency between projects.");
        return false;
      }
      const { data, error } = await supabase
        .from("project_dependencies")
        .insert({
          workspace_id: workspaceId,
          blocker_project_id: blockerProjectId,
          blocked_project_id: blockedProjectId,
          created_by: currentUserId,
        })
        .select()
        .single();
      if (error || !data) {
        if (error && /duplicate key/i.test(error.message)) {
          await refetchProjectDependencies();
          return true;
        }
        planningError("Couldn't add dependency", error?.message, "0033_project_dependencies.sql");
        return false;
      }
      setProjectDependencies((rows) => withRow(rows, data as ProjectDependency));
      return true;
    },
    [supabase, workspaceId, currentUserId, projectDependencies, refetchProjectDependencies]
  );

  const removeProjectDependency = useCallback(
    async (dependencyId: string) => {
      setProjectDependencies((rows) => rows.filter((row) => row.id !== dependencyId));
      const { error } = await supabase.from("project_dependencies").delete().eq("id", dependencyId);
      if (error) {
        planningError("Couldn't remove dependency", error.message, "0033_project_dependencies.sql");
        await refetchProjectDependencies();
        return false;
      }
      return true;
    },
    [supabase, refetchProjectDependencies]
  );

  const setPageSubscribed = useCallback(
    async (kind: PageKind, id: string, subscribed: boolean) => {
      const column = pageColumn(kind);
      const row = {
        workspace_id: workspaceId,
        user_id: currentUserId,
        document_id: null,
        project_id: null,
        initiative_id: null,
        [column]: id,
      };
      setSubscriptions((rows) => [
        ...rows.filter((s) => s.user_id !== currentUserId || s[column] !== id),
        ...(subscribed ? [{ ...row, id: `${kind}-${id}`, created_at: new Date().toISOString() }] : []),
      ]);
      const { error } = subscribed
        ? await supabase.from("planning_subscriptions").insert(row)
        : await supabase.from("planning_subscriptions").delete().eq(column, id).eq("user_id", currentUserId);
      if (error && !/duplicate key/i.test(error.message)) {
        toast.error(subscribed ? "Couldn't subscribe" : "Couldn't unsubscribe", error.message);
        await refetchSubscriptions();
        return false;
      }
      return true;
    },
    [supabase, workspaceId, currentUserId, refetchSubscriptions]
  );

  const createInitiative = useCallback(
    async (draft: InitiativeDraft) => {
      const { data, error } = await supabase
        .from("initiatives")
        .insert({ ...draft, description: null, workspace_id: workspaceId, created_by: currentUserId })
        .select()
        .single();
      if (error || !data) {
        planningError("Couldn't create initiative", error?.message);
        return null;
      }
      setInitiatives((rows) => withRow(rows, data as Initiative));
      return data as Initiative;
    },
    [supabase, workspaceId, currentUserId]
  );

  const updateInitiative = useCallback(
    async (id: string, patch: InitiativePatch) => {
      setInitiatives((rows) => rows.map((i) => (i.id === id ? { ...i, ...patch, updated_at: new Date().toISOString() } : i)));
      const { data, error } = await supabase.from("initiatives").update(patch).eq("id", id).select("id");
      if (error || !data?.length) {
        planningError("Couldn't update initiative", error?.message ?? "It may have been deleted.");
        await refetchInitiatives();
        return false;
      }
      return true;
    },
    [supabase, refetchInitiatives]
  );

  const deleteInitiative = useCallback(
    async (id: string) => {
      const { data, error } = await supabase.from("initiatives").delete().eq("id", id).select("id");
      if (error || !data?.length) {
        planningError("Couldn't delete initiative", error?.message ?? "Only workspace admins can delete initiatives.");
        return false;
      }
      setInitiatives((rows) => rows.filter((i) => i.id !== id));
      setInitiativeProjects((rows) => rows.filter((l) => l.initiative_id !== id));
      setInitiativeItems((rows) => rows.filter((l) => l.initiative_id !== id));
      setDocuments((rows) => rows.map((d) => (d.initiative_id === id ? { ...d, initiative_id: null } : d)));
      return true;
    },
    [supabase]
  );

  const setInitiativeProject = useCallback(
    async (initiativeId: string, projectId: string, linked: boolean) => {
      const same = (l: InitiativeProject) => l.initiative_id === initiativeId && l.project_id === projectId;
      const row = { initiative_id: initiativeId, project_id: projectId, workspace_id: workspaceId };
      setInitiativeProjects((rows) => [
        ...rows.filter((l) => !same(l)),
        ...(linked ? [{ ...row, created_at: new Date().toISOString() }] : []),
      ]);
      const { error } = linked
        ? await supabase.from("initiative_projects").insert(row)
        : await supabase.from("initiative_projects").delete().eq("initiative_id", initiativeId).eq("project_id", projectId);
      if (error && !/duplicate key/i.test(error.message)) {
        planningError(linked ? "Couldn't link project" : "Couldn't unlink project", error.message);
        await refetchLinks();
        return false;
      }
      return true;
    },
    [supabase, workspaceId, refetchLinks]
  );

  const setInitiativeItem = useCallback(
    async (initiativeId: string, itemId: string, linked: boolean) => {
      const same = (l: InitiativeItem) => l.initiative_id === initiativeId && l.item_id === itemId;
      const row = { initiative_id: initiativeId, item_id: itemId, workspace_id: workspaceId };
      setInitiativeItems((rows) => [
        ...rows.filter((l) => !same(l)),
        ...(linked ? [{ ...row, created_at: new Date().toISOString() }] : []),
      ]);
      const { error } = linked
        ? await supabase.from("initiative_items").insert(row)
        : await supabase.from("initiative_items").delete().eq("initiative_id", initiativeId).eq("item_id", itemId);
      if (error && !/duplicate key/i.test(error.message)) {
        planningError(linked ? "Couldn't link issue" : "Couldn't unlink issue", error.message);
        await refetchLinks();
        return false;
      }
      return true;
    },
    [supabase, workspaceId, refetchLinks]
  );

  const createDocument = useCallback(
    async (place: DocumentPlace, template?: Pick<TemplateDocumentText, "title" | "content">) => {
      const { data, error } = await supabase
        .from("documents")
        .insert({
          ...place,
          title: template?.title || "Untitled",
          content: template?.content ?? "",
          version: 1,
          workspace_id: workspaceId,
          created_by: currentUserId,
          updated_by: currentUserId,
        })
        .select(DOCUMENT_COLUMNS)
        .single();
      if (error || !data) {
        planningError("Couldn't create document", error?.message);
        return null;
      }
      const created = data as unknown as DocumentInfo;
      setDocuments((rows) => withRow(rows, created));
      return created;
    },
    [supabase, workspaceId, currentUserId]
  );

  const updateDocument = useCallback(
    async (id: string, patch: DocumentPatch) => {
      const next = { ...patch, updated_by: currentUserId };
      setDocuments((rows) => rows.map((d) => (d.id === id ? { ...d, ...next, updated_at: new Date().toISOString() } : d)));
      const { data, error } = await supabase.from("documents").update(next).eq("id", id).select("id");
      if (error || !data?.length) {
        planningError("Couldn't update document", error?.message ?? "It may have been deleted.");
        await refetchDocuments();
        return false;
      }
      return true;
    },
    [supabase, currentUserId, refetchDocuments]
  );

  const deleteDocument = useCallback(
    async (id: string) => {
      const { data, error } = await supabase.from("documents").delete().eq("id", id).select("id");
      if (error || !data?.length) {
        planningError(
          "Couldn't delete document",
          error?.message ?? "Only its creator or a workspace admin can delete a document."
        );
        return false;
      }
      setDocuments((rows) => rows.filter((d) => d.id !== id));
      return true;
    },
    [supabase]
  );

  const loadDocument = useCallback(
    async (id: string) => {
      const { data, error } = await supabase.from("documents").select("content, version").eq("id", id).maybeSingle();
      if (error) planningError("Couldn't load document", error.message);
      return data ? (data as DocumentBody) : null;
    },
    [supabase]
  );

  const saveDocument = useCallback(
    async (id: string, content: string, version: number) => {
      const next = { content, version: version + 1, updated_by: currentUserId };
      const { data, error } = await supabase
        .from("documents")
        .update(next)
        .eq("id", id)
        .eq("version", version)
        .select(DOCUMENT_COLUMNS);
      if (error) {
        planningError("Couldn't save document", error.message);
        return "error" as const;
      }
      const saved = (data as unknown as DocumentInfo[] | null)?.[0];
      if (!saved) {
        void refetchDocuments();
        return "conflict" as const;
      }
      setDocuments((rows) => withRow(rows, saved));
      return "saved" as const;
    },
    [supabase, currentUserId, refetchDocuments]
  );

  const planning = useMemo<PlanningData>(
    () => ({
      projects,
      milestones,
      projectById: new Map(projects.map((p) => [p.id, p])),
      initiatives,
      initiativeById: new Map(initiatives.map((i) => [i.id, i])),
      initiativeProjects,
      initiativeItems,
      projectContributors: contributors,
      projectDependencies,
      documents,
      documentById: new Map(documents.map((d) => [d.id, d])),
      planningSubscriptions: subscriptions,
    }),
    [projects, milestones, contributors, projectDependencies, initiatives, initiativeProjects, initiativeItems, documents, subscriptions]
  );

  const planningActions = useMemo<PlanningActions>(
    () => ({
      saveMilestone,
      deleteMilestone,
      createProject,
      updateProject,
      deleteProject,
      setProjectContributors,
      addProjectDependency,
      removeProjectDependency,
      setPageSubscribed,
      createInitiative,
      updateInitiative,
      deleteInitiative,
      setInitiativeProject,
      setInitiativeItem,
      createDocument,
      updateDocument,
      deleteDocument,
      loadDocument,
      saveDocument,
    }),
    [
      saveMilestone,
      deleteMilestone,
      createProject,
      updateProject,
      deleteProject,
      setProjectContributors,
      addProjectDependency,
      removeProjectDependency,
      setPageSubscribed,
      createInitiative,
      updateInitiative,
      deleteInitiative,
      setInitiativeProject,
      setInitiativeItem,
      createDocument,
      updateDocument,
      deleteDocument,
      loadDocument,
      saveDocument,
    ]
  );

  return { planning, planningActions };
}
