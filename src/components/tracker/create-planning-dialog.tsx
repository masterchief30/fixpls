"use client";

import { useEffect, useState } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { OctagonAlert, UsersRound, X } from "lucide-react";
import { NONE } from "@/lib/tracker";
import { initiativeStatusLabel, projectStatusLabel, sortProjects } from "@/lib/planning";
import type { InitiativeStatus, ProjectStatus } from "@/lib/types";
import type { TemplateDocumentDraft } from "./tracker-provider";
import { Chip } from "./create-issue-dialog";
import { INITIATIVE_STATUS_OPTIONS } from "./initiatives";
import { PickerProvider } from "./picker";
import { InitiativeStatusIcon, ProjectStatusIcon } from "./planning-icons";
import { DateValue, PersonValue, usePlanningPickers } from "./planning-ui";
import { PROJECT_STATUS_OPTIONS } from "./projects";
import { propertyOptions } from "./properties";
import { useTracker, useTrackerActions } from "./tracker-provider";

/** `initiativeId` links the new project to that initiative; `templateId` prefills it. */
export type PlanningDraft =
  | { kind: "project"; initiativeId?: string; templateId?: string }
  | { kind: "initiative" };

export function CreatePlanningDialog({
  draft,
  onClose,
  onCreated,
}: {
  /** What to create; null while the dialog is closed. */
  draft: PlanningDraft | null;
  onClose: () => void;
  onCreated: (kind: PlanningDraft["kind"], id: string) => void;
}) {
  return (
    <DialogPrimitive.Root open={!!draft} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Popup
          data-tracker-overlay
          className="fixed top-[14vh] left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-[600px] -translate-x-1/2 rounded-xl border border-line-strong bg-overlay text-fg shadow-[0_24px_80px_rgba(0,0,0,0.6)] outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98]"
        >
          <PickerProvider>{draft && <PlanningForm draft={draft} onClose={onClose} onCreated={onCreated} />}</PickerProvider>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function PlanningForm({
  draft,
  onClose,
  onCreated,
}: {
  draft: PlanningDraft;
  onClose: () => void;
  onCreated: (kind: PlanningDraft["kind"], id: string) => void;
}) {
  const data = useTracker();
  const {
    createProject,
    createInitiative,
    setInitiativeProject,
    setProjectContributors,
    addProjectDependency,
    loadProjectTemplateDocuments,
  } = useTrackerActions();
  const { openPicker, pickStatus, pickPerson, pickDate } = usePlanningPickers();
  const isProject = draft.kind === "project";
  const template =
    draft.kind === "project" && draft.templateId ? data.projectTemplates.find((t) => t.id === draft.templateId) : undefined;
  const [name, setName] = useState("");
  const [summary, setSummary] = useState(template?.summary ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [templateDocs, setTemplateDocs] = useState<TemplateDocumentDraft[]>([]);
  const [projectStatus, setProjectStatus] = useState<ProjectStatus>("on_track");
  const [initiativeStatus, setInitiativeStatus] = useState<InitiativeStatus>("planned");
  const [person, setPerson] = useState<string | null>(data.currentUser.id);
  const [contributors, setContributors] = useState<string[]>([]);
  const [blockedBy, setBlockedBy] = useState<string[]>([]);
  const [start, setStart] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const initiative = draft.kind === "project" && draft.initiativeId ? data.initiativeById.get(draft.initiativeId) : undefined;

  useEffect(() => {
    if (!template) return;
    let cancelled = false;
    void loadProjectTemplateDocuments(template.id).then((rows) => {
      if (!cancelled) setTemplateDocs(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [template, loadProjectTemplateDocuments]);

  const fillTemplate = (text: string) => text.replace(/\{\{\s*(?:project|name)\s*\}\}/gi, name.trim());

  const pickContributors = (anchor: HTMLElement) =>
    openPicker({
      anchor,
      placeholder: "Add contributors…",
      multiple: true,
      selected: contributors,
      options: propertyOptions("assignee", data).filter((o) => o.value !== NONE),
      onSelect: (id) => setContributors((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id])),
    });

  const pickBlockedBy = (anchor: HTMLElement) =>
    openPicker({
      anchor,
      placeholder: "Must complete before this project…",
      multiple: true,
      width: 320,
      selected: blockedBy,
      options: sortProjects(data.projects).map((p) => ({
        value: p.id,
        label: p.name,
        icon: <ProjectStatusIcon status={p.status} />,
      })),
      onSelect: (id) => setBlockedBy((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id])),
    });

  const submit = async () => {
    if (!name.trim() || saving) return;
    setSaving(true);
    const shared = { name: name.trim(), summary: summary.trim() || null, target_date: target };
    const docs = templateDocs.map((doc) => ({ title: fillTemplate(doc.title), content: fillTemplate(doc.content) }));
    const created = isProject
      ? await createProject(
          {
            ...shared,
            summary: shared.summary ? fillTemplate(shared.summary) : null,
            description: description.trim() ? fillTemplate(description) : null,
            status: projectStatus,
            lead_id: person,
            start_date: start,
          },
          docs
        )
      : await createInitiative({ ...shared, status: initiativeStatus, owner_id: person });
    if (created && isProject) {
      await setProjectContributors(created.id, contributors, true);
      for (const blockerId of blockedBy) {
        await addProjectDependency(blockerId, created.id);
      }
    }
    if (created && initiative) await setInitiativeProject(initiative.id, created.id, true);
    setSaving(false);
    if (!created) return;
    onClose();
    onCreated(draft.kind, created.id);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="flex items-center gap-2 px-4 pt-3.5">
        <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-fg">
          {isProject ? "New project" : "New initiative"}
          {initiative && <span className="font-normal text-fg-muted"> in {initiative.name}</span>}
        </DialogPrimitive.Title>
        <DialogPrimitive.Close
          aria-label="Close"
          className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-fg-strong/[0.05] hover:text-fg"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      </div>
      <div className="px-4 pt-2 pb-4">
        <input
          autoFocus
          value={name}
          maxLength={200}
          onChange={(event) => setName(event.target.value)}
          placeholder={isProject ? "Project name" : "Initiative name"}
          aria-label={isProject ? "Project name" : "Initiative name"}
          className="w-full bg-transparent text-[18px] font-semibold text-fg-strong outline-none placeholder:text-fg-subtle"
        />
        <input
          value={summary}
          maxLength={300}
          onChange={(event) => setSummary(event.target.value)}
          placeholder="Add a short summary…"
          aria-label="Summary"
          className="mt-2 w-full bg-transparent text-[14px] text-fg outline-none placeholder:text-fg-subtle"
        />
        {isProject && (
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Overview (Markdown)…"
            aria-label="Overview"
            rows={3}
            className="mt-2 w-full resize-y bg-transparent text-[13px] leading-relaxed text-fg outline-none placeholder:text-fg-subtle"
          />
        )}
        {template && templateDocs.length > 0 && (
          <p className="mt-1 text-[12px] text-fg-subtle">
            Starts with {templateDocs.length} document{templateDocs.length === 1 ? "" : "s"} from the “{template.name}” template.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 px-4 pb-3">
        {isProject ? (
          <Chip onClick={(el) => pickStatus(el, PROJECT_STATUS_OPTIONS, projectStatus, (s) => setProjectStatus(s as ProjectStatus))}>
            <ProjectStatusIcon status={projectStatus} />
            {projectStatusLabel(projectStatus)}
          </Chip>
        ) : (
          <Chip
            onClick={(el) => pickStatus(el, INITIATIVE_STATUS_OPTIONS, initiativeStatus, (s) => setInitiativeStatus(s as InitiativeStatus))}
          >
            <InitiativeStatusIcon status={initiativeStatus} />
            {initiativeStatusLabel(initiativeStatus)}
          </Chip>
        )}
        <Chip onClick={(el) => pickPerson(el, isProject ? "lead" : "owner", person, setPerson)}>
          {person && <span className="text-fg-subtle">{isProject ? "Lead" : "Owner"}</span>}
          <PersonValue id={person} empty={isProject ? "Lead" : "Owner"} />
        </Chip>
        {isProject && (
          <Chip onClick={pickContributors}>
            {contributors.length === 1 ? (
              <PersonValue id={contributors[0]} empty="" />
            ) : (
              <>
                <UsersRound className="size-3.5 text-fg-muted" />
                {contributors.length ? `${contributors.length} contributors` : "Contributors"}
              </>
            )}
          </Chip>
        )}
        {isProject && data.projects.length > 0 && (
          <Chip onClick={pickBlockedBy}>
            <OctagonAlert className={blockedBy.length ? "size-3.5 text-[#eb5757]" : "size-3.5 text-fg-muted"} />
            {blockedBy.length === 1
              ? `After ${data.projectById.get(blockedBy[0])?.name ?? "1 project"}`
              : blockedBy.length > 1
                ? `Blocked by ${blockedBy.length}`
                : "Blocked by"}
          </Chip>
        )}
        {isProject && (
          <Chip onClick={(el) => pickDate(el, "start date", start, setStart)}>
            <DateValue date={start} empty="Start date" />
          </Chip>
        )}
        <Chip onClick={(el) => pickDate(el, "target date", target, setTarget)}>
          <DateValue date={target} empty="Target date" />
        </Chip>
      </div>
      <div className="flex justify-end border-t border-line-strong px-4 py-3">
        <button
          type="submit"
          disabled={!name.trim() || saving}
          className="h-8 rounded-md bg-brand px-3 text-[13px] font-medium text-white hover:bg-brand-hover disabled:opacity-50"
        >
          {saving ? "Creating…" : isProject ? "Create project" : "Create initiative"}
        </button>
      </div>
    </form>
  );
}
