"use client";

import { useState } from "react";
import { ListPlus, Plus } from "lucide-react";
import {
  INITIATIVE_STATUSES,
  initiativeIssues,
  initiativeStatusLabel,
  isClosedProject,
  progressOf,
  sortInitiatives,
  sortProjects,
} from "@/lib/planning";
import type { Initiative, InitiativeStatus } from "@/lib/types";
import { EditableTitle, IconButton, MarkdownEditor, PropRow } from "./editable";
import { Avatar } from "./icons";
import { InitiativeIcon, InitiativeStatusIcon, ProjectStatusIcon } from "./planning-icons";
import {
  AnchorButton,
  ConfirmDialog,
  DateValue,
  DocumentsSection,
  IssuesSection,
  LinkedRow,
  PageHeader,
  PersonValue,
  PlanningEmpty,
  PrimaryButton,
  ProgressLabel,
  PropAction,
  SectionEmpty,
  SectionHeader,
  SummaryInput,
  TargetLabel,
  SubscribeButton,
  usePlanningPickers,
  type PlanningNav,
} from "./planning-ui";
import { ProjectDependencyChips } from "./project-dependencies";
import { PageMenu, PlanningFooter, useIssuesByProject } from "./projects";
import { toast } from "./toaster";
import { useTracker, useTrackerActions } from "./tracker-provider";

export const INITIATIVE_STATUS_OPTIONS = INITIATIVE_STATUSES.map((s) => ({
  value: s.value,
  label: s.label,
  icon: <InitiativeStatusIcon status={s.value} />,
}));

export function InitiativesPage({ nav, onCreate }: { nav: PlanningNav; onCreate: () => void }) {
  const data = useTracker();
  const initiatives = sortInitiatives(data.initiatives);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader crumbs={[{ label: "Initiatives" }]} onOpenSidebar={nav.openSidebar}>
        <PrimaryButton onClick={onCreate}>
          <Plus className="size-3.5" /> New initiative
        </PrimaryButton>
      </PageHeader>
      {initiatives.length === 0 ? (
        <PlanningEmpty
          icon={<InitiativeIcon className="size-5" />}
          title="No initiatives yet"
          text="An initiative is a company goal. Link the projects and issues that work towards it, and follow their progress in one place."
        >
          <PrimaryButton onClick={onCreate}>
            <Plus className="size-3.5" /> New initiative
          </PrimaryButton>
        </PlanningEmpty>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto pb-20">
          {INITIATIVE_STATUSES.map(({ value, label }) => {
            const group = initiatives.filter((i) => i.status === value);
            if (group.length === 0) return null;
            return (
              <section key={value} aria-label={label}>
                <h2 className="sticky top-0 z-[2] flex h-9 items-center gap-2 border-b border-line bg-elevated px-4 text-[13px] font-medium text-fg-strong sm:px-6">
                  <InitiativeStatusIcon status={value} />
                  {label}
                  <span className="font-normal text-fg-subtle tabular-nums">{group.length}</span>
                </h2>
                <ul>
                  {group.map((initiative) => (
                    <InitiativeRow key={initiative.id} initiative={initiative} onOpen={() => nav.openInitiative(initiative.id)} />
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

function InitiativeRow({ initiative, onOpen }: { initiative: Initiative; onOpen: () => void }) {
  const data = useTracker();
  const projects = data.initiativeProjects.filter((l) => l.initiative_id === initiative.id).length;
  const issues = initiativeIssues(initiative.id, data.items, data.initiativeProjects, data.initiativeItems);
  return (
    <li className="border-b border-line/60">
      <button type="button" onClick={onOpen} className="flex h-12 w-full items-center gap-3 px-4 text-left hover:bg-focus sm:px-6">
        <InitiativeIcon className="text-fg-muted" />
        <span className="flex min-w-0 flex-1 items-baseline gap-2.5">
          <span className="truncate text-[13px] font-medium text-fg-strong">{initiative.name}</span>
          {initiative.summary && (
            <span className="hidden min-w-0 truncate text-[12.5px] text-fg-subtle md:inline">{initiative.summary}</span>
          )}
        </span>
        <span className="hidden shrink-0 text-[12px] text-fg-subtle tabular-nums sm:inline">
          {projects} {projects === 1 ? "project" : "projects"}
        </span>
        <TargetLabel date={initiative.target_date} closed={initiative.status === "completed"} className="hidden sm:inline-flex" />
        <ProgressLabel progress={progressOf(issues)} className="w-14 shrink-0" />
        {initiative.owner_id ? (
          <Avatar name={data.personLabel(initiative.owner_id)} seed={initiative.owner_id} size={20} />
        ) : (
          <span className="size-5 shrink-0" />
        )}
      </button>
    </li>
  );
}

export function InitiativePage({
  initiative,
  nav,
  onCreateProject,
}: {
  initiative: Initiative;
  nav: PlanningNav;
  /** Creates a project that's linked to this initiative. */
  onCreateProject: () => void;
}) {
  const data = useTracker();
  const { updateInitiative, deleteInitiative, setInitiativeProject, setInitiativeItem, createDocument } = useTrackerActions();
  const { openPicker, pickIssues } = usePlanningPickers();
  const projectIssues = useIssuesByProject();
  const [deleting, setDeleting] = useState(false);

  const projectIds = new Set(data.initiativeProjects.filter((l) => l.initiative_id === initiative.id).map((l) => l.project_id));
  const itemIds = new Set(data.initiativeItems.filter((l) => l.initiative_id === initiative.id).map((l) => l.item_id));
  const projects = sortProjects(data.projects.filter((p) => projectIds.has(p.id)));
  const issues = data.items.filter((item) => itemIds.has(item.id));
  const documents = data.documents
    .filter((d) => d.initiative_id === initiative.id)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  const pickProjects = (anchor: HTMLElement) => {
    const linked = new Set(projects.map((p) => p.id));
    openPicker({
      anchor,
      placeholder: "Add projects…",
      multiple: true,
      width: 320,
      selected: Array.from(linked),
      options: sortProjects(data.projects).map((p) => ({ value: p.id, label: p.name, icon: <ProjectStatusIcon status={p.status} /> })),
      onSelect: (id) => {
        const next = !linked.has(id);
        if (next) linked.add(id);
        else linked.delete(id);
        void setInitiativeProject(initiative.id, id, next);
      },
    });
  };

  const addDocument = async () => {
    const created = await createDocument({ project_id: null, initiative_id: initiative.id });
    if (created) nav.openDocument(created.id, true);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        crumbs={[{ label: "Initiatives", onClick: nav.openInitiatives }, { label: initiative.name }]}
        onOpenSidebar={nav.openSidebar}
      >
        <SubscribeButton kind="initiative" id={initiative.id} />
        <PageMenu
          label="Initiative actions"
          id={initiative.id}
          query={`initiative=${initiative.id}`}
          name={initiative.name}
          deleteLabel={data.isAdmin ? "Delete initiative" : null}
          onDelete={() => setDeleting(true)}
        />
      </PageHeader>
      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[760px] px-4 pt-6 pb-16 sm:px-8 lg:pt-10">
            <EditableTitle
              title={initiative.name}
              label="Initiative name"
              onSave={(name) => void updateInitiative(initiative.id, { name })}
            />
            <SummaryInput value={initiative.summary} onSave={(summary) => void updateInitiative(initiative.id, { summary })} />
            <div className="mt-5 rounded-lg border border-line px-3 py-2 lg:hidden">
              <InitiativeProperties initiative={initiative} />
            </div>
            <MarkdownEditor
              source={initiative.description ?? ""}
              label="Overview"
              placeholder="Describe the goal and how you'll know it's reached…"
              onOpenIssue={nav.openIssue}
              onSave={(description) => updateInitiative(initiative.id, { description: description || null })}
              className="mt-5"
            />
            <section className="mt-8">
              <SectionHeader
                title="Projects"
                detail={projects.length > 0 && <span className="text-[12px] text-fg-subtle tabular-nums">{projects.length}</span>}
              >
                <AnchorButton label="Add existing projects" onClick={pickProjects}>
                  <ListPlus className="size-4" />
                </AnchorButton>
                <IconButton label="Create project" onClick={onCreateProject}>
                  <Plus className="size-4" />
                </IconButton>
              </SectionHeader>
              {projects.length === 0 ? (
                <SectionEmpty>Link the projects that work towards this initiative.</SectionEmpty>
              ) : (
                <ul className="overflow-hidden rounded-lg border border-line">
                  {projects.map((project) => (
                    <LinkedRow
                      key={project.id}
                      icon={<ProjectStatusIcon status={project.status} />}
                      name={project.name}
                      detail={
                        <>
                          <ProjectDependencyChips project={project} issuesByProject={projectIssues} />
                          <TargetLabel date={project.target_date} closed={isClosedProject(project.status)} className="hidden sm:inline-flex" />
                          <ProgressLabel progress={progressOf(projectIssues.get(project.id) ?? [])} className="w-14 shrink-0" />
                        </>
                      }
                      onOpen={() => nav.openProject(project.id)}
                      onRemove={() => void setInitiativeProject(initiative.id, project.id, false)}
                      removeLabel={`Remove ${project.name} from initiative`}
                    />
                  ))}
                </ul>
              )}
            </section>
            <IssuesSection
              title="Linked issues"
              issues={issues}
              empty="Link single issues that matter to this initiative but aren't in one of its projects."
              onAddExisting={(anchor) =>
                pickIssues(
                  anchor,
                  issues.map((i) => i.id),
                  (id, linked) => void setInitiativeItem(initiative.id, id, linked)
                )
              }
              onOpenIssue={nav.openIssue}
              onRemove={(issue) => void setInitiativeItem(initiative.id, issue.id, false)}
              removeLabel={(key) => `Remove ${key} from initiative`}
            />
            <DocumentsSection documents={documents} onCreate={() => void addDocument()} onOpen={nav.openDocument} />
          </div>
        </main>
        <aside className="hidden w-[300px] shrink-0 overflow-y-auto border-l border-line px-4 py-4 lg:block">
          <InitiativeProperties initiative={initiative} />
        </aside>
      </div>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${initiative.name}?`}
        text="This permanently deletes the initiative and its overview. Its projects, issues and documents are kept."
        action="Delete initiative"
        onConfirm={async () => {
          if (await deleteInitiative(initiative.id)) {
            toast(`Deleted ${initiative.name}`);
            nav.openInitiatives();
          }
        }}
      />
    </div>
  );
}

function InitiativeProperties({ initiative }: { initiative: Initiative }) {
  const data = useTracker();
  const { updateInitiative } = useTrackerActions();
  const { pickStatus, pickPerson, pickDate } = usePlanningPickers();
  const progress = progressOf(initiativeIssues(initiative.id, data.items, data.initiativeProjects, data.initiativeItems));

  return (
    <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2 lg:grid-cols-1">
      <PropRow label="Status">
        <PropAction
          onClick={(anchor) =>
            pickStatus(anchor, INITIATIVE_STATUS_OPTIONS, initiative.status, (status) =>
              void updateInitiative(initiative.id, { status: status as InitiativeStatus })
            )
          }
        >
          <InitiativeStatusIcon status={initiative.status} />
          {initiativeStatusLabel(initiative.status)}
        </PropAction>
      </PropRow>
      <PropRow label="Progress">
        <ProgressLabel progress={progress} className="h-7 text-[13px] text-fg" />
      </PropRow>
      <PropRow label="Owner">
        <PropAction
          muted={!initiative.owner_id}
          onClick={(anchor) =>
            pickPerson(anchor, "owner", initiative.owner_id, (owner_id) => void updateInitiative(initiative.id, { owner_id }))
          }
        >
          <PersonValue id={initiative.owner_id} empty="Set owner" />
        </PropAction>
      </PropRow>
      <PropRow label="Target date">
        <PropAction
          muted={!initiative.target_date}
          onClick={(anchor) =>
            pickDate(anchor, "target date", initiative.target_date, (target_date) => void updateInitiative(initiative.id, { target_date }))
          }
        >
          {initiative.target_date ? (
            <TargetLabel date={initiative.target_date} closed={initiative.status === "completed"} className="text-[13px]" />
          ) : (
            <DateValue date={null} empty="Set target date" />
          )}
        </PropAction>
      </PropRow>
      <PlanningFooter createdBy={initiative.created_by} createdAt={initiative.created_at} updatedAt={initiative.updated_at} />
    </div>
  );
}
