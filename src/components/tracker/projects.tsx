"use client";

import { Tabs } from "@base-ui/react/tabs";
import { useEffect, useMemo, useState } from "react";
import { Copy, Link2, ListFilter, MoreHorizontal, OctagonAlert, Plus, Trash2 } from "lucide-react";
import {
  INITIATIVE_STATUSES,
  PROJECT_STATUSES,
  isClosedProject,
  projectMilestones,
  progressOf,
  projectContributors,
  projectDependenciesOf,
  projectStatusLabel,
  sortInitiatives,
  sortProjects,
} from "@/lib/planning";
import { NONE, formatDue, toDateValue } from "@/lib/tracker";
import type { Item, Project, ProjectStatus } from "@/lib/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EditableTitle, MarkdownEditor, PropRow } from "./editable";
import { Avatar } from "./icons";
import { propertyOptions } from "./properties";
import { InitiativeIcon, InitiativeStatusIcon, ProjectIcon, ProjectStatusIcon } from "./planning-icons";
import {
  EMPTY_PROJECT_FILTERS,
  ProjectFilterBar,
  ProjectFilterMenu,
  filterProjects,
  type ProjectFilters,
} from "./project-filter";
import {
  ConfirmDialog,
  DateValue,
  DocumentsSection,
  IssuesSection,
  PageHeader,
  PersonValue,
  PlanningEmpty,
  PrimaryButton,
  ProgressLabel,
  PropAction,
  SummaryInput,
  TargetLabel,
  SubscribeButton,
  usePlanningPickers,
  type PlanningNav,
} from "./planning-ui";
import { toast } from "./toaster";
import { MilestonesSection } from "./milestones";
import {
  ProjectBlockedBanner,
  ProjectDependenciesSection,
  ProjectDependencyChips,
  useProjectDependencyPicker,
} from "./project-dependencies";
import { ProjectGantt } from "./project-gantt";
import { useTracker, useTrackerActions } from "./tracker-provider";

export const PROJECT_STATUS_OPTIONS = PROJECT_STATUSES.map((s) => ({
  value: s.value,
  label: s.label,
  icon: <ProjectStatusIcon status={s.value} />,
}));

/** Every project's issues, so a list doesn't filter all issues once per row. */
export function useIssuesByProject() {
  const { items } = useTracker();
  return useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const item of items) {
      if (!item.project_id) continue;
      const list = map.get(item.project_id);
      if (list) list.push(item);
      else map.set(item.project_id, [item]);
    }
    return map;
  }, [items]);
}

export function ProjectsPage({ nav, onCreate }: { nav: PlanningNav; onCreate: () => void }) {
  const data = useTracker();
  const issues = useIssuesByProject();
  const [filters, setFilters] = useState<ProjectFilters>(EMPTY_PROJECT_FILTERS);
  const [view, setView] = useState<"list" | "timeline">("list");
  const projects = sortProjects(filterProjects(data.projects, filters, data, issues));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader crumbs={[{ label: "Projects" }]} onOpenSidebar={nav.openSidebar}>
        {data.projects.length > 0 && (
          <div role="group" aria-label="Projects layout" className="inline-flex rounded-md border border-line p-0.5">
            {(
              [
                ["list", "List"],
                ["timeline", "Timeline"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => setView(value)}
                className="rounded px-2.5 py-0.5 text-[12px] text-fg-muted hover:text-fg aria-pressed:bg-fg-strong/[0.08] aria-pressed:text-fg-strong"
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <ProjectFilterMenu filters={filters} setFilters={setFilters} />
        <PrimaryButton onClick={onCreate}>
          <Plus className="size-3.5" /> New project
        </PrimaryButton>
      </PageHeader>
      {data.projects.length > 0 && <ProjectFilterBar filters={filters} setFilters={setFilters} />}
      {data.projects.length === 0 ? (
        <PlanningEmpty
          icon={<ProjectIcon className="size-5" />}
          title="No projects yet"
          text="A project gathers the issues, documents and dates of one piece of work, so you can plan it here and see how far along it is."
        >
          <PrimaryButton onClick={onCreate}>
            <Plus className="size-3.5" /> New project
          </PrimaryButton>
        </PlanningEmpty>
      ) : projects.length === 0 ? (
        <PlanningEmpty
          icon={<ListFilter className="size-5" />}
          title="No projects match these filters"
          text="Try changing or clearing the filters to see more projects."
        >
          <PrimaryButton onClick={() => setFilters(EMPTY_PROJECT_FILTERS)}>
            Clear filters
          </PrimaryButton>
        </PlanningEmpty>
      ) : view === "timeline" ? (
        <ProjectGantt projects={projects} issuesByProject={issues} onOpen={nav.openProject} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto pb-20">
          {PROJECT_STATUSES.map(({ value, label }) => {
            const group = projects.filter((p) => p.status === value);
            if (group.length === 0) return null;
            return (
              <section key={value} aria-label={label}>
                <h2 className="sticky top-0 z-[2] flex h-9 items-center gap-2 border-b border-line bg-elevated px-4 text-[13px] font-medium text-fg-strong sm:px-6">
                  <ProjectStatusIcon status={value} />
                  {label}
                  <span className="font-normal text-fg-subtle tabular-nums">{group.length}</span>
                </h2>
                <ul>
                  {group.map((project) => (
                    <ProjectRow
                      key={project.id}
                      project={project}
                      issues={issues.get(project.id) ?? []}
                      issuesByProject={issues}
                      onOpen={() => nav.openProject(project.id)}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ProjectRow({
  project,
  issues,
  issuesByProject,
  onOpen,
}: {
  project: Project;
  issues: Item[];
  issuesByProject: Map<string, Item[]>;
  onOpen: () => void;
}) {
  const data = useTracker();
  return (
    <li className="border-b border-line/60">
      <button type="button" onClick={onOpen} className="flex h-12 w-full items-center gap-3 px-4 text-left hover:bg-focus sm:px-6">
        <ProjectIcon className="text-fg-muted" />
        <span className="flex min-w-0 flex-1 items-baseline gap-2.5">
          <span className="truncate text-[13px] font-medium text-fg-strong">{project.name}</span>
          {project.summary && <span className="hidden min-w-0 truncate text-[12.5px] text-fg-subtle md:inline">{project.summary}</span>}
        </span>
        <ProjectDependencyChips project={project} issuesByProject={issuesByProject} />
        {project.start_date && (
          <span
            suppressHydrationWarning
            title={`Start date: ${formatDue(project.start_date)}`}
            className="hidden shrink-0 text-[12px] text-fg-subtle tabular-nums lg:inline"
          >
            {formatDue(project.start_date)}
            {project.target_date ? " →" : ""}
          </span>
        )}
        <TargetLabel date={project.target_date} closed={isClosedProject(project.status)} className="hidden sm:inline-flex" />
        <ProgressLabel progress={progressOf(issues)} className="w-14 shrink-0" />
        <span className="hidden w-[52px] shrink-0 justify-end md:flex">
          <AvatarStack
            ids={projectContributors(project.id, issues, data.projectContributors)
              .map((c) => c.userId)
              .filter((id) => id !== project.lead_id)}
          />
        </span>
        {project.lead_id ? (
          <Avatar name={data.personLabel(project.lead_id)} seed={project.lead_id} size={20} />
        ) : (
          <span className="size-5 shrink-0" />
        )}
      </button>
    </li>
  );
}

/** Up to three people, then how many more there are. */
function AvatarStack({ ids }: { ids: string[] }) {
  const data = useTracker();
  if (ids.length === 0) return null;
  const shown = ids.length > 3 ? ids.slice(0, 2) : ids;
  return (
    <span title={`Contributors: ${ids.map((id) => data.personLabel(id)).join(", ")}`} className="flex items-center -space-x-1.5">
      {shown.map((id) => (
        <span key={id} className="rounded-full ring-2 ring-panel">
          <Avatar name={data.personLabel(id)} seed={id} size={20} />
        </span>
      ))}
      {ids.length > shown.length && (
        <span className="flex size-5 items-center justify-center rounded-full bg-elevated text-[10px] text-fg-muted ring-2 ring-panel">
          +{ids.length - shown.length}
        </span>
      )}
    </span>
  );
}

export function ProjectPage({
  project,
  nav,
  onCreateIssue,
  onOpenAsView,
}: {
  project: Project;
  nav: PlanningNav;
  onCreateIssue: () => void;
  onOpenAsView: () => void;
}) {
  const data = useTracker();
  const { updateProject, updateIssue, deleteProject, createDocument } = useTrackerActions();
  const { pickIssues } = usePlanningPickers();
  const issuesByProject = useIssuesByProject();
  const [deleting, setDeleting] = useState(false);
  const issues = issuesByProject.get(project.id) ?? [];
  const [today, setToday] = useState(() => toDateValue(new Date()));
  useEffect(() => {
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    const timer = window.setTimeout(() => setToday(toDateValue(new Date())), midnight.getTime() - Date.now() + 100);
    return () => window.clearTimeout(timer);
  }, [today]);
  const milestones = projectMilestones(data.milestones, project.id, issues, today);
  const documents = data.documents
    .filter((d) => d.project_id === project.id)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  const issueProps = {
    milestones,
    issues,
    empty: "No issues yet. Create one here, or add issues that already exist.",
    onAddExisting: (anchor: HTMLElement) => pickIssues(
      anchor,
      issues.map((issue) => issue.id),
      (id, linked) => void updateIssue(id, { project_id: linked ? project.id : null })
    ),
    onCreate: onCreateIssue,
    onOpenAsView,
    onOpenIssue: nav.openIssue,
    onRemove: (issue: Item) => void updateIssue(issue.id, { project_id: null }),
    removeLabel: (key: string) => `Remove ${key} from project`,
  };

  const addDocument = async () => {
    const created = await createDocument({ project_id: project.id, initiative_id: null });
    if (created) nav.openDocument(created.id, true);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader crumbs={[{ label: "Projects", onClick: nav.openProjects }, { label: project.name }]} onOpenSidebar={nav.openSidebar}>
        <SubscribeButton kind="project" id={project.id} />
        <PageMenu
          label="Project actions"
          id={project.id}
          query={`project=${project.id}`}
          name={project.name}
          deleteLabel={data.isAdmin ? "Delete project" : null}
          onDelete={() => setDeleting(true)}
        />
      </PageHeader>
      <Tabs.Root defaultValue="overview" className="flex min-h-0 flex-1 flex-col">
        <Tabs.List aria-label="Project" className="flex shrink-0 gap-5 border-b border-line px-5">
          {["Overview", "Issues"].map((label) => (
            <Tabs.Tab
              key={label}
              value={label.toLowerCase()}
              className="h-10 border-b-2 border-transparent text-[13px] font-medium text-fg-muted hover:text-fg aria-selected:border-brand aria-selected:text-fg-strong"
            >
              {label}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value="overview" className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-[760px] px-4 pt-6 pb-16 sm:px-8 lg:pt-10">
              <EditableTitle title={project.name} label="Project name" onSave={(name) => void updateProject(project.id, { name })} />
              <SummaryInput value={project.summary} onSave={(summary) => void updateProject(project.id, { summary })} />
              <ProjectBlockedBanner project={project} issuesByProject={issuesByProject} onOpenProject={nav.openProject} />
              <div className="mt-5 rounded-lg border border-line px-3 py-2 lg:hidden">
                <ProjectProperties project={project} issuesByProject={issuesByProject} nav={nav} />
              </div>
              <MarkdownEditor
                source={project.description ?? ""}
                label="Overview"
                placeholder="Describe the goal, the scope and the plan…"
                onOpenIssue={nav.openIssue}
                onSave={(description) => updateProject(project.id, { description: description || null })}
                className="mt-5"
              />
              <ProjectDependenciesSection project={project} issuesByProject={issuesByProject} onOpenProject={nav.openProject} />
              <DocumentsSection documents={documents} onCreate={() => void addDocument()} onOpen={nav.openDocument} />
              <MilestonesSection key={project.id} projectId={project.id} milestones={milestones} issues={issues} />
            </div>
          </main>
          <aside className="hidden w-[300px] shrink-0 overflow-y-auto border-l border-line px-4 py-4 lg:block">
            <ProjectProperties project={project} issuesByProject={issuesByProject} nav={nav} />
          </aside>
        </Tabs.Panel>
        <Tabs.Panel value="issues" className="min-h-0 flex-1 overflow-y-auto px-4 pb-12 sm:px-8">
          <IssuesSection {...issueProps} groupByMilestone />
        </Tabs.Panel>
      </Tabs.Root>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${project.name}?`}
        text="This permanently deletes the project and its overview. Its issues and documents are kept, outside any project."
        action="Delete project"
        onConfirm={async () => {
          if (await deleteProject(project.id)) {
            toast(`Deleted ${project.name}`);
            nav.openProjects();
          }
        }}
      />
    </div>
  );
}

function ProjectProperties({
  project,
  issuesByProject,
  nav,
}: {
  project: Project;
  issuesByProject: Map<string, Item[]>;
  nav: PlanningNav;
}) {
  const data = useTracker();
  const { updateProject, setInitiativeProject, setProjectContributors } = useTrackerActions();
  const { openPicker, pickStatus, pickPerson, pickDate } = usePlanningPickers();
  const { pickDependency } = useProjectDependencyPicker();
  const dependencies = projectDependenciesOf(project.id, data.projects, data.projectDependencies, issuesByProject);
  const startConflict = dependencies.dateConflicts.find((entry) => entry.dateConflict === "starts_before_blocker_due");
  const targetConflict = dependencies.dateConflicts.find((entry) => entry.dateConflict === "due_before_blocker_due");
  const invertedDates = !!project.start_date && !!project.target_date && project.target_date < project.start_date;
  const linked = data.initiatives.filter((i) =>
    data.initiativeProjects.some((l) => l.initiative_id === i.id && l.project_id === project.id)
  );

  const contributors = projectContributors(project.id, data.items, data.projectContributors);
  // People with assigned issues are contributors either way, so there's nothing to turn on or off for them.
  const fromIssues = new Set(contributors.filter((c) => !c.added).map((c) => c.userId));
  const addable = propertyOptions("assignee", data).filter((o) => o.value !== NONE && !fromIssues.has(o.value));

  const pickContributors = (anchor: HTMLElement) => {
    const added = new Set(contributors.filter((c) => c.added).map((c) => c.userId));
    openPicker({
      anchor,
      placeholder: "Add contributors…",
      multiple: true,
      selected: Array.from(added),
      options: addable,
      onSelect: (id) => {
        const next = !added.has(id);
        if (next) added.add(id);
        else added.delete(id);
        void setProjectContributors(project.id, [id], next);
      },
    });
  };

  const pickInitiatives = (anchor: HTMLElement) => {
    const ids = new Set(linked.map((i) => i.id));
    openPicker({
      anchor,
      placeholder: "Add to initiatives…",
      multiple: true,
      width: 300,
      selected: Array.from(ids),
      options: sortInitiatives(data.initiatives).map((i) => ({
        value: i.id,
        label: i.name,
        detail: INITIATIVE_STATUSES.find((s) => s.value === i.status)?.label,
        icon: <InitiativeStatusIcon status={i.status} />,
      })),
      onSelect: (id) => {
        const next = !ids.has(id);
        if (next) ids.add(id);
        else ids.delete(id);
        void setInitiativeProject(id, project.id, next);
      },
    });
  };

  return (
    <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2 lg:grid-cols-1">
      <PropRow label="Health">
        <PropAction
          onClick={(anchor) =>
            pickStatus(anchor, PROJECT_STATUS_OPTIONS, project.status, (status) =>
              void updateProject(project.id, { status: status as ProjectStatus })
            )
          }
        >
          <ProjectStatusIcon status={project.status} />
          {projectStatusLabel(project.status)}
        </PropAction>
      </PropRow>
      <PropRow label="Lead">
        <PropAction
          muted={!project.lead_id}
          onClick={(anchor) => pickPerson(anchor, "lead", project.lead_id, (lead_id) => void updateProject(project.id, { lead_id }))}
        >
          <PersonValue id={project.lead_id} empty="Set lead" />
        </PropAction>
      </PropRow>
      <PropRow label="Contributors">
        <div className="flex min-w-0 flex-col items-start">
          {contributors.map(({ userId, issues }) => (
            <span key={userId} className="flex h-7 max-w-full items-center gap-2 text-[13px]">
              <PersonValue id={userId} empty="" />
              {issues > 0 && (
                <span className="shrink-0 text-[12px] text-fg-subtle tabular-nums">
                  {issues} {issues === 1 ? "issue" : "issues"}
                </span>
              )}
            </span>
          ))}
          {addable.length > 0 && (
            <PropAction muted onClick={pickContributors}>
              <Plus className="size-3.5" />
              {contributors.length ? "Change" : "Add contributors"}
            </PropAction>
          )}
        </div>
      </PropRow>
      <PropRow label="Start date">
        <div className="flex min-w-0 flex-col items-start">
          <PropAction
            muted={!project.start_date}
            onClick={(anchor) =>
              pickDate(anchor, "start date", project.start_date, (start_date) => void updateProject(project.id, { start_date }))
            }
          >
            <DateValue date={project.start_date} empty="Set start date" />
          </PropAction>
          {startConflict && (
            <p className="text-[11px] leading-snug text-amber-600 dark:text-amber-400">
              Before {startConflict.project.name} is due
            </p>
          )}
        </div>
      </PropRow>
      <PropRow label="Target date">
        <div className="flex min-w-0 flex-col items-start">
          <PropAction
            muted={!project.target_date}
            onClick={(anchor) =>
              pickDate(anchor, "target date", project.target_date, (target_date) => void updateProject(project.id, { target_date }))
            }
          >
            {project.target_date ? (
              <TargetLabel date={project.target_date} closed={isClosedProject(project.status)} className="text-[13px]" />
            ) : (
              <DateValue date={null} empty="Set target date" />
            )}
          </PropAction>
          {invertedDates && (
            <p className="text-[11px] leading-snug text-amber-600 dark:text-amber-400">Target date is before start date</p>
          )}
          {!invertedDates && targetConflict && (
            <p className="text-[11px] leading-snug text-amber-600 dark:text-amber-400">
              Before {targetConflict.project.name} is due
            </p>
          )}
        </div>
      </PropRow>
      <PropRow label="Dependencies">
        <div className="flex min-w-0 flex-col items-start">
          {dependencies.blockedBy.map((entry) => (
            <PropAction key={entry.dependency.id} onClick={() => nav.openProject(entry.project.id)}>
              <OctagonAlert className={`size-3.5 shrink-0 ${entry.complete ? "text-emerald-500" : "text-[#eb5757]"}`} />
              <span className="truncate">{entry.project.name}</span>
            </PropAction>
          ))}
          {dependencies.blocking.map((entry) => (
            <PropAction key={entry.dependency.id} onClick={() => nav.openProject(entry.project.id)}>
              <OctagonAlert className="size-3.5 shrink-0 text-[#f2994a]" />
              <span className="truncate">Blocks {entry.project.name}</span>
            </PropAction>
          ))}
          <PropAction muted onClick={(anchor) => pickDependency(project, anchor)}>
            <Plus className="size-3.5" />
            {dependencies.blockedBy.length + dependencies.blocking.length > 0 ? "Add" : "Add dependency"}
          </PropAction>
        </div>
      </PropRow>
      <PropRow label="Initiatives">
        <div className="flex min-w-0 flex-col items-start">
          {linked.map((initiative) => (
            <PropAction key={initiative.id} onClick={() => nav.openInitiative(initiative.id)}>
              <InitiativeIcon className="text-fg-muted" />
              <span className="truncate">{initiative.name}</span>
            </PropAction>
          ))}
          <PropAction muted onClick={pickInitiatives}>
            <Plus className="size-3.5" />
            {linked.length ? "Change" : "Add to initiative"}
          </PropAction>
        </div>
      </PropRow>
      <PlanningFooter createdBy={project.created_by} createdAt={project.created_at} updatedAt={project.updated_at} />
    </div>
  );
}

export function PlanningFooter({ createdBy, createdAt, updatedAt }: { createdBy: string | null; createdAt: string; updatedAt: string }) {
  const data = useTracker();
  return (
    <div className="col-span-full mt-4 space-y-1.5 border-t border-line pt-4 text-[12px] text-fg-subtle">
      <p suppressHydrationWarning>
        Created {createdBy && <>by <span className="text-fg-muted">{data.personLabel(createdBy)}</span> </>}·{" "}
        {new Date(createdAt).toLocaleDateString()}
      </p>
      <p suppressHydrationWarning>Updated {new Date(updatedAt).toLocaleString()}</p>
    </div>
  );
}

/** The ··· menu of a project, initiative or document. */
export function PageMenu({
  label,
  id,
  query,
  name,
  deleteLabel,
  onDelete,
}: {
  label: string;
  /** The project, initiative or document id, for Copy ID. */
  id: string;
  /** The page's part of the URL, e.g. "project=<id>". */
  query: string;
  name: string;
  /** Null when this person can't delete it. */
  deleteLabel: string | null;
  onDelete: () => void;
}) {
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`Copied ${what}`);
    } catch {
      toast.error("Couldn't copy to clipboard");
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        className="flex size-7 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg data-popup-open:bg-fg-strong/[0.06]"
      >
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 bg-overlay ring-line-strong">
        <DropdownMenuItem
          className="gap-2 text-[13px]"
          onClick={() => copy(`${window.location.origin}${window.location.pathname}?${query}`, "link")}
        >
          <Link2 className="size-3.5" /> Copy link
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2 text-[13px]" onClick={() => copy(id, "ID")}>
          <Copy className="size-3.5" /> Copy ID
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2 text-[13px]" onClick={() => copy(name, "name")}>
          <Copy className="size-3.5" /> Copy name
        </DropdownMenuItem>
        {deleteLabel && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" className="gap-2 text-[13px]" onClick={onDelete}>
              <Trash2 className="size-3.5" /> {deleteLabel}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
