import type { Item } from "@/lib/types";
import {
  NONE,
  PRIORITIES,
  issueKey,
  isDoneStatus,
  matchesDueFilter,
  personName,
  priorityRank,
  statusMeta,
  type GroupBy,
  type StatusType,
  type ViewState,
} from "@/lib/tracker";
import { isClosedProject, sortProjects } from "@/lib/planning";
import type { IssuePatch, IssueUpdate, TrackerData } from "./tracker-provider";

export interface IssueGroup {
  /** Stable id for collapse state, e.g. "status:In progress". */
  id: string;
  kind: GroupBy;
  /** Value to preset when creating an issue from this group. */
  value: string;
  label: string;
  issues: Item[];
}

const STATUS_TYPE_ORDER: Record<StatusType, number> = {
  started: 0,
  blocked: 1,
  unstarted: 2,
  backlog: 3,
  completed: 4,
  canceled: 5,
};

export function orderedStatusNames(statusNames: string[]) {
  return statusNames
    .map((name, index) => ({ name, index }))
    .sort(
      (a, b) =>
        STATUS_TYPE_ORDER[statusMeta(a.name).type] - STATUS_TYPE_ORDER[statusMeta(b.name).type] || a.index - b.index
    )
    .map((entry) => entry.name);
}

export function filterIssues(items: Item[], view: ViewState, data: TrackerData, query: string) {
  const { filters } = view;
  const needle = query.trim().toLowerCase();
  const inList = (list: string[], value: string | null | undefined) => list.length === 0 || list.includes(value ?? NONE);

  return items.filter((item) => {
    if ((view.tab === "archived") !== !!item.archived_at) return false;
    if (view.tab === "active" && isDoneStatus(item.status)) return false;
    if (view.tab === "done" && !isDoneStatus(item.status)) return false;
    if (view.scope === "mine" && item.assignee_id !== data.currentUser.id) return false;
    if (filters.status.length && !filters.status.includes(item.status)) return false;
    if (filters.priority.length && !filters.priority.includes(item.priority ?? 0)) return false;
    if (!inList(filters.assignee, item.assignee_id)) return false;
    if (!inList(filters.label, item.category_id)) return false;
    if (!inList(filters.component, item.component_id)) return false;
    if (!inList(filters.project, item.project_id)) return false;
    if (!inList(filters.owner, item.owner_company_id)) return false;
    if (filters.due.length && !filters.due.some((bucket) => matchesDueFilter(item, bucket))) return false;
    // Search still finds sub-issues when they're hidden from the list.
    if (!view.showSubIssues && !needle && item.parent_id && data.itemById.has(item.parent_id)) return false;
    if (needle) {
      const haystack = `${issueKey(data.prefix, item)} ${item.title} ${item.description ?? ""} ${item.reporter_name ?? ""}`.toLowerCase();
      if (!needle.split(/\s+/).every((word) => haystack.includes(word))) return false;
    }
    return true;
  });
}

export function sortIssues(items: Item[], view: ViewState) {
  const byManual = (a: Item, b: Item) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || b.item_number - a.item_number;
  const sorted = items.slice();
  switch (view.orderBy) {
    case "priority":
      sorted.sort((a, b) => priorityRank(a.priority ?? 0) - priorityRank(b.priority ?? 0) || byManual(a, b));
      break;
    case "due":
      // Soonest first; issues without a due date go last.
      sorted.sort((a, b) => {
        if (a.due_date === b.due_date) return byManual(a, b);
        if (!a.due_date) return 1;
        if (!b.due_date) return -1;
        return a.due_date.localeCompare(b.due_date);
      });
      break;
    case "updated":
      sorted.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      break;
    case "created":
      sorted.sort((a, b) => b.created_at.localeCompare(a.created_at) || b.item_number - a.item_number);
      break;
    default:
      sorted.sort(byManual);
  }
  return sorted;
}

/** Boards always need columns, so "no grouping" falls back to status there. */
export function effectiveGroupBy(view: ViewState): GroupBy {
  return view.layout === "board" && view.groupBy === "none" ? "status" : view.groupBy;
}

export function groupIssues(items: Item[], view: ViewState, data: TrackerData): IssueGroup[] {
  const make = (kind: GroupBy, value: string, label: string, list: Item[]): IssueGroup => ({
    id: `${kind}:${value}`,
    kind,
    value,
    label,
    issues: list,
  });
  // Empty columns stay on boards so issues can be dragged into them.
  const includeEmpty = view.showEmptyGroups || view.layout === "board";

  let groups: IssueGroup[];
  switch (effectiveGroupBy(view)) {
    case "status":
      groups = orderedStatusNames(data.statusNames)
        .filter((name) => {
          if (view.tab === "active") return !isDoneStatus(name);
          if (view.tab === "done") return isDoneStatus(name);
          return true;
        })
        .map((name) => make("status", name, name, items.filter((i) => i.status === name)));
      break;
    case "priority":
      groups = [1, 2, 3, 4, 0].map((value) =>
        make(
          "priority",
          String(value),
          PRIORITIES.find((p) => p.value === value)!.label,
          items.filter((i) => (i.priority ?? 0) === value)
        )
      );
      break;
    case "assignee": {
      const found = new Set(items.map((i) => i.assignee_id).filter((id): id is string => !!id));
      if (includeEmpty) for (const member of data.members) found.add(member.user_id);
      const ids = Array.from(found);
      ids.sort((a, b) =>
        a === data.currentUser.id ? -1 : b === data.currentUser.id ? 1 : data.personLabel(a).localeCompare(data.personLabel(b))
      );
      groups = [
        ...ids.map((id) =>
          make("assignee", id, personName(data.profilesById.get(id)), items.filter((i) => i.assignee_id === id))
        ),
        make("assignee", NONE, "No assignee", items.filter((i) => !i.assignee_id)),
      ];
      break;
    }
    case "label":
      groups = [
        ...data.categories.map((c) => make("label", c.id, c.name, items.filter((i) => i.category_id === c.id))),
        make(
          "label",
          NONE,
          "No label",
          items.filter((i) => !i.category_id || !data.categoryById.has(i.category_id))
        ),
      ];
      break;
    case "project":
      groups = [
        ...sortProjects(data.projects)
          // Finished projects only get an empty column when something is still in them.
          .filter((p) => !isClosedProject(p.status) || items.some((i) => i.project_id === p.id))
          .map((p) => make("project", p.id, p.name, items.filter((i) => i.project_id === p.id))),
        make(
          "project",
          NONE,
          "No project",
          items.filter((i) => !i.project_id || !data.projectById.has(i.project_id))
        ),
      ];
      break;
    default:
      return [make("none", "all", "All issues", items)];
  }

  return includeEmpty ? groups : groups.filter((g) => g.issues.length > 0);
}

/** Issues in on-screen order, skipping collapsed groups. Used for keyboard navigation. */
export function visibleIssues(groups: IssueGroup[], collapsed: string[]) {
  return groups.flatMap((g) => (collapsed.includes(g.id) ? [] : g.issues));
}

/** The property change that puts an issue into `group`. */
export function groupPatch(group: IssueGroup): IssuePatch {
  const id = group.value === NONE ? null : group.value;
  switch (group.kind) {
    case "status":
      return { status: group.value };
    case "priority":
      return { priority: Number(group.value) };
    case "assignee":
      return { assignee_id: id };
    case "label":
      return { category_id: id };
    case "project":
      return { project_id: id };
    default:
      return {};
  }
}

export function isInGroup(issue: Item, group: IssueGroup) {
  return Object.entries(groupPatch(group)).every(
    ([key, value]) => (issue[key as keyof IssuePatch] ?? null) === (value ?? null)
  );
}

const ORDER_STEP = 1024;

/**
 * Updates that move `moving` into `group` so they land before `group.issues[index]` (counting
 * only issues that aren't moving). With manual ordering the drop position is kept by picking
 * sort_order values between the neighbours, renumbering the group when there's no room.
 */
export function planMove(moving: Item[], group: IssueGroup, index: number, manual: boolean): IssueUpdate[] {
  const base = groupPatch(group);
  const movingIds = new Set(moving.map((issue) => issue.id));
  const rest = group.issues.filter((issue) => !movingIds.has(issue.id));
  const at = Math.min(Math.max(index, 0), rest.length);
  const patches = new Map<string, IssuePatch>(moving.map((issue) => [issue.id, { ...base }]));

  const nextOrder = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
  const unchangedOrder =
    nextOrder.length === group.issues.length && nextOrder.every((issue, i) => issue.id === group.issues[i].id);

  if (manual && !unchangedOrder) {
    const lo = at > 0 ? rest[at - 1].sort_order ?? 0 : null;
    const hi = at < rest.length ? rest[at].sort_order ?? 0 : null;
    const n = moving.length;
    let orders: number[] | null = null;
    if (lo === null && hi === null) orders = moving.map((_, k) => (k + 1) * ORDER_STEP);
    else if (lo === null) orders = moving.map((_, k) => hi! - (n - k) * ORDER_STEP);
    else if (hi === null) orders = moving.map((_, k) => lo + (k + 1) * ORDER_STEP);
    else if (hi - lo > n) {
      const step = (hi - lo) / (n + 1);
      orders = moving.map((_, k) => Math.floor(lo + step * (k + 1)));
    }

    if (orders) {
      moving.forEach((issue, k) => patches.set(issue.id, { ...patches.get(issue.id), sort_order: orders[k] }));
    } else {
      nextOrder.forEach((issue, i) => {
        const sortOrder = (i + 1) * ORDER_STEP;
        if (movingIds.has(issue.id)) patches.set(issue.id, { ...patches.get(issue.id), sort_order: sortOrder });
        else if (issue.sort_order !== sortOrder) patches.set(issue.id, { sort_order: sortOrder });
      });
    }
  }

  return Array.from(patches, ([id, patch]) => ({ id, patch })).filter(({ patch }) => Object.keys(patch).length > 0);
}
