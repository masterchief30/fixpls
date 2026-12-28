import { isDoneStatus, statusMeta } from "./tracker";
import type { Initiative, InitiativeItem, InitiativeProject, InitiativeStatus, Item, Milestone, Project, ProjectContributor, ProjectStatus } from "./types";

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
