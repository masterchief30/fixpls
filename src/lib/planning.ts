import { isDoneStatus, statusMeta } from "./tracker";
import type { Initiative, InitiativeItem, InitiativeProject, InitiativeStatus, Item, Project, ProjectContributor, ProjectStatus } from "./types";

/** In the order lists show them: what's being worked on first. */
export const PROJECT_STATUSES: { value: ProjectStatus; label: string }[] = [
  { value: "in_progress", label: "In progress" },
  { value: "planned", label: "Planned" },
  { value: "backlog", label: "Backlog" },
  { value: "paused", label: "Paused" },
  { value: "completed", label: "Completed" },
  { value: "canceled", label: "Canceled" },
];

export const INITIATIVE_STATUSES: { value: InitiativeStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "planned", label: "Planned" },
  { value: "completed", label: "Completed" },
];

export function projectStatusLabel(status: ProjectStatus) {
  return PROJECT_STATUSES.find((s) => s.value === status)?.label ?? status;
}

export function initiativeStatusLabel(status: InitiativeStatus) {
  return INITIATIVE_STATUSES.find((s) => s.value === status)?.label ?? status;
}

export function isClosedProject(status: ProjectStatus) {
  return status === "completed" || status === "canceled";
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
