"use client";

import { useRef, useState } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Box, ChevronLeft, LayoutTemplate, Pencil, Plus, SquarePen, Tag, Trash2, X } from "lucide-react";
import { priorityLabel } from "@/lib/tracker";
import type { IssueTemplate } from "@/lib/types";
import { Chip } from "./create-issue-dialog";
import { Kbd, LabelDot, PriorityIcon, StatusIcon } from "./icons";
import { MarkdownField } from "./markdown-field";
import { PickerProvider, usePicker } from "./picker";
import { pickerSettings, propertyPatch, propertyValue, type PropertyKind } from "./properties";
import { toast } from "./toaster";
import { useTracker, useTrackerActions, type TemplateDraft } from "./tracker-provider";
import { useModKey } from "./use-mod-key";

type Editing = { template: IssueTemplate | null } | null;

export function TemplatesDialog({
  open,
  onOpenChange,
  onUseTemplate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUseTemplate: (template: IssueTemplate) => void;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setEditing(null);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Popup
          data-tracker-overlay
          className="fixed top-[10vh] left-1/2 z-50 flex max-h-[80vh] w-[calc(100%-1.5rem)] max-w-[680px] -translate-x-1/2 flex-col rounded-xl border border-line-strong bg-overlay text-fg shadow-[0_24px_80px_rgba(0,0,0,0.6)] outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98]"
        >
          <PickerProvider>
            {open &&
              (editing ? (
                <TemplateForm
                  key={editing.template?.id ?? "new"}
                  template={editing.template}
                  onBack={() => setEditing(null)}
                />
              ) : (
                <TemplateList
                  onNew={() => setEditing({ template: null })}
                  onEdit={(template) => setEditing({ template })}
                  onUse={(template) => {
                    onOpenChange(false);
                    onUseTemplate(template);
                  }}
                />
              ))}
          </PickerProvider>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function TemplateList({
  onNew,
  onEdit,
  onUse,
}: {
  onNew: () => void;
  onEdit: (template: IssueTemplate) => void;
  onUse: (template: IssueTemplate) => void;
}) {
  const data = useTracker();
  const { deleteTemplate } = useTrackerActions();
  return (
    <>
      <div className="flex items-center gap-2 border-b border-line-strong px-4 py-3">
        <LayoutTemplate className="size-4 text-fg-muted" />
        <DialogPrimitive.Title className="text-[13px] font-medium text-fg-strong">Issue templates</DialogPrimitive.Title>
        <div className="flex-1" />
        <button
          type="button"
          onClick={onNew}
          className="inline-flex h-7 items-center gap-1.5 rounded-md bg-brand px-2.5 text-[12.5px] font-medium text-white hover:bg-brand-hover"
        >
          <Plus className="size-3.5" /> New template
        </button>
        <DialogPrimitive.Close
          aria-label="Close"
          className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-fg-strong/[0.05] hover:text-fg"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      </div>
      <DialogPrimitive.Description className="px-4 pt-3 text-[12.5px] text-fg-muted">
        Templates prefill new issues with a title, description and properties, e.g. a bug report checklist.
      </DialogPrimitive.Description>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {data.templates.length === 0 ? (
          <p className="px-2 py-6 text-center text-[13px] text-fg-subtle">No templates yet.</p>
        ) : (
          <ul>
            {data.templates.map((template) => (
              <li key={template.id} className="group flex h-11 items-center gap-3 rounded-md px-2 hover:bg-fg-strong/[0.03]">
                <LayoutTemplate className="size-3.5 shrink-0 text-fg-muted" />
                <span className="min-w-0 flex-1 truncate">
                  <span className="text-[13px] font-medium text-fg-strong">{template.name}</span>
                  {template.title && <span className="ml-2 text-[12.5px] text-fg-subtle">{template.title}</span>}
                </span>
                {template.status && <StatusIcon name={template.status} />}
                {template.priority > 0 && <PriorityIcon value={template.priority} />}
                <button
                  type="button"
                  onClick={() => onUse(template)}
                  title="Create an issue from this template"
                  className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line-strong px-2 text-[12px] text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
                >
                  <SquarePen className="size-3.5" /> Use
                </button>
                <button
                  type="button"
                  aria-label={`Edit ${template.name}`}
                  onClick={() => onEdit(template)}
                  className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
                >
                  <Pencil className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${template.name}`}
                  onClick={async () => {
                    if (await deleteTemplate(template.id)) toast(`Deleted template “${template.name}”`);
                  }}
                  className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-[#eb5757]/15 hover:text-[#eb5757]"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function TemplateForm({ template, onBack }: { template: IssueTemplate | null; onBack: () => void }) {
  const data = useTracker();
  const { saveTemplate } = useTrackerActions();
  const { openPicker } = usePicker();
  const mod = useModKey();
  const [draft, setDraft] = useState<TemplateDraft>(() => ({
    name: template?.name ?? "",
    title: template?.title ?? "",
    description: template?.description ?? null,
    status: template?.status ?? null,
    priority: template?.priority ?? 0,
    category_id: template?.category_id ?? null,
    component_id: template?.component_id ?? null,
  }));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(0);
  const nameRef = useRef<HTMLInputElement>(null);

  const pick = (kind: Extract<PropertyKind, "status" | "priority" | "label" | "component">, anchor: HTMLElement) => {
    const settings = pickerSettings(kind, data);
    openPicker({
      ...settings,
      // A template can leave the status to the workspace default.
      options: kind === "status" ? [{ value: "", label: "Default status" }, ...settings.options] : settings.options,
      anchor,
      selected: [kind === "status" ? draft.status ?? "" : propertyValue(kind, { ...draft, status: draft.status ?? "" })],
      onSelect: (value) =>
        setDraft((d) =>
          kind === "status" ? { ...d, status: value || null } : ({ ...d, ...propertyPatch(kind, value) } as TemplateDraft)
        ),
    });
  };

  const submit = async () => {
    if (!draft.name.trim() || saving || uploading > 0) return;
    setSaving(true);
    const saved = await saveTemplate(draft, template?.id);
    setSaving(false);
    if (!saved) return;
    toast(template ? `Saved “${saved.name}”` : `Created template “${saved.name}”`);
    onBack();
  };

  const category = draft.category_id ? data.categoryById.get(draft.category_id) : undefined;
  const component = draft.component_id ? data.componentById.get(draft.component_id) : undefined;

  return (
    <form
      className="flex min-h-0 flex-col"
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
        <button
          type="button"
          onClick={onBack}
          className="-ml-1.5 inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[12.5px] text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
        >
          <ChevronLeft className="size-3.5" /> Templates
        </button>
        <span className="text-[12.5px] text-fg-subtle">›</span>
        <DialogPrimitive.Title className="text-[12.5px] font-medium text-fg">
          {template ? "Edit template" : "New template"}
        </DialogPrimitive.Title>
        <div className="flex-1" />
        <DialogPrimitive.Close
          aria-label="Close"
          className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-fg-strong/[0.05] hover:text-fg"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      </div>

      <div className="min-h-0 overflow-y-auto px-4 pt-3">
        <input
          ref={nameRef}
          autoFocus
          value={draft.name}
          onChange={(event) => setDraft((d) => ({ ...d, name: event.target.value }))}
          placeholder="Template name, e.g. Bug report"
          aria-label="Template name"
          className="h-8 w-full rounded-md border border-line-strong bg-transparent px-2.5 text-[13px] text-fg-strong outline-none placeholder:text-fg-subtle focus:border-brand/60"
        />
        <input
          value={draft.title}
          onChange={(event) => setDraft((d) => ({ ...d, title: event.target.value }))}
          placeholder="Issue title (optional)"
          aria-label="Default issue title"
          className="mt-3 w-full bg-transparent text-[18px] font-semibold text-fg-strong outline-none placeholder:text-fg-subtle"
        />
        <MarkdownField
          itemId={null}
          value={draft.description ?? ""}
          onValueChange={(description) => setDraft((d) => ({ ...d, description }))}
          onUploadingChange={setUploading}
          placeholder="Description (Markdown), e.g. steps to reproduce…"
          aria-label="Default description"
          rows={6}
          wrapperClassName="mt-2"
          className="max-h-[40vh] min-h-[120px] w-full resize-none bg-transparent text-[14px] leading-relaxed text-fg outline-none placeholder:text-fg-subtle"
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 px-4 pb-3">
        <Chip onClick={(el) => pick("status", el)}>
          {draft.status ? <StatusIcon name={draft.status} /> : <StatusIcon name="New" />}
          {draft.status ?? "Default status"}
        </Chip>
        <Chip onClick={(el) => pick("priority", el)}>
          <PriorityIcon value={draft.priority} />
          {draft.priority ? priorityLabel(draft.priority) : "Priority"}
        </Chip>
        <Chip onClick={(el) => pick("label", el)}>
          {category ? <LabelDot color={category.color ?? "#8a8f98"} /> : <Tag className="size-3.5" />}
          {category?.name ?? "Label"}
        </Chip>
        <Chip onClick={(el) => pick("component", el)}>
          <Box className="size-3.5" />
          {component?.name ?? "Component"}
        </Chip>
      </div>

      <div className="flex items-center gap-3 border-t border-line-strong px-4 py-3">
        <div className="flex-1" />
        {uploading > 0 && <span className="text-[11.5px] text-fg-muted">Uploading {uploading}…</span>}
        <span className="hidden items-center gap-1 text-[11.5px] text-fg-subtle sm:flex" suppressHydrationWarning>
          <Kbd>{mod}</Kbd>
          <Kbd>Enter</Kbd>
        </span>
        <button
          type="button"
          onClick={onBack}
          className="h-8 rounded-md px-3 text-[13px] text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!draft.name.trim() || saving || uploading > 0}
          className="h-8 rounded-md bg-brand px-3 text-[13px] font-medium text-white hover:bg-brand-hover disabled:opacity-50"
        >
          {saving ? "Saving…" : template ? "Save template" : "Create template"}
        </button>
      </div>
    </form>
  );
}
