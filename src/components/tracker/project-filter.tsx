"use client";

import { useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { CalendarDays, CalendarX2, ChevronLeft, ListFilter, OctagonAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { NONE, daysUntil } from "@/lib/tracker";
import type { Item, Project } from "@/lib/types";
import {
  PROJECT_STATUSES,
  isClosedProject,
  projectContributors,
  projectDependenciesOf,
  sortInitiatives,
} from "@/lib/planning";
import { PickerPanel, type PickerOption } from "./picker";
import { InitiativeIcon, InitiativeStatusIcon, ProjectStatusIcon } from "./planning-icons";
import { propertyOptions } from "./properties";
import { useTracker, type TrackerData } from "./tracker-provider";
import { headerButtonClass } from "./view-header";

export type ProjectTargetFilter = "overdue" | "today" | "week" | "any" | typeof NONE;
export type ProjectDependencyFilter = "blocked" | "blocking" | "unblocked";

export interface ProjectFilters {
  health: string[];
  dependency: ProjectDependencyFilter[];
  lead: string[];
  contributor: string[];
  initiative: string[];
  target: ProjectTargetFilter[];
}

export const EMPTY_PROJECT_FILTERS: ProjectFilters = {
  health: [],
  dependency: [],
  lead: [],
  contributor: [],
  initiative: [],
  target: [],
};

type FilterKey = keyof ProjectFilters;
type SetFilters = (update: (filters: ProjectFilters) => ProjectFilters) => void;

const popupClass =
  "rounded-lg border border-line-strong bg-overlay text-[13px] text-fg shadow-[0_12px_40px_rgba(0,0,0,0.5)] outline-none origin-(--transform-origin) data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95";

const TARGET_FILTERS: { value: ProjectTargetFilter; label: string }[] = [
  { value: "overdue", label: "Overdue" },
  { value: "today", label: "Due today" },
  { value: "week", label: "Within a week" },
  { value: "any", label: "Has a target date" },
  { value: NONE, label: "No target date" },
];

const DEPENDENCY_FILTERS: { value: ProjectDependencyFilter; label: string; tone: string }[] = [
  { value: "blocked", label: "Blocked", tone: "text-[#eb5757]" },
  { value: "blocking", label: "Blocking other projects", tone: "text-[#f2994a]" },
  { value: "unblocked", label: "Not blocked", tone: "text-fg-muted" },
];

const FILTER_KINDS: {
  key: FilterKey;
  label: string;
  plural: string;
  options: (data: TrackerData) => PickerOption[];
}[] = [
  {
    key: "health",
    label: "Health",
    plural: "health statuses",
    options: () =>
      PROJECT_STATUSES.map((status) => ({
        value: status.value,
        label: status.label,
        icon: <ProjectStatusIcon status={status.value} />,
      })),
  },
  {
    key: "dependency",
    label: "Dependency",
    plural: "dependencies",
    options: () =>
      DEPENDENCY_FILTERS.map((filter) => ({
        value: filter.value,
        label: filter.label,
        icon: <OctagonAlert className={cn("size-3.5", filter.tone)} />,
      })),
  },
  {
    key: "lead",
    label: "Lead",
    plural: "leads",
    options: (data) =>
      propertyOptions("assignee", data).map((option) =>
        option.value === NONE ? { ...option, label: "No lead" } : option
      ),
  },
  {
    key: "contributor",
    label: "Contributor",
    plural: "contributors",
    options: (data) =>
      propertyOptions("assignee", data).map((option) =>
        option.value === NONE ? { ...option, label: "No contributors" } : option
      ),
  },
  {
    key: "initiative",
    label: "Initiative",
    plural: "initiatives",
    options: (data) => [
      { value: NONE, label: "No initiative", icon: <InitiativeIcon className="text-fg-subtle" /> },
      ...sortInitiatives(data.initiatives).map((initiative) => ({
        value: initiative.id,
        label: initiative.name,
        icon: <InitiativeStatusIcon status={initiative.status} />,
      })),
    ],
  },
  {
    key: "target",
    label: "Target date",
    plural: "target dates",
    options: () =>
      TARGET_FILTERS.map((filter) => ({
        value: filter.value,
        label: filter.label,
        icon:
          filter.value === NONE ? (
            <CalendarX2 className="size-3.5 text-fg-muted" />
          ) : (
            <CalendarDays className="size-3.5 text-fg-muted" />
          ),
      })),
  },
];

function matchesTargetFilter(project: Pick<Project, "status" | "target_date">, bucket: ProjectTargetFilter) {
  const days = daysUntil(project.target_date);
  switch (bucket) {
    case "overdue":
      return !isClosedProject(project.status) && days !== null && days < 0;
    case "today":
      return days === 0;
    case "week":
      return days !== null && days >= 0 && days < 7;
    case "any":
      return days !== null;
    default:
      return days === null;
  }
}

export function filterProjects(
  projects: Project[],
  filters: ProjectFilters,
  data: TrackerData,
  issuesByProject: Map<string, Item[]>
) {
  const inList = (list: string[], value: string | null | undefined) => list.length === 0 || list.includes(value ?? NONE);
  const initiativesByProject = new Map<string, string[]>();
  for (const link of data.initiativeProjects) {
    const list = initiativesByProject.get(link.project_id);
    if (list) list.push(link.initiative_id);
    else initiativesByProject.set(link.project_id, [link.initiative_id]);
  }

  return projects.filter((project) => {
    if (filters.health.length && !filters.health.includes(project.status)) return false;
    if (filters.dependency.length) {
      const summary = projectDependenciesOf(project.id, data.projects, data.projectDependencies, issuesByProject);
      const matches = filters.dependency.some((bucket) =>
        bucket === "blocked"
          ? summary.isBlocked
          : bucket === "blocking"
            ? summary.activeBlocking.length > 0
            : !summary.isBlocked
      );
      if (!matches) return false;
    }
    if (!inList(filters.lead, project.lead_id)) return false;
    if (filters.contributor.length) {
      const ids = projectContributors(project.id, issuesByProject.get(project.id) ?? [], data.projectContributors).map(
        (contributor) => contributor.userId
      );
      if (!filters.contributor.some((value) => (value === NONE ? ids.length === 0 : ids.includes(value)))) return false;
    }
    if (filters.initiative.length) {
      const ids = initiativesByProject.get(project.id) ?? [];
      if (!filters.initiative.some((value) => (value === NONE ? ids.length === 0 : ids.includes(value)))) return false;
    }
    if (filters.target.length && !filters.target.some((bucket) => matchesTargetFilter(project, bucket))) return false;
    return true;
  });
}

function filterValues(filters: ProjectFilters, key: FilterKey): string[] {
  return filters[key];
}

function toggleFilter(filters: ProjectFilters, key: FilterKey, value: string): ProjectFilters {
  const current = filterValues(filters, key);
  const list = current.includes(value) ? current.filter((entry) => entry !== value) : [...current, value];
  return { ...filters, [key]: list } as ProjectFilters;
}

export function activeProjectFilterCount(filters: ProjectFilters) {
  return Object.values(filters).reduce((sum, list) => sum + (list.length > 0 ? 1 : 0), 0);
}

function FilterKindIcon({ kind }: { kind: FilterKey }) {
  switch (kind) {
    case "health":
      return <ProjectStatusIcon status="on_track" />;
    case "dependency":
      return <OctagonAlert className="size-3.5 text-[#eb5757]" />;
    case "initiative":
      return <InitiativeIcon className="text-fg-muted" />;
    case "target":
      return <CalendarDays className="size-3.5 text-fg-muted" />;
    default:
      return <span className="size-1.5 rounded-full bg-fg-subtle" />;
  }
}

export function ProjectFilterMenu({ filters, setFilters }: { filters: ProjectFilters; setFilters: SetFilters }) {
  const data = useTracker();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<FilterKey | null>(null);
  const filterCount = activeProjectFilterCount(filters);
  const rootOptions: PickerOption[] = FILTER_KINDS.map((filter) => ({
    value: filter.key,
    label: filter.label,
    icon: <FilterKindIcon kind={filter.key} />,
  }));

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setStep(null);
      }}
    >
      <Popover.Trigger className={cn(headerButtonClass, filterCount > 0 && "text-fg")} aria-label="Filter">
        <ListFilter className="size-3.5" />
        <span className="hidden sm:inline">Filter</span>
        {filterCount > 0 && (
          <span className="rounded bg-brand/25 px-1 text-[11px] text-fg-strong tabular-nums">{filterCount}</span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={8} className="z-[60]">
          <Popover.Popup data-tracker-overlay className={cn(popupClass, "w-[260px] overflow-hidden")}>
            {step === null ? (
              <PickerPanel
                key="root"
                placeholder="Filter by…"
                options={rootOptions}
                selected={[]}
                onSelect={(value) => setStep(value as FilterKey)}
              />
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => setStep(null)}
                  className="flex h-8 w-full items-center gap-1 border-b border-line-strong px-2 text-[12px] text-fg-muted hover:text-fg"
                >
                  <ChevronLeft className="size-3.5" />
                  {FILTER_KINDS.find((filter) => filter.key === step)?.label}
                </button>
                <PickerPanel
                  key={step}
                  multiple
                  placeholder="Search…"
                  options={FILTER_KINDS.find((filter) => filter.key === step)!.options(data)}
                  selected={filterValues(filters, step)}
                  onSelect={(value) => setFilters((f) => toggleFilter(f, step, value))}
                />
              </div>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function ProjectFilterBar({ filters, setFilters }: { filters: ProjectFilters; setFilters: SetFilters }) {
  const data = useTracker();
  const active = FILTER_KINDS.filter((filter) => filterValues(filters, filter.key).length > 0);
  if (active.length === 0) return null;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-2 py-2 sm:px-4">
      {active.map((filter) => {
        const options = filter.options(data);
        const values = filterValues(filters, filter.key);
        const names = values.map(
          (value) => options.find((option) => option.value === value)?.label ?? (value === NONE ? "None" : value)
        );
        const summary = names.length <= 2 ? names.join(", ") : `${names.length} ${filter.plural}`;
        return (
          <div key={filter.key} className="flex h-6 items-center overflow-hidden rounded-md border border-line-strong text-[12px]">
            <span className="px-2 text-fg-muted">{filter.label}</span>
            <span className="border-l border-line-strong px-2 text-fg-subtle">{values.length > 1 ? "is any of" : "is"}</span>
            <Popover.Root>
              <Popover.Trigger className="h-full max-w-48 truncate border-l border-line-strong px-2 text-fg hover:bg-fg-strong/[0.05]">
                {summary}
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Positioner side="bottom" align="start" sideOffset={4} collisionPadding={8} className="z-[60]">
                  <Popover.Popup data-tracker-overlay className={cn(popupClass, "w-[240px] overflow-hidden")}>
                    <PickerPanel
                      multiple
                      placeholder="Search…"
                      options={options}
                      selected={values}
                      onSelect={(value) => setFilters((f) => toggleFilter(f, filter.key, value))}
                    />
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
            <button
              type="button"
              aria-label={`Remove ${filter.label} filter`}
              onClick={() => setFilters((f) => ({ ...f, [filter.key]: [] }))}
              className="flex h-full items-center border-l border-line-strong px-1.5 text-fg-subtle hover:bg-fg-strong/[0.05] hover:text-fg"
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => setFilters(() => EMPTY_PROJECT_FILTERS)}
        className="h-6 rounded-md px-2 text-[12px] text-fg-subtle hover:bg-fg-strong/[0.04] hover:text-fg"
      >
        Clear
      </button>
    </div>
  );
}
