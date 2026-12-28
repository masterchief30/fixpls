import { isDoneStatus, statusMeta } from "./tracker";
import type {
  Initiative,
  InitiativeItem,
  InitiativeProject,
  InitiativeStatus,
  Item,
  Milestone,
  Project,
  ProjectContributor,
  ProjectDependency,
  ProjectStatus,
} from "./types";

/** Project health statuses, healthiest first. */
export const PROJECT_STATUSES: { value: ProjectStatus; label: string }[] = [
  { value: "on_track", label: "On track" },
  { value: "at_risk", label: "At risk" },
  { value: "off_track", label: "Off track" },
];

export const INITIATIVE_STATUSES: { value: InitiativeStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "planned", label: "Planned" },
  { value: "completed", label: "Completed" },
];

/** Before migration 0031, projects used lifecycle statuses instead of health statuses. */
export function normalizeProjectStatus(status: string | null | undefined): ProjectStatus {
  if (status === "on_track" || status === "at_risk" || status === "off_track") return status;
  if (status === "paused") return "at_risk";
  if (status === "canceled") return "off_track";
  return "on_track";
}

export function normalizeProject<T extends { status: string }>(project: T): T & { status: ProjectStatus } {
  const status = normalizeProjectStatus(project.status);
  return status === project.status ? (project as T & { status: ProjectStatus }) : { ...project, status };
}

export function projectStatusLabel(status: ProjectStatus) {
  return PROJECT_STATUSES.find((s) => s.value === status)?.label ?? status;
}

export function initiativeStatusLabel(status: InitiativeStatus) {
  return INITIATIVE_STATUSES.find((s) => s.value === status)?.label ?? status;
}

export function isClosedProject(status: ProjectStatus) {
  void status;
  return false;
}

export interface Progress {
  done: number;
  total: number;
  /** 0–1. */
  value: number;
}

/** Whether an issue is part of a project's work. Canceled issues, and open ones that were archived, aren't. */
function counts(issue: Pick<Item, "status" | "archived_at">) {
  return statusMeta(issue.status).type !== "canceled" && (!issue.archived_at || isDoneStatus(issue.status));
}

/** How much of the work is done. */
export function progressOf(issues: Pick<Item, "status" | "archived_at">[]): Progress {
  let done = 0;
  let total = 0;
  for (const issue of issues) {
    if (!counts(issue)) continue;
    total += 1;
    if (isDoneStatus(issue.status)) done += 1;
  }
  return { done, total, value: total === 0 ? 0 : done / total };
}

/** A project is complete once it has work and every non-canceled issue is done. */
export function isProjectComplete(issues: Pick<Item, "status" | "archived_at">[]) {
  const progress = progressOf(issues);
  return progress.total > 0 && progress.done === progress.total;
}

export type ProjectDependencyConflict = "starts_before_blocker_due" | "due_before_blocker_due";

export interface ProjectDependencyEntry {
  dependency: ProjectDependency;
  project: Project;
  progress: Progress;
  complete: boolean;
  dateConflict: ProjectDependencyConflict | null;
}

export interface ProjectDependencySummary {
  /** Prerequisites that must complete before this project. */
  blockedBy: ProjectDependencyEntry[];
  /** Downstream projects waiting for this project to complete. */
  blocking: ProjectDependencyEntry[];
  /** Unfinished prerequisites currently blocking this project. */
  activeBlockers: ProjectDependencyEntry[];
  /** Unfinished downstream projects currently blocked by this project. */
  activeBlocking: ProjectDependencyEntry[];
  /** True while this project is unfinished and has unfinished prerequisites. */
  isBlocked: boolean;
  isComplete: boolean;
  /** Unfinished prerequisites whose target date conflicts with this project's dates. */
  dateConflicts: ProjectDependencyEntry[];
}

/** Whether making `blockerId` block `blockedId` would create a self-link or cycle. */
export function projectDependencyCreatesCycle(
  dependencies: Pick<ProjectDependency, "blocker_project_id" | "blocked_project_id">[],
  blockerId: string,
  blockedId: string
) {
  if (blockerId === blockedId) return true;
  const downstream = new Set<string>([blockedId]);
  const queue = [blockedId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const dep of dependencies) {
      if (dep.blocker_project_id !== current) continue;
      if (dep.blocked_project_id === blockerId) return true;
      if (!downstream.has(dep.blocked_project_id)) {
        downstream.add(dep.blocked_project_id);
        queue.push(dep.blocked_project_id);
      }
    }
  }
  return false;
}

export function projectDependencyConflict(
  blocked: Pick<Project, "start_date" | "target_date">,
  blocker: Pick<Project, "target_date">,
  blockerComplete: boolean
): ProjectDependencyConflict | null {
  if (blockerComplete || !blocker.target_date) return null;
  if (blocked.start_date && blocked.start_date < blocker.target_date) return "starts_before_blocker_due";
  if (blocked.target_date && blocked.target_date < blocker.target_date) return "due_before_blocker_due";
  return null;
}

/** Dependencies of one project, with completion and date-conflict checks. */
export function projectDependenciesOf(
  projectId: string,
  projects: Project[],
  dependencies: ProjectDependency[],
  issuesByProject: Map<string, Pick<Item, "status" | "archived_at">[]>
): ProjectDependencySummary {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const self = byId.get(projectId);
  const selfIssues = issuesByProject.get(projectId) ?? [];
  const selfComplete = isProjectComplete(selfIssues);

  const blockedBy: ProjectDependencyEntry[] = [];
  const blocking: ProjectDependencyEntry[] = [];

  for (const dependency of dependencies) {
    if (dependency.blocked_project_id === projectId) {
      const other = byId.get(dependency.blocker_project_id);
      if (!other) continue;
      const progress = progressOf(issuesByProject.get(other.id) ?? []);
      const complete = progress.total > 0 && progress.done === progress.total;
      blockedBy.push({
        dependency,
        project: other,
        progress,
        complete,
        dateConflict: self ? projectDependencyConflict(self, other, complete) : null,
      });
    } else if (dependency.blocker_project_id === projectId) {
      const other = byId.get(dependency.blocked_project_id);
      if (!other) continue;
      const progress = progressOf(issuesByProject.get(other.id) ?? []);
      const complete = progress.total > 0 && progress.done === progress.total;
      blocking.push({
        dependency,
        project: other,
        progress,
        complete,
        dateConflict: self ? projectDependencyConflict(other, self, selfComplete) : null,
      });
    }
  }

  const byOrder = (a: ProjectDependencyEntry, b: ProjectDependencyEntry) =>
    Number(a.complete) - Number(b.complete) ||
    (a.project.target_date ?? "9999").localeCompare(b.project.target_date ?? "9999") ||
    a.project.name.localeCompare(b.project.name);
  blockedBy.sort(byOrder);
  blocking.sort(byOrder);

  const activeBlockers = blockedBy.filter((entry) => !entry.complete);
  const activeBlocking = selfComplete ? [] : blocking.filter((entry) => !entry.complete);
  const dateConflicts = selfComplete ? [] : activeBlockers.filter((entry) => entry.dateConflict !== null);

  return {
    blockedBy,
    blocking,
    activeBlockers,
    activeBlocking,
    isBlocked: !selfComplete && activeBlockers.length > 0,
    isComplete: selfComplete,
    dateConflicts,
  };
}

/** Topological order (prerequisites before dependents), breaking ties with `sortProjects`. */
export function orderProjectsByDependencies<T extends Pick<Project, "id" | "status" | "target_date" | "name">>(
  projects: T[],
  dependencies: Pick<ProjectDependency, "blocker_project_id" | "blocked_project_id">[]
): T[] {
  const sorted = sortProjects(projects);
  const rank = new Map(sorted.map((p, index) => [p.id, index]));
  const inDegree = new Map(sorted.map((p) => [p.id, 0]));
  const outgoing = new Map<string, string[]>();
  const seenEdge = new Set<string>();

  for (const dep of dependencies) {
    if (!rank.has(dep.blocker_project_id) || !rank.has(dep.blocked_project_id)) continue;
    const key = `${dep.blocker_project_id}->${dep.blocked_project_id}`;
    if (seenEdge.has(key)) continue;
    seenEdge.add(key);
    inDegree.set(dep.blocked_project_id, (inDegree.get(dep.blocked_project_id) ?? 0) + 1);
    const list = outgoing.get(dep.blocker_project_id) ?? [];
    list.push(dep.blocked_project_id);
    outgoing.set(dep.blocker_project_id, list);
  }

  const ready = sorted.filter((p) => (inDegree.get(p.id) ?? 0) === 0);
  const ordered: T[] = [];
  const byId = new Map(sorted.map((p) => [p.id, p]));

  while (ready.length > 0) {
    ready.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
    const current = ready.shift()!;
    ordered.push(current);
    for (const nextId of outgoing.get(current.id) ?? []) {
      const remaining = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, remaining);
      if (remaining === 0) {
        const next = byId.get(nextId);
        if (next) ready.push(next);
      }
    }
  }

  if (ordered.length < sorted.length) {
    const included = new Set(ordered.map((p) => p.id));
    for (const p of sorted) {
      if (!included.has(p.id)) ordered.push(p);
    }
  }

  return ordered;
}

export function projectMilestones(milestones: Milestone[], projectId: string, issues: Item[], today: string) {
  const groups = new Map<string, Item[]>();
  for (const issue of issues) {
    if (issue.project_id !== projectId || !issue.milestone_id || !counts(issue)) continue;
    const group = groups.get(issue.milestone_id) ?? [];
    group.push(issue);
    groups.set(issue.milestone_id, group);
  }
  return milestones
    .filter((milestone) => milestone.project_id === projectId)
    .sort((a, b) => a.target_date.localeCompare(b.target_date) || a.name.localeCompare(b.name))
    .map((milestone) => {
      const members = groups.get(milestone.id) ?? [];
      const progress = progressOf(members);
      const done = progress.total > 0 && progress.done === progress.total;
      const credit = members.reduce((sum, issue) => sum + statusMeta(issue.status).progress, 0);
      const percent = done ? 100 : Math.min(99, Math.round(100 * credit / (progress.total || 1)));
      const risk = members.some((issue) => statusMeta(issue.status).type === "blocked" ||
        (!isDoneStatus(issue.status) && issue.due_date && issue.due_date < today));
      let status: "Done" | "Off track" | "At risk" | "On track" | "Not started";
      if (done) status = "Done";
      else if (milestone.target_date < today) status = "Off track";
      else if (risk || milestone.target_date === today) status = "At risk";
      else status = credit > 0 ? "On track" : "Not started";
      return { ...milestone, progress, percent, status, members };
    });
}

export type ProjectMilestone = ReturnType<typeof projectMilestones>[number];

export interface Contributor {
  userId: string;
  /** How many of the project's issues they're assigned to. */
  issues: number;
  /** Added by hand, so they stay when they have no issues. */
  added: boolean;
}

/** Everyone assigned to a project's issues, and whoever was added by hand. Most issues first. */
export function projectContributors(
  projectId: string,
  issues: Pick<Item, "project_id" | "assignee_id" | "status" | "archived_at">[],
  links: Pick<ProjectContributor, "project_id" | "user_id">[]
): Contributor[] {
  const people = new Map<string, Contributor>();
  for (const link of links) {
    if (link.project_id === projectId) people.set(link.user_id, { userId: link.user_id, issues: 0, added: true });
  }
  for (const issue of issues) {
    if (issue.project_id !== projectId || !issue.assignee_id || !counts(issue)) continue;
    const person = people.get(issue.assignee_id);
    if (person) person.issues += 1;
    else people.set(issue.assignee_id, { userId: issue.assignee_id, issues: 1, added: false });
  }
  return Array.from(people.values()).sort((a, b) => b.issues - a.issues);
}

/** An initiative's issues: the ones it links itself, and those in its projects. Each counts once. */
export function initiativeIssues<T extends Pick<Item, "id" | "project_id">>(
  initiativeId: string,
  items: T[],
  projectLinks: Pick<InitiativeProject, "initiative_id" | "project_id">[],
  itemLinks: Pick<InitiativeItem, "initiative_id" | "item_id">[]
) {
  const projects = new Set(projectLinks.filter((l) => l.initiative_id === initiativeId).map((l) => l.project_id));
  const linked = new Set(itemLinks.filter((l) => l.initiative_id === initiativeId).map((l) => l.item_id));
  return items.filter((item) => linked.has(item.id) || (!!item.project_id && projects.has(item.project_id)));
}

/** By status, then the nearest target date, then name. */
export function sortProjects<T extends Pick<Project, "status" | "target_date" | "name">>(projects: T[]) {
  return sortByStatus(projects, PROJECT_STATUSES.map((s) => s.value));
}

export function sortInitiatives<T extends Pick<Initiative, "status" | "target_date" | "name">>(initiatives: T[]) {
  return sortByStatus(initiatives, INITIATIVE_STATUSES.map((s) => s.value));
}

function sortByStatus<S extends string, T extends { status: S; target_date: string | null; name: string }>(rows: T[], order: S[]) {
  return rows.slice().sort(
    (a, b) =>
      order.indexOf(a.status) - order.indexOf(b.status) ||
      (a.target_date ?? "9999").localeCompare(b.target_date ?? "9999") ||
      a.name.localeCompare(b.name)
  );
}
