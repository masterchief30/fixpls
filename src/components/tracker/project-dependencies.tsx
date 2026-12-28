"use client";

import { useCallback, useRef } from "react";
import { AlertTriangle, CheckCircle2, OctagonAlert, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  isClosedProject,
  projectDependenciesOf,
  projectDependencyCreatesCycle,
  sortProjects,
  type ProjectDependencyEntry,
} from "@/lib/planning";
import { formatDue } from "@/lib/tracker";
import type { Item, Project } from "@/lib/types";
import { usePicker } from "./picker";
import { ProjectStatusIcon } from "./planning-icons";
import { ProgressLabel, SectionHeader, TargetLabel } from "./planning-ui";
import { toast } from "./toaster";
import { useTracker, useTrackerActions } from "./tracker-provider";

export type ProjectDependencyDirection = "blocked_by" | "blocks";

const DIRECTION_OPTIONS: { value: ProjectDependencyDirection; label: string; detail: string; tone: string }[] = [
  { value: "blocked_by", label: "Blocked by…", detail: "Must complete before this project", tone: "text-[#eb5757]" },
  { value: "blocks", label: "Blocking…", detail: "Waits for this project to complete", tone: "text-[#f2994a]" },
];

/** Two-step picker for adding project dependencies, automatically excluding cycles and duplicates. */
export function useProjectDependencyPicker() {
  const data = useTracker();
  const { addProjectDependency } = useTrackerActions();
  const { openPicker } = usePicker();

  const pickDependencyProject = useCallback(
    (direction: ProjectDependencyDirection, project: Project, anchor: HTMLElement) => {
      const options = sortProjects(data.projects)
        .filter((other) => {
          if (other.id === project.id) return false;
          const blockerId = direction === "blocked_by" ? other.id : project.id;
          const blockedId = direction === "blocked_by" ? project.id : other.id;
          const alreadyLinked = data.projectDependencies.some(
            (dep) => dep.blocker_project_id === blockerId && dep.blocked_project_id === blockedId
          );
          if (alreadyLinked) return false;
          return !projectDependencyCreatesCycle(data.projectDependencies, blockerId, blockedId);
        })
        .map((other) => ({
          value: other.id,
          label: other.name,
          detail: other.target_date ? formatDue(other.target_date) : undefined,
          icon: <ProjectStatusIcon status={other.status} />,
        }));

      if (options.length === 0) {
        toast("No eligible projects to link", {
          description: "Other projects are already linked or would create a circular dependency.",
        });
        return;
      }

      openPicker({
        anchor,
        placeholder: direction === "blocked_by" ? "Select prerequisite project…" : "Select dependent project…",
        shortcuts: false,
        width: 340,
        selected: [],
        options,
        onSelect: (otherId) => {
          const other = data.projectById.get(otherId);
          const blockerId = direction === "blocked_by" ? otherId : project.id;
          const blockedId = direction === "blocked_by" ? project.id : otherId;
          void addProjectDependency(blockerId, blockedId).then((ok) => {
            if (!ok || !other) return;
            toast(
              direction === "blocked_by"
                ? `Marked ${project.name} as blocked by ${other.name}`
                : `Marked ${project.name} as blocking ${other.name}`
            );
          });
        },
      });
    },
    [data.projects, data.projectById, data.projectDependencies, addProjectDependency, openPicker]
  );

  const pickDependency = useCallback(
    (project: Project, anchor: HTMLElement) => {
      openPicker({
        anchor,
        placeholder: "Add dependency…",
        width: 300,
        selected: [],
        options: DIRECTION_OPTIONS.map((opt) => ({
          value: opt.value,
          label: opt.label.replace("…", ""),
          detail: opt.detail,
          icon: <OctagonAlert className={cn("size-3.5", opt.tone)} />,
        })),
        onSelect: (direction) =>
          requestAnimationFrame(() => pickDependencyProject(direction as ProjectDependencyDirection, project, anchor)),
      });
    },
    [openPicker, pickDependencyProject]
  );

  return { pickDependency, pickDependencyProject };
}

/** Compact "Blocked" and "Blocking" chips for project list rows and initiative tables. */
export function ProjectDependencyChips({
  project,
  issuesByProject,
}: {
  project: Project;
  issuesByProject: Map<string, Item[]>;
}) {
  const data = useTracker();
  const summary = projectDependenciesOf(project.id, data.projects, data.projectDependencies, issuesByProject);
  if (!summary.isBlocked && summary.activeBlocking.length === 0) return null;

  const blockerNames = summary.activeBlockers.map((entry) => entry.project.name).join(", ");
  const blockingNames = summary.activeBlocking.map((entry) => entry.project.name).join(", ");

  return (
    <span className="hidden items-center gap-1.5 sm:inline-flex">
      {summary.isBlocked && (
        <span
          title={`Blocked by ${blockerNames}${summary.dateConflicts.length ? " (schedule overlap)" : ""}`}
          className="inline-flex h-[22px] max-w-[170px] shrink-0 items-center gap-1 rounded-full border border-[#eb5757]/40 bg-[#eb5757]/10 px-2 text-[11.5px] font-medium text-[#eb5757]"
        >
          <OctagonAlert className="size-3 shrink-0" />
          <span className="truncate">
            {summary.activeBlockers.length === 1
              ? `Blocked by ${summary.activeBlockers[0].project.name}`
              : `Blocked by ${summary.activeBlockers.length}`}
          </span>
        </span>
      )}
      {summary.activeBlocking.length > 0 && (
        <span
          title={`Blocking ${blockingNames}`}
          className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full border border-line-strong px-1.5 text-[11.5px] text-fg-muted"
        >
          <OctagonAlert className="size-3 shrink-0 text-[#f2994a]" />
          <span>
            {summary.activeBlocking.length === 1
              ? "Blocking 1"
              : `Blocking ${summary.activeBlocking.length}`}
          </span>
        </span>
      )}
    </span>
  );
}

/** Advisory callout shown on a project page while unfinished prerequisite projects remain. */
export function ProjectBlockedBanner({
  project,
  issuesByProject,
  onOpenProject,
}: {
  project: Project;
  issuesByProject: Map<string, Item[]>;
  onOpenProject: (id: string) => void;
}) {
  const data = useTracker();
  const summary = projectDependenciesOf(project.id, data.projects, data.projectDependencies, issuesByProject);
  if (!summary.isBlocked) return null;

  return (
    <div
      role="status"
      className="mt-4 rounded-lg border border-[#eb5757]/35 bg-[#eb5757]/[0.07] px-3.5 py-2.5 text-[12.5px] text-fg"
    >
      <div className="flex items-start gap-2">
        <OctagonAlert className="mt-0.5 size-4 shrink-0 text-[#eb5757]" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="font-medium text-fg-strong">
            Blocked by {summary.activeBlockers.length}{" "}
            {summary.activeBlockers.length === 1 ? "prerequisite project" : "prerequisite projects"}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {summary.activeBlockers.map((entry) => (
              <button
                key={entry.dependency.id}
                type="button"
                onClick={() => onOpenProject(entry.project.id)}
                className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-panel px-2 py-0.5 text-[12px] text-fg hover:bg-fg-strong/[0.04]"
              >
                <ProjectStatusIcon status={entry.project.status} />
                <span className="max-w-44 truncate font-medium text-fg-strong">{entry.project.name}</span>
                <span className="text-fg-subtle tabular-nums">
                  {entry.progress.done}/{entry.progress.total}
                </span>
                {entry.project.target_date && (
                  <span className="text-fg-subtle" suppressHydrationWarning>
                    · due {formatDue(entry.project.target_date)}
                  </span>
                )}
              </button>
            ))}
          </div>
          {summary.dateConflicts.length > 0 && (
            <p className="flex items-center gap-1.5 text-[12px] text-amber-600 dark:text-amber-400">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>
                Schedule overlap:{" "}
                {summary.dateConflicts
                  .map((entry) =>
                    entry.dateConflict === "starts_before_blocker_due"
                      ? `starts before ${entry.project.name} is due (${formatDue(entry.project.target_date!)})`
                      : `due before ${entry.project.name} (${formatDue(entry.project.target_date!)})`
                  )
                  .join("; ")}
                .
              </span>
            </p>
          )}
          <p className="text-[12px] text-fg-muted">
            You can still start or finish work and set this project&apos;s health status freely.
          </p>
        </div>
      </div>
    </div>
  );
}

function conflictBadge(entry: ProjectDependencyEntry) {
  if (entry.complete) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 className="size-3" />
        Complete
      </span>
    );
  }
  if (!entry.dateConflict) return null;
  const label = entry.dateConflict === "starts_before_blocker_due" ? "Date overlap" : "Due before blocker";
  return (
    <span
      title={
        entry.dateConflict === "starts_before_blocker_due"
          ? "Dependent project starts before prerequisite target date"
          : "Dependent project is due before prerequisite target date"
      }
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400"
    >
      <AlertTriangle className="size-3" />
      {label}
    </span>
  );
}

/** Dependencies section on the Project Overview page. */
export function ProjectDependenciesSection({
  project,
  issuesByProject,
  onOpenProject,
}: {
  project: Project;
  issuesByProject: Map<string, Item[]>;
  onOpenProject: (id: string) => void;
}) {
  const data = useTracker();
  const { removeProjectDependency } = useTrackerActions();
  const { pickDependency, pickDependencyProject } = useProjectDependencyPicker();
  const addRef = useRef<HTMLButtonElement>(null);
  const summary = projectDependenciesOf(project.id, data.projects, data.projectDependencies, issuesByProject);
  const total = summary.blockedBy.length + summary.blocking.length;

  const groups: {
    key: ProjectDependencyDirection;
    label: string;
    hint: string;
    tone: string;
    entries: ProjectDependencyEntry[];
  }[] = [
    {
      key: "blocked_by",
      label: "Blocked by",
      hint: "Must complete first",
      tone: "text-[#eb5757]",
      entries: summary.blockedBy,
    },
    {
      key: "blocks",
      label: "Blocking",
      hint: "Waits for this project",
      tone: "text-[#f2994a]",
      entries: summary.blocking,
    },
  ];

  return (
    <section className="mt-8">
      <SectionHeader
        title="Dependencies"
        detail={total > 0 && <span className="text-[12px] text-fg-subtle tabular-nums">{total}</span>}
      >
        <button
          ref={addRef}
          type="button"
          aria-label="Add project dependency"
          title="Add project dependency"
          onClick={() => addRef.current && pickDependency(project, addRef.current)}
          className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
        >
          <Plus className="size-4" />
        </button>
      </SectionHeader>
      {total === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-line px-3 py-3 text-[12.5px] text-fg-subtle">
          <span>Declare which projects must finish before or after this one.</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={(event) => pickDependencyProject("blocked_by", project, event.currentTarget)}
              className="rounded-md border border-line-strong px-2 py-1 text-[12px] text-fg-muted hover:bg-fg-strong/[0.04] hover:text-fg"
            >
              Add prerequisite
            </button>
            <button
              type="button"
              onClick={(event) => pickDependencyProject("blocks", project, event.currentTarget)}
              className="rounded-md border border-line-strong px-2 py-1 text-[12px] text-fg-muted hover:bg-fg-strong/[0.04] hover:text-fg"
            >
              Mark as blocking
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {groups
            .filter((group) => group.entries.length > 0)
            .map((group) => (
              <div key={group.key}>
                <p className="mb-1 flex items-center gap-1.5 text-[12px] text-fg-subtle">
                  <OctagonAlert className={cn("size-3", group.tone)} />
                  <span className="font-medium text-fg-muted">{group.label}</span>
                  <span>· {group.hint}</span>
                </p>
                <ul className="overflow-hidden rounded-lg border border-line">
                  {group.entries.map((entry) => (
                    <li
                      key={entry.dependency.id}
                      className="group flex h-10 items-center gap-2 border-b border-line px-2.5 last:border-b-0 hover:bg-fg-strong/[0.025]"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenProject(entry.project.id)}
                        className="flex h-full min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <ProjectStatusIcon status={entry.project.status} />
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate text-[13px]",
                            entry.complete ? "text-fg-muted" : "text-fg-strong"
                          )}
                        >
                          {entry.project.name}
                        </span>
                        {conflictBadge(entry)}
                        <TargetLabel
                          date={entry.project.target_date}
                          closed={entry.complete || isClosedProject(entry.project.status)}
                          className="hidden sm:inline-flex"
                        />
                        <ProgressLabel progress={entry.progress} className="w-14 shrink-0" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${group.label.toLowerCase()} ${entry.project.name}`}
                        title="Remove dependency"
                        onClick={() => void removeProjectDependency(entry.dependency.id)}
                        className="flex size-6 shrink-0 items-center justify-center rounded text-fg-subtle opacity-0 group-hover:opacity-100 hover:bg-fg-strong/[0.06] hover:text-fg focus-visible:opacity-100 pointer-coarse:opacity-100"
                      >
                        <X className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}
