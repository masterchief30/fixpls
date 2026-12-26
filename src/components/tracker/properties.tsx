"use client";

import { useCallback } from "react";
import { format } from "date-fns";
import { Box, Building2, CalendarDays, CalendarX2, CircleSlash, Radio, Tag } from "lucide-react";
import { REPORTER_SOURCES, type Item } from "@/lib/types";
import {
  NONE,
  PRIORITIES,
  descendantIds,
  dueSuggestions,
  issueKey,
  parseDateValue,
  parseDueInput,
  personName,
  relativeDue,
} from "@/lib/tracker";
import { sortProjects } from "@/lib/planning";
import { Avatar, LabelDot, PriorityIcon, StatusIcon, UnassignedIcon } from "./icons";
import { ProjectIcon, ProjectStatusIcon } from "./planning-icons";
import { usePicker, type PickerOption, type PickerRequest } from "./picker";
import { toast } from "./toaster";
import { useTracker, useTrackerActions, type IssuePatch, type IssueUpdate, type TrackerData } from "./tracker-provider";

export type PropertyKind =
  | "status"
  | "priority"
  | "assignee"
  | "label"
  | "component"
  | "project"
  | "owner"
  | "source"
  | "due"
  | "parent";

export const PROPERTY_PLACEHOLDER: Record<PropertyKind, string> = {
  status: "Change status…",
  priority: "Set priority to…",
  assignee: "Assign to…",
  label: "Change label…",
  component: "Set component…",
  project: "Add to project…",
  owner: "Set owner company…",
  source: "Set reporter source…",
  due: "Try “fri”, “in 2 weeks” or “dec 20”…",
  parent: "Set parent issue…",
};

function dueOption(value: string, label: string): PickerOption {
  const date = parseDateValue(value)!;
  return {
    value,
    label,
    detail: format(date, "EEE, MMM d"),
    icon: <CalendarDays className="size-3.5 text-fg-muted" />,
  };
}

/** Options computed from what was typed, e.g. a parsed due date. */
export function propertySuggestions(kind: PropertyKind, query: string): PickerOption[] {
  if (kind !== "due") return [];
  const value = parseDueInput(query);
  return value ? [dueOption(value, relativeDue(value))] : [];
}

/** `issues` are the issues being edited; parent options leave out them and their sub-issues. */
export function propertyOptions(kind: PropertyKind, data: TrackerData, issues: Item[] = []): PickerOption[] {
  switch (kind) {
    case "due":
      return [
        { value: NONE, label: "No due date", icon: <CalendarX2 className="size-3.5 text-fg-subtle" /> },
        ...dueSuggestions().map((s) => dueOption(s.value, s.label)),
      ];
    case "parent": {
      const excluded = new Set<string>();
      for (const issue of issues) {
        excluded.add(issue.id);
        for (const id of descendantIds(issue.id, data.childrenById)) excluded.add(id);
      }
      return [
        { value: NONE, label: "No parent", icon: <CircleSlash className="size-3.5 text-fg-subtle" /> },
        ...data.items
          .filter((item) => !excluded.has(item.id))
          .sort((a, b) => b.item_number - a.item_number)
          .map((item) => {
            const key = issueKey(data.prefix, item);
            return {
              value: item.id,
              label: item.title,
              detail: key,
              keywords: `${key} ${item.item_number}`,
              icon: <StatusIcon name={item.status} />,
            };
          }),
      ];
    }
    case "status":
      return data.statusNames.map((name) => ({ value: name, label: name, icon: <StatusIcon name={name} /> }));
    case "priority":
      return PRIORITIES.map((p) => ({
        value: String(p.value),
        label: p.label,
        icon: <PriorityIcon value={p.value} />,
        shortcut: String(p.value),
      }));
    case "assignee": {
      const me = data.members.find((m) => m.user_id === data.currentUser.id);
      const others = data.members
        .filter((m) => m.user_id !== data.currentUser.id)
        .sort((a, b) => personName(a.profile).localeCompare(personName(b.profile)));
      return [
        { value: NONE, label: "No assignee", icon: <UnassignedIcon size={16} /> },
        ...[me, ...others]
          .filter((m): m is NonNullable<typeof m> => !!m)
          .map((m) => ({
            value: m.user_id,
            label: m.user_id === data.currentUser.id ? `${personName(m.profile)} (you)` : personName(m.profile),
            keywords: m.profile?.email ?? "",
            icon: <Avatar name={personName(m.profile)} seed={m.user_id} size={16} />,
          })),
      ];
    }
    case "label":
      return [
        { value: NONE, label: "No label", icon: <Tag className="size-3.5 text-fg-subtle" /> },
        ...data.categories.map((c) => ({ value: c.id, label: c.name, icon: <LabelDot color={c.color ?? "#8a8f98"} /> })),
      ];
    case "component":
      return [
        { value: NONE, label: "No component", icon: <Box className="size-3.5 text-fg-subtle" /> },
        ...data.components.map((c) => ({ value: c.id, label: c.name, icon: <Box className="size-3.5 text-fg-muted" /> })),
      ];
    case "project":
      return [
        { value: NONE, label: "No project", icon: <ProjectIcon className="text-fg-subtle" /> },
        ...sortProjects(data.projects).map((p) => ({
          value: p.id,
          label: p.name,
          keywords: p.summary ?? "",
          icon: <ProjectStatusIcon status={p.status} />,
        })),
      ];
    case "owner":
      return [
        { value: NONE, label: "No owner", icon: <Building2 className="size-3.5 text-fg-subtle" /> },
        ...data.companies.map((c) => ({ value: c.id, label: c.name, icon: <Building2 className="size-3.5 text-fg-muted" /> })),
      ];
    case "source":
      return REPORTER_SOURCES.map((s) => ({ value: s, label: s, icon: <Radio className="size-3.5 text-fg-muted" /> }));
  }
}

export function propertyValue(kind: PropertyKind, issue: Partial<Item>): string {
  switch (kind) {
    case "status":
      return issue.status ?? "";
    case "priority":
      return String(issue.priority ?? 0);
    case "assignee":
      return issue.assignee_id ?? NONE;
    case "label":
      return issue.category_id ?? NONE;
    case "component":
      return issue.component_id ?? NONE;
    case "project":
      return issue.project_id ?? NONE;
    case "owner":
      return issue.owner_company_id ?? NONE;
    case "source":
      return issue.reporter_source ?? "";
    case "due":
      return issue.due_date ?? NONE;
    case "parent":
      return issue.parent_id ?? NONE;
  }
}

export function propertyPatch(kind: PropertyKind, value: string): IssuePatch {
  const id = value === NONE ? null : value;
  switch (kind) {
    case "status":
      return { status: value };
    case "priority":
      return { priority: Number(value) };
    case "assignee":
      return { assignee_id: id };
    case "label":
      return { category_id: id };
    case "component":
      return { component_id: id };
    case "project":
      return { project_id: id };
    case "owner":
      return { owner_company_id: id };
    case "source":
      return { reporter_source: value };
    case "due":
      return { due_date: id };
    case "parent":
      return { parent_id: id };
  }
}

/** The value shared by every issue, or null when they differ. */
export function commonValue(kind: PropertyKind, issues: Item[]) {
  const values = new Set(issues.map((issue) => propertyValue(kind, issue)));
  return values.size === 1 ? Array.from(values)[0] : null;
}

function revertPatch(before: Item, patch: IssuePatch): IssuePatch {
  return Object.fromEntries(Object.keys(patch).map((key) => [key, before[key as keyof IssuePatch] ?? null])) as IssuePatch;
}

/**
 * Saves updates and, when `message` is given, shows it as a toast with an Undo action that
 * restores the previous values.
 */
export function useApplyUpdates() {
  const data = useTracker();
  const { updateIssues } = useTrackerActions();

  return useCallback(
    async (updates: IssueUpdate[], message?: string) => {
      const byId = new Map(data.items.map((item) => [item.id, item]));
      const inverse = updates.flatMap(({ id, patch }) => {
        const before = byId.get(id);
        return before ? [{ id, patch: revertPatch(before, patch) }] : [];
      });
      const ok = await updateIssues(updates);
      if (ok && message) {
        toast(message, { action: { label: "Undo", onClick: () => void updateIssues(inverse) } });
      }
      return ok;
    },
    [data.items, updateIssues]
  );
}

export function bulkMessage(count: number) {
  return `Updated ${count} issues`;
}

/** Picker settings for a property, shared by property popovers and the command menu. */
export function pickerSettings(
  kind: PropertyKind,
  data: TrackerData,
  issues: Item[] = []
): Pick<PickerRequest, "placeholder" | "options" | "suggest" | "shortcuts" | "width"> {
  const typed = kind === "due" || kind === "parent";
  return {
    placeholder: PROPERTY_PLACEHOLDER[kind],
    options: propertyOptions(kind, data, issues),
    suggest: kind === "due" ? (query) => propertySuggestions(kind, query) : undefined,
    shortcuts: !typed,
    width: kind === "parent" ? 380 : kind === "due" || kind === "project" ? 300 : undefined,
  };
}

/** Opens the shared picker for one property of one or more issues and saves the choice. */
export function usePropertyPicker() {
  const data = useTracker();
  const applyUpdates = useApplyUpdates();
  const { openPicker } = usePicker();

  return useCallback(
    (kind: PropertyKind, issues: Item[], anchor: HTMLElement) => {
      if (issues.length === 0) return;
      const current = commonValue(kind, issues);
      const settings = pickerSettings(kind, data, issues);
      openPicker({
        ...settings,
        anchor,
        placeholder: issues.length > 1 ? `${settings.placeholder} (${issues.length} issues)` : settings.placeholder,
        selected: current === null ? [] : [current],
        onSelect: (value) =>
          void applyUpdates(
            issues.map((issue) => ({ id: issue.id, patch: propertyPatch(kind, value) })),
            issues.length > 1 ? bulkMessage(issues.length) : undefined
          ),
      });
    },
    [data, applyUpdates, openPicker]
  );
}
