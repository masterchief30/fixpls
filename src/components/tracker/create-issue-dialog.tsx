"use client";

import { useRef, useState, type ReactNode } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Box, Building2, CalendarDays, LayoutTemplate, ListTree, Paperclip, Radio, Tag, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDue, isDoneStatus, issueKey, priorityLabel, reporterForNew } from "@/lib/tracker";
import type { IssueTemplate, Item } from "@/lib/types";
import { dueTone } from "./due-date";
import { Avatar, Kbd, LabelDot, PriorityIcon, StatusIcon, UnassignedIcon } from "./icons";
import { MarkdownField, type MarkdownFieldControls } from "./markdown-field";
import { PickerProvider, usePicker } from "./picker";
import { ProjectIcon, ProjectStatusIcon } from "./planning-icons";
import { pickerSettings, propertyPatch, propertyValue, type PropertyKind } from "./properties";
import { toast } from "./toaster";
import { useTracker, useTrackerActions, type IssueDraft, type TrackerData } from "./tracker-provider";
import { useModKey } from "./use-mod-key";

export type DraftPreset = Partial<
  Pick<
    IssueDraft,
    "status" | "priority" | "assignee_id" | "category_id" | "component_id" | "owner_company_id" | "parent_id" | "due_date" | "project_id"
  >
> & { templateId?: string };

/** Fills the draft with whatever the template sets; fields it leaves empty keep their value. */
export function applyTemplate<T extends Pick<IssueDraft, "title" | "description" | "status" | "priority" | "category_id" | "component_id">>(
  draft: T,
  template: IssueTemplate,
  data: TrackerData
): T {
  return {
    ...draft,
    title: template.title || draft.title,
    description: template.description ?? draft.description,
    status: template.status && data.statusNames.includes(template.status) ? template.status : draft.status,
    priority: template.priority || draft.priority,
    category_id: template.category_id ?? draft.category_id,
    component_id: template.component_id ?? draft.component_id,
  };
}

interface CreateIssueDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preset: DraftPreset;
  onCreated: (issue: Item) => void;
  onView: (issue: Item) => void;
}

function defaultOwner(data: TrackerData) {
  const byName = (name: string) => data.companies.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
  return (byName(data.workspace.name) ?? byName("fundflow") ?? data.companies[0])?.id ?? null;
}

function initialDraft(data: TrackerData, preset: DraftPreset): IssueDraft {
  const template = preset.templateId ? data.templates.find((t) => t.id === preset.templateId) : undefined;
  const draft = blankDraft(data, preset);
  return template ? applyTemplate(draft, template, data) : draft;
}

function reporterFrom(data: TrackerData, source: string) {
  const { id, email } = data.currentUser;
  return reporterForNew({ reporter_source: source }, data.profilesById.get(id) ?? (email ? { full_name: null, email } : null));
}

function blankDraft(data: TrackerData, preset: DraftPreset): IssueDraft {
  const me = data.members.find((m) => m.user_id === data.currentUser.id);
  return {
    title: "",
    description: null,
    status: preset.status ?? data.statusNames.find((s) => !isDoneStatus(s)) ?? data.statusNames[0] ?? "New",
    priority: preset.priority ?? 0,
    assignee_id: preset.assignee_id !== undefined ? preset.assignee_id : me ? me.user_id : null,
    category_id: preset.category_id ?? null,
    component_id: preset.component_id ?? null,
    owner_company_id: preset.owner_company_id ?? defaultOwner(data),
    ...reporterFrom(data, "Internal"),
    parent_id: preset.parent_id ?? null,
    due_date: preset.due_date ?? null,
    project_id: preset.project_id ?? null,
  };
}

export function CreateIssueDialog({ open, onOpenChange, preset, onCreated, onView }: CreateIssueDialogProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Popup
          data-tracker-overlay
          className="fixed top-[10vh] left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-[680px] -translate-x-1/2 rounded-xl border border-line-strong bg-overlay text-fg shadow-[0_24px_80px_rgba(0,0,0,0.6)] outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98]"
        >
          <PickerProvider>
            {open && (
              <CreateIssueForm preset={preset} onClose={() => onOpenChange(false)} onCreated={onCreated} onView={onView} />
            )}
          </PickerProvider>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function CreateIssueForm({
  preset,
  onClose,
  onCreated,
  onView,
}: {
  preset: DraftPreset;
  onClose: () => void;
  onCreated: (issue: Item) => void;
  onView: (issue: Item) => void;
}) {
  const data = useTracker();
  const { createIssue } = useTrackerActions();
  const { openPicker } = usePicker();
  const mod = useModKey();
  const [draft, setDraft] = useState<IssueDraft>(() => initialDraft(data, preset));
  const [templateId, setTemplateId] = useState<string | null>(preset.templateId ?? null);
  const [createMore, setCreateMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(0);
  const titleRef = useRef<HTMLInputElement>(null);
  const descriptionControls = useRef<MarkdownFieldControls>(null);
  const template = templateId ? data.templates.find((t) => t.id === templateId) : undefined;

  const pick = (kind: PropertyKind, anchor: HTMLElement) => {
    openPicker({
      ...pickerSettings(kind, data),
      anchor,
      selected: [propertyValue(kind, draft)],
      onSelect: (value) =>
        setDraft((d) => ({ ...d, ...(kind === "source" ? reporterFrom(data, value) : propertyPatch(kind, value)) }) as IssueDraft),
    });
  };

  const pickTemplate = (anchor: HTMLElement) => {
    openPicker({
      anchor,
      placeholder: "Use template…",
      selected: templateId ? [templateId] : [],
      options: data.templates.map((t) => ({
        value: t.id,
        label: t.name,
        detail: t.title || undefined,
        icon: <LayoutTemplate className="size-3.5 text-fg-muted" />,
      })),
      onSelect: (id) => {
        const next = data.templates.find((t) => t.id === id);
        if (!next) return;
        setTemplateId(id);
        setDraft((d) => applyTemplate(d, next, data));
      },
    });
  };

  const submit = async () => {
    if (!draft.title.trim() || saving || uploading > 0) return;
    setSaving(true);
    const created = await createIssue(draft);
    setSaving(false);
    if (!created) return;
    onCreated(created);
    toast(`${data.prefix}-${created.item_number} created`, {
      description: created.title,
      action: { label: "View", onClick: () => onView(created) },
    });
    if (createMore) {
      setDraft((d) => ({ ...d, title: template?.title ?? "", description: template?.description ?? null }));
      titleRef.current?.focus();
    } else {
      onClose();
    }
  };

  const category = draft.category_id ? data.categoryById.get(draft.category_id) : undefined;
  const component = draft.component_id ? data.componentById.get(draft.component_id) : undefined;
  const owner = draft.owner_company_id ? data.companyById.get(draft.owner_company_id) : undefined;
  const project = draft.project_id ? data.projectById.get(draft.project_id) : undefined;
  const parent = draft.parent_id ? data.itemById.get(draft.parent_id) : undefined;
  const assigneeName = draft.assignee_id ? data.personLabel(draft.assignee_id) : null;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void submit();
        }
      }}
    >
      <div className="flex items-center gap-2 px-4 pt-3.5">
        <span className="inline-flex h-6 items-center gap-1.5 rounded-md border border-line-strong px-2 text-[12px] font-medium text-fg-muted">
          {data.prefix}
        </span>
        <span className="text-[12.5px] text-fg-subtle">›</span>
        {parent && (
          <>
            <span className="max-w-48 truncate text-[12.5px] text-fg-muted" title={parent.title}>
              {issueKey(data.prefix, parent)}
            </span>
            <span className="text-[12.5px] text-fg-subtle">›</span>
          </>
        )}
        <DialogPrimitive.Title className="text-[12.5px] font-medium text-fg">
          {parent ? "New sub-issue" : "New issue"}
        </DialogPrimitive.Title>
        <div className="flex-1" />
        {data.templates.length > 0 && (
          <Chip onClick={pickTemplate}>
            <LayoutTemplate className="size-3.5" />
            {template?.name ?? "Template"}
          </Chip>
        )}
        <DialogPrimitive.Close
          aria-label="Close"
          className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-fg-strong/[0.05] hover:text-fg"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      </div>

      <div className="px-4 pt-3">
        <input
          ref={titleRef}
          autoFocus
          value={draft.title}
          onChange={(event) => setDraft((d) => ({ ...d, title: event.target.value }))}
          placeholder="Issue title"
          aria-label="Issue title"
          className="w-full bg-transparent text-[18px] font-semibold text-fg-strong outline-none placeholder:text-fg-subtle"
        />
        <MarkdownField
          controlsRef={descriptionControls}
          itemId={null}
          value={draft.description ?? ""}
          onValueChange={(description) => setDraft((d) => ({ ...d, description }))}
          onUploadingChange={setUploading}
          placeholder="Add description… (Markdown, @mentions, paste or drop files)"
          aria-label="Description"
          rows={4}
          wrapperClassName="mt-2"
          className="max-h-[40vh] min-h-[88px] w-full resize-none bg-transparent text-[14px] leading-relaxed text-fg outline-none placeholder:text-fg-subtle"
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 px-4 pb-3">
        <Chip onClick={(el) => pick("status", el)}>
          <StatusIcon name={draft.status} />
          {draft.status}
        </Chip>
        <Chip onClick={(el) => pick("priority", el)}>
          <PriorityIcon value={draft.priority} />
          {draft.priority ? priorityLabel(draft.priority) : "Priority"}
        </Chip>
        <Chip onClick={(el) => pick("assignee", el)}>
          {draft.assignee_id ? (
            <Avatar name={assigneeName!} seed={draft.assignee_id} size={16} />
          ) : (
            <UnassignedIcon size={16} />
          )}
          {assigneeName ?? "Assignee"}
        </Chip>
        <Chip onClick={(el) => pick("label", el)}>
          {category ? <LabelDot color={category.color ?? "#8a8f98"} /> : <Tag className="size-3.5" />}
          {category?.name ?? "Label"}
        </Chip>
        <Chip onClick={(el) => pick("component", el)}>
          <Box className="size-3.5" />
          {component?.name ?? "Component"}
        </Chip>
        <Chip onClick={(el) => pick("project", el)}>
          {project ? <ProjectStatusIcon status={project.status} /> : <ProjectIcon />}
          {project ? <span className="truncate">{project.name}</span> : "Project"}
        </Chip>
        <Chip onClick={(el) => pick("owner", el)}>
          <Building2 className="size-3.5" />
          {owner?.name ?? "Owner"}
        </Chip>
        <Chip onClick={(el) => pick("due", el)}>
          <CalendarDays className={cn("size-3.5", draft.due_date && dueTone({ due_date: draft.due_date, status: draft.status }))} />
          {draft.due_date ? formatDue(draft.due_date) : "Due date"}
        </Chip>
        <Chip onClick={(el) => pick("parent", el)}>
          {parent ? <StatusIcon name={parent.status} /> : <ListTree className="size-3.5" />}
          {parent ? (
            <span className="truncate">
              {issueKey(data.prefix, parent)} <span className="text-fg-subtle">{parent.title}</span>
            </span>
          ) : (
            "Parent"
          )}
        </Chip>
        <Chip onClick={(el) => pick("source", el)}>
          <Radio className="size-3.5" />
          {draft.reporter_source ?? "Source"}
        </Chip>
      </div>

      <div className="flex items-center gap-3 border-t border-line-strong px-4 py-3">
        <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-fg-muted select-none">
          <button
            type="button"
            role="switch"
            aria-checked={createMore}
            onClick={() => setCreateMore((v) => !v)}
            className={cn("relative h-4 w-7 rounded-full transition-colors", createMore ? "bg-brand" : "bg-line-strong")}
          >
            <span
              className={cn(
                "absolute top-0.5 left-0.5 size-3 rounded-full bg-white transition-transform",
                createMore && "translate-x-3"
              )}
            />
          </button>
          Create more
        </label>
        <button
          type="button"
          aria-label="Attach files"
          title="Attach files"
          onClick={() => descriptionControls.current?.pickFiles()}
          className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
        >
          <Paperclip className="size-3.5" />
        </button>
        <div className="flex-1" />
        {uploading > 0 && <span className="text-[11.5px] text-fg-muted">Uploading {uploading}…</span>}
        <span className="hidden items-center gap-1 text-[11.5px] text-fg-subtle sm:flex" suppressHydrationWarning>
          <Kbd>{mod}</Kbd>
          <Kbd>Enter</Kbd>
        </span>
        <button
          type="submit"
          disabled={!draft.title.trim() || saving || uploading > 0}
          className="h-8 rounded-md bg-brand px-3 text-[13px] font-medium text-white hover:bg-brand-hover disabled:opacity-50"
        >
          {saving ? "Creating…" : "Create issue"}
        </button>
      </div>
    </form>
  );
}

export function Chip({ onClick, children }: { onClick: (anchor: HTMLElement) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={(event) => onClick(event.currentTarget)}
      className="inline-flex h-7 max-w-56 items-center gap-1.5 truncate rounded-md border border-line-strong px-2 text-[12.5px] text-fg-muted hover:bg-fg-strong/[0.04] hover:text-fg focus-visible:ring-1 focus-visible:ring-brand focus-visible:outline-none"
    >
      {children}
    </button>
  );
}
