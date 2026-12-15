"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { format, formatDistanceToNowStrict } from "date-fns";
import {
  ArrowUp,
  Box,
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  GitBranch,
  Link2,
  ListPlus,
  ListTree,
  MoreHorizontal,
  Copy,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { ActivityLog, Comment, Item } from "@/lib/types";
import { branchName, dueState, formatDue, isDoneStatus, issueKey, priorityLabel, relativeDue } from "@/lib/tracker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DueLabel, dueTitle, dueTone } from "./due-date";
import { Avatar, LabelDot, PriorityIcon, ProgressRing, StatusIcon, UnassignedIcon } from "./icons";
import { Markdown, toggleTaskLine } from "./markdown";
import { handleMarkdownKeyDown, handleMarkdownPaste } from "./markdown-editing";
import { usePicker } from "./picker";
import { useApplyUpdates, usePropertyPicker, type PropertyKind } from "./properties";
import { toast } from "./toaster";
import { useTracker, useTrackerActions } from "./tracker-provider";
import { useModKey } from "./use-mod-key";

interface IssueViewProps {
  issue: Item;
  position: { index: number; total: number } | null;
  onClose: () => void;
  onStep: (direction: 1 | -1) => void;
  onDelete: () => void;
  onOpenIssue: (issue: Item) => void;
  onCreateSubIssue: () => void;
}

function useAutosize(ref: React.RefObject<HTMLTextAreaElement | null>, value: string | null) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [ref, value]);
}

export function IssueView({ issue, position, onClose, onStep, onDelete, onOpenIssue, onCreateSubIssue }: IssueViewProps) {
  const data = useTracker();
  const { updateIssue } = useTrackerActions();
  const key = issueKey(data.prefix, issue);
  const parent = issue.parent_id ? data.itemById.get(issue.parent_id) ?? null : null;

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`Copied ${label}`);
    } catch {
      toast.error("Couldn't copy to clipboard");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3 sm:px-4">
        <button
          type="button"
          onClick={onClose}
          className="truncate text-[13px] text-fg-muted hover:text-fg"
          title="Back to issues (Esc)"
        >
          {data.workspace.name}
        </button>
        <span className="text-fg-subtle">›</span>
        {parent && (
          <>
            <button
              type="button"
              onClick={() => onOpenIssue(parent)}
              title={parent.title}
              className="shrink-0 text-[13px] text-fg-muted hover:text-fg"
            >
              {issueKey(data.prefix, parent)}
            </button>
            <span className="text-fg-subtle">›</span>
          </>
        )}
        <span className="shrink-0 text-[13px] font-medium text-fg-strong">{key}</span>
        <div className="flex-1" />
        {position && (
          <div className="flex items-center gap-1">
            <span className="hidden text-[12px] text-fg-subtle tabular-nums sm:inline">
              {position.index + 1} / {position.total}
            </span>
            <IconButton label="Previous issue (K)" onClick={() => onStep(-1)} disabled={position.index <= 0}>
              <ChevronUp className="size-4" />
            </IconButton>
            <IconButton label="Next issue (J)" onClick={() => onStep(1)} disabled={position.index >= position.total - 1}>
              <ChevronDown className="size-4" />
            </IconButton>
          </div>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Issue actions"
            className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-white/[0.05] hover:text-fg data-popup-open:bg-white/[0.06]"
          >
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 bg-overlay ring-line-strong">
            <DropdownMenuItem className="gap-2 text-[13px]" onClick={() => copy(key, key)}>
              <Copy className="size-3.5" /> Copy ID
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2 text-[13px]"
              onClick={() => copy(`${window.location.origin}${window.location.pathname}?issue=${issue.item_number}`, "link")}
            >
              <Link2 className="size-3.5" /> Copy link
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2 text-[13px]" onClick={() => copy(`${key} ${issue.title}`, "ID and title")}>
              <Copy className="size-3.5" /> Copy ID and title
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2 text-[13px]" onClick={() => copy(branchName(data.prefix, issue), "branch name")}>
              <GitBranch className="size-3.5" /> Copy git branch name
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2 text-[13px]" onClick={onCreateSubIssue}>
              <Plus className="size-3.5" /> Add sub-issue
            </DropdownMenuItem>
            {data.isAdmin && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" className="gap-2 text-[13px]" onClick={onDelete}>
                  <Trash2 className="size-3.5" /> Delete issue
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <IconButton label="Close (Esc)" onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[760px] px-4 pt-6 pb-10 sm:px-8 lg:pt-10">
            {parent && (
              <button
                type="button"
                onClick={() => onOpenIssue(parent)}
                className="-ml-1 mb-2 inline-flex max-w-full items-center gap-1.5 rounded-md px-1 py-0.5 text-[12.5px] text-fg-muted hover:bg-white/[0.04] hover:text-fg"
              >
                <span className="text-fg-subtle">Sub-issue of</span>
                <StatusIcon name={parent.status} size={12} />
                <span className="shrink-0">{issueKey(data.prefix, parent)}</span>
                <span className="truncate text-fg">{parent.title}</span>
              </button>
            )}
            <EditableTitle issue={issue} onSave={(title) => updateIssue(issue.id, { title })} />
            <DescriptionEditor
              issue={issue}
              onOpenIssue={onOpenIssue}
              onSave={(description) => updateIssue(issue.id, { description: description || null })}
            />
            <SubIssues issue={issue} onOpenIssue={onOpenIssue} onCreateSubIssue={onCreateSubIssue} />
            <div className="mt-6 rounded-lg border border-line px-3 py-2 lg:hidden">
              <PropertiesPanel issue={issue} onOpenIssue={onOpenIssue} />
            </div>
            <ActivityFeed issue={issue} onOpenIssue={onOpenIssue} />
          </div>
        </main>
        <aside className="hidden w-[300px] shrink-0 overflow-y-auto border-l border-line px-4 py-4 lg:block">
          <PropertiesPanel issue={issue} onOpenIssue={onOpenIssue} />
        </aside>
      </div>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  buttonRef,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  buttonRef?: React.Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-white/[0.05] hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

function EditableTitle({ issue, onSave }: { issue: Item; onSave: (title: string) => void }) {
  const [value, setValue] = useState(issue.title);
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutosize(ref, value);

  const commit = () => {
    const next = value.replace(/\s+/g, " ").trim();
    if (!next) {
      setValue(issue.title);
      return;
    }
    if (next !== issue.title) onSave(next);
  };

  return (
    <textarea
      ref={ref}
      value={value}
      rows={1}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === "Escape") {
          setValue(issue.title);
          requestAnimationFrame(() => ref.current?.blur());
        }
      }}
      aria-label="Issue title"
      placeholder="Issue title"
      className="w-full resize-none overflow-hidden bg-transparent text-[22px] leading-snug font-semibold text-fg-strong outline-none placeholder:text-fg-subtle sm:text-2xl"
    />
  );
}

/** Shows the description as Markdown; clicking it switches to a Markdown textarea. */
function DescriptionEditor({
  issue,
  onSave,
  onOpenIssue,
}: {
  issue: Item;
  onSave: (description: string) => void;
  onOpenIssue: (issue: Item) => void;
}) {
  const { prefix } = useTracker();
  const source = issue.description ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;
  const ref = useRef<HTMLTextAreaElement>(null);
  const mod = useModKey();
  useAutosize(ref, draft);

  useEffect(() => {
    const el = ref.current;
    if (!editing || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  const commit = () => {
    if (draft === null) return;
    const next = draft.trim();
    if (next !== source.trim()) onSave(next);
    setDraft(null);
  };

  if (editing) {
    return (
      <div className="mt-3">
        <textarea
          ref={ref}
          value={draft}
          rows={3}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onPaste={handleMarkdownPaste}
          onKeyDown={(event) => {
            if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) {
              event.preventDefault();
              event.currentTarget.blur();
              return;
            }
            handleMarkdownKeyDown(event);
          }}
          aria-label="Description"
          placeholder="Add description…"
          className="min-h-[90px] w-full resize-none overflow-hidden bg-transparent font-[inherit] text-[15px] leading-[1.65] text-fg outline-none placeholder:text-fg-subtle"
        />
        <p className="mt-1 text-[11.5px] text-fg-subtle" suppressHydrationWarning>
          Markdown · <span className="text-fg-muted">- [ ]</span> checklist ·{" "}
          <span className="text-fg-muted">{prefix}-12</span> links an issue · {mod} B bold · Esc to finish
        </p>
      </div>
    );
  }

  return (
    <div
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a, button")) return;
        if (window.getSelection()?.toString()) return;
        setDraft(source);
      }}
      className="group/description relative mt-3 min-h-[60px] cursor-text"
    >
      {source.trim() ? (
        <Markdown
          source={source}
          onOpenIssue={onOpenIssue}
          onToggleTask={(line) => onSave(toggleTaskLine(source, line))}
          className="text-[15px] leading-[1.65]"
        />
      ) : (
        <p className="text-[15px] leading-[1.65] text-fg-subtle">Add description…</p>
      )}
      <button
        type="button"
        onClick={() => setDraft(source)}
        className="absolute -top-1 right-0 flex h-6 items-center gap-1 rounded-md border border-line-strong bg-panel px-1.5 text-[11.5px] text-fg-muted opacity-0 group-hover/description:opacity-100 hover:text-fg focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-brand focus-visible:outline-none pointer-coarse:hidden"
      >
        <Pencil className="size-3" /> Edit
      </button>
    </div>
  );
}

function SubIssues({
  issue,
  onOpenIssue,
  onCreateSubIssue,
}: {
  issue: Item;
  onOpenIssue: (issue: Item) => void;
  onCreateSubIssue: () => void;
}) {
  const data = useTracker();
  const applyUpdates = useApplyUpdates();
  const { openPicker } = usePicker();
  const [collapsed, setCollapsed] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const latestItems = useRef(data.itemById);
  useEffect(() => {
    latestItems.current = data.itemById;
  }, [data.itemById]);
  const children = data.childrenById.get(issue.id) ?? [];
  const done = children.filter((child) => isDoneStatus(child.status)).length;

  const addExisting = (anchor: HTMLElement) => {
    // Ancestors can't become sub-issues: that would make a loop.
    const blocked = new Set<string>([issue.id]);
    for (let id = issue.parent_id; id && !blocked.has(id); id = data.itemById.get(id)?.parent_id ?? null) blocked.add(id);
    openPicker({
      anchor,
      placeholder: "Add sub-issues…",
      multiple: true,
      shortcuts: false,
      width: 380,
      selected: children.map((child) => child.id),
      options: data.items
        .filter((item) => !blocked.has(item.id))
        .sort((a, b) => b.item_number - a.item_number)
        .map((item) => {
          const key = issueKey(data.prefix, item);
          return { value: item.id, label: item.title, detail: key, keywords: `${key} ${item.item_number}`, icon: <StatusIcon name={item.status} /> };
        }),
      onSelect: (id) => {
        const child = latestItems.current.get(id);
        if (!child) return;
        void applyUpdates([{ id, patch: { parent_id: child.parent_id === issue.id ? null : issue.id } }]);
      },
    });
  };

  const actions = (
    <div className="flex items-center gap-0.5">
      <IconButton label="Add existing issues" onClick={() => addRef.current && addExisting(addRef.current)} buttonRef={addRef}>
        <ListPlus className="size-4" />
      </IconButton>
      <IconButton label="Create sub-issue" onClick={onCreateSubIssue}>
        <Plus className="size-4" />
      </IconButton>
    </div>
  );

  if (children.length === 0) {
    return (
      <div className="mt-5 flex items-center gap-1">
        <button
          type="button"
          onClick={onCreateSubIssue}
          className="-ml-2 inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-fg-muted hover:bg-white/[0.05] hover:text-fg"
        >
          <Plus className="size-3.5" /> Add sub-issues
        </button>
        <button
          ref={addRef}
          type="button"
          onClick={(event) => addExisting(event.currentTarget)}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-fg-subtle hover:bg-white/[0.05] hover:text-fg"
        >
          <ListPlus className="size-3.5" /> Add existing
        </button>
      </div>
    );
  }

  return (
    <section className="mt-8">
      <div className="mb-1.5 flex h-8 items-center gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          className="-ml-1.5 flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[13px] font-medium text-fg-strong hover:bg-white/[0.04]"
        >
          <ChevronRight className={cn("size-3.5 text-fg-subtle transition-transform", !collapsed && "rotate-90")} />
          Sub-issues
        </button>
        <span className="flex items-center gap-1.5 text-[12px] text-fg-subtle tabular-nums">
          <ProgressRing value={done / children.length} />
          {done}/{children.length}
        </span>
        <div className="flex-1" />
        {actions}
      </div>
      {!collapsed && (
        <ul className="overflow-hidden rounded-lg border border-line">
          {children.map((child) => (
            <SubIssueRow key={child.id} issue={child} onOpen={() => onOpenIssue(child)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function SubIssueRow({ issue, onOpen }: { issue: Item; onOpen: () => void }) {
  const data = useTracker();
  const openProperty = usePropertyPicker();
  const assignee = issue.assignee_id ? data.personLabel(issue.assignee_id) : null;
  return (
    <li className="group flex h-9 items-center gap-2 border-b border-line px-2 last:border-b-0 hover:bg-white/[0.025]">
      <button
        type="button"
        aria-label={`Change status (${issue.status})`}
        onClick={(event) => openProperty("status", [issue], event.currentTarget)}
        className="flex size-6 shrink-0 items-center justify-center rounded hover:bg-white/[0.06]"
      >
        <StatusIcon name={issue.status} />
      </button>
      <button type="button" onClick={onOpen} className="flex h-full min-w-0 flex-1 items-center gap-2.5 text-left">
        <span className="w-[52px] shrink-0 text-[12.5px] text-fg-subtle tabular-nums">{issueKey(data.prefix, issue)}</span>
        <span className={cn("min-w-0 flex-1 truncate text-[13px]", isDoneStatus(issue.status) ? "text-fg-muted" : "text-fg-strong")}>
          {issue.title}
        </span>
        {issue.due_date && <DueLabel issue={issue} className="text-[12px]" />}
        {(issue.priority ?? 0) > 0 && <PriorityIcon value={issue.priority} />}
        {assignee ? (
          <Avatar name={assignee} seed={issue.assignee_id!} size={18} />
        ) : (
          <UnassignedIcon size={18} className="opacity-0 group-hover:opacity-100" />
        )}
      </button>
    </li>
  );
}

function PropRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center gap-2">
      <span className="w-[88px] shrink-0 text-[12.5px] text-fg-subtle">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function PropButton({ kind, issue, children }: { kind: PropertyKind; issue: Item; children: ReactNode }) {
  const openProperty = usePropertyPicker();
  return (
    <button
      type="button"
      data-detail-prop={kind}
      onClick={(event) => openProperty(kind, [issue], event.currentTarget)}
      className="-ml-1.5 flex h-7 max-w-full items-center gap-2 rounded-md px-1.5 text-[13px] text-fg hover:bg-white/[0.05] focus-visible:ring-1 focus-visible:ring-brand focus-visible:outline-none"
    >
      {children}
    </button>
  );
}

function PropertiesPanel({ issue, onOpenIssue }: { issue: Item; onOpenIssue: (issue: Item) => void }) {
  const data = useTracker();
  const { updateIssue } = useTrackerActions();
  const category = issue.category_id ? data.categoryById.get(issue.category_id) : undefined;
  const component = issue.component_id ? data.componentById.get(issue.component_id) : undefined;
  const owner = issue.owner_company_id ? data.companyById.get(issue.owner_company_id) : undefined;
  const parent = issue.parent_id ? data.itemById.get(issue.parent_id) : undefined;
  const assigneeName = issue.assignee_id ? data.personLabel(issue.assignee_id) : null;
  const priority = issue.priority ?? 0;
  const due = dueState(issue);

  return (
    <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2 lg:grid-cols-1">
      <PropRow label="Status">
        <PropButton kind="status" issue={issue}>
          <StatusIcon name={issue.status} />
          <span className="truncate">{issue.status}</span>
        </PropButton>
      </PropRow>
      <PropRow label="Priority">
        <PropButton kind="priority" issue={issue}>
          <PriorityIcon value={priority} />
          <span className={cn("truncate", priority === 0 && "text-fg-muted")}>{priorityLabel(priority)}</span>
        </PropButton>
      </PropRow>
      <PropRow label="Assignee">
        <PropButton kind="assignee" issue={issue}>
          {issue.assignee_id ? (
            <Avatar name={assigneeName!} seed={issue.assignee_id} size={18} />
          ) : (
            <UnassignedIcon size={18} />
          )}
          <span className={cn("truncate", !assigneeName && "text-fg-muted")}>{assigneeName ?? "Assign"}</span>
        </PropButton>
      </PropRow>
      <PropRow label="Due date">
        <PropButton kind="due" issue={issue}>
          <CalendarDays className={cn("size-3.5 shrink-0", issue.due_date ? dueTone(issue) : "text-fg-muted")} />
          {issue.due_date ? (
            <span className="flex min-w-0 items-baseline gap-1.5" title={dueTitle(issue)} suppressHydrationWarning>
              <span className={cn("truncate", due === "overdue" || due === "soon" ? dueTone(issue) : "text-fg")} suppressHydrationWarning>
                {formatDue(issue.due_date)}
              </span>
              <span className="shrink-0 text-[12px] text-fg-subtle" suppressHydrationWarning>
                {relativeDue(issue.due_date)}
              </span>
            </span>
          ) : (
            <span className="truncate text-fg-muted">Set due date</span>
          )}
        </PropButton>
      </PropRow>
      <PropRow label="Label">
        <PropButton kind="label" issue={issue}>
          {category ? <LabelDot color={category.color ?? "#8a8f98"} /> : null}
          <span className={cn("truncate", !category && "text-fg-muted")}>{category?.name ?? "Add label"}</span>
        </PropButton>
      </PropRow>
      <PropRow label="Component">
        <PropButton kind="component" issue={issue}>
          <Box className="size-3.5 shrink-0 text-fg-muted" />
          <span className={cn("truncate", !component && "text-fg-muted")}>{component?.name ?? "Add component"}</span>
        </PropButton>
      </PropRow>
      <PropRow label="Owner">
        <PropButton kind="owner" issue={issue}>
          <Building2 className="size-3.5 shrink-0 text-fg-muted" />
          <span className={cn("truncate", !owner && "text-fg-muted")}>{owner?.name ?? "Set owner"}</span>
        </PropButton>
      </PropRow>
      <PropRow label="Parent">
        <div className="flex min-w-0 items-center">
          <PropButton kind="parent" issue={issue}>
            {parent ? (
              <>
                <StatusIcon name={parent.status} />
                <span className="shrink-0 text-fg-muted">{issueKey(data.prefix, parent)}</span>
                <span className="truncate">{parent.title}</span>
              </>
            ) : (
              <>
                <ListTree className="size-3.5 shrink-0 text-fg-muted" />
                <span className="truncate text-fg-muted">Set parent</span>
              </>
            )}
          </PropButton>
          {parent && (
            <button
              type="button"
              aria-label={`Open ${issueKey(data.prefix, parent)}`}
              title="Open parent"
              onClick={() => onOpenIssue(parent)}
              className="ml-0.5 flex size-6 shrink-0 items-center justify-center rounded text-fg-subtle hover:bg-white/[0.05] hover:text-fg"
            >
              <ChevronRight className="size-3.5" />
            </button>
          )}
        </div>
      </PropRow>

      <div className="col-span-full mt-4 mb-1 border-t border-line pt-4 text-[12px] font-medium text-fg-subtle">Reporter</div>
      <PropRow label="Name">
        <GhostInput
          key={`name-${issue.id}-${issue.reporter_name ?? ""}`}
          initial={issue.reporter_name ?? ""}
          placeholder="Add name"
          onCommit={(value) => updateIssue(issue.id, { reporter_name: value || null })}
        />
      </PropRow>
      <PropRow label="Email">
        <GhostInput
          key={`email-${issue.id}-${issue.reporter_email ?? ""}`}
          initial={issue.reporter_email ?? ""}
          placeholder="Add email"
          type="email"
          onCommit={(value) => updateIssue(issue.id, { reporter_email: value.toLowerCase() || null })}
        />
      </PropRow>
      <PropRow label="Source">
        <PropButton kind="source" issue={issue}>
          <span className={cn("truncate", !issue.reporter_source && "text-fg-muted")}>
            {issue.reporter_source ?? "Set source"}
          </span>
        </PropButton>
      </PropRow>

      <div className="col-span-full mt-4 space-y-1.5 border-t border-line pt-4 text-[12px] text-fg-subtle">
        <p suppressHydrationWarning>
          Created by <span className="text-fg-muted">{data.personLabel(issue.created_by)}</span> ·{" "}
          {format(new Date(issue.created_at), "MMM d, yyyy HH:mm")}
        </p>
        <p suppressHydrationWarning>Updated {format(new Date(issue.updated_at), "MMM d, yyyy HH:mm")}</p>
      </div>
    </div>
  );
}

function GhostInput({
  initial,
  placeholder,
  type = "text",
  onCommit,
}: {
  initial: string;
  placeholder: string;
  type?: string;
  onCommit: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <input
      type={type}
      value={value}
      placeholder={placeholder}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => value.trim() !== initial && onCommit(value.trim())}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setValue(initial);
          event.currentTarget.blur();
        }
      }}
      className="-ml-1.5 h-7 w-full rounded-md bg-transparent px-1.5 text-[13px] text-fg outline-none placeholder:text-fg-muted hover:bg-white/[0.04] focus:bg-white/[0.05]"
    />
  );
}

type FeedEntry = { kind: "comment"; data: Comment } | { kind: "activity"; data: ActivityLog };

function describeActivity(entry: ActivityLog): ReactNode {
  const from = entry.from_value || "None";
  const to = entry.to_value || "None";
  const strong = (text: string) => <span className="text-fg-muted">{text}</span>;
  switch (entry.action_type) {
    case "created":
      return "created the issue";
    case "status_change":
      return <>changed status from {strong(from)} to {strong(to)}</>;
    case "priority_change":
      return <>set priority to {strong(to)}</>;
    case "assignee_change":
      return entry.to_value && entry.to_value !== "Unassigned" ? <>assigned to {strong(to)}</> : "removed the assignee";
    case "category_change":
      return <>changed label from {strong(from)} to {strong(to)}</>;
    case "component_change":
      return <>changed component from {strong(from)} to {strong(to)}</>;
    case "owner_company_change":
      return <>changed owner from {strong(from)} to {strong(to)}</>;
    case "title_change":
      return <>changed the title to {strong(to)}</>;
    case "description_change":
      return "updated the description";
    case "reporter_update":
      return "updated the reporter details";
    case "parent_change":
      if (!entry.to_value) return "removed the parent issue";
      return entry.from_value ? (
        <>
          moved from {strong(entry.from_value)} to {strong(entry.to_value)}
        </>
      ) : (
        <>made this a sub-issue of {strong(entry.to_value)}</>
      );
    case "due_date_change":
      return entry.to_value ? <>set the due date to {strong(formatDue(entry.to_value))}</> : "removed the due date";
    default:
      return "updated the issue";
  }
}

function ActivityIcon({ entry }: { entry: ActivityLog }) {
  if (entry.action_type === "status_change" && entry.to_value) return <StatusIcon name={entry.to_value} size={12} />;
  if (entry.action_type === "due_date_change") return <CalendarDays className="size-3 text-fg-subtle" />;
  if (entry.action_type === "parent_change") return <ListTree className="size-3 text-fg-subtle" />;
  if (entry.action_type === "priority_change") {
    const value = ["No priority", "Urgent", "High", "Medium", "Low"].indexOf(entry.to_value ?? "");
    return <PriorityIcon value={Math.max(0, value)} size={12} />;
  }
  return <span className="size-1.5 rounded-full bg-fg-subtle" />;
}

function relative(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : formatDistanceToNowStrict(date, { addSuffix: true });
}

function ActivityFeed({ issue, onOpenIssue }: { issue: Item; onOpenIssue: (issue: Item) => void }) {
  const data = useTracker();
  const { ensureProfiles, deleteComment } = useTrackerActions();
  const [supabase] = useState(() => createClient());
  const [entries, setEntries] = useState<FeedEntry[] | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [commentsRes, activityRes] = await Promise.all([
        supabase.from("comments").select("*").eq("item_id", issue.id).order("created_at", { ascending: true }),
        supabase.from("activity_log").select("*").eq("item_id", issue.id).order("created_at", { ascending: true }),
      ]);
      if (cancelled) return;
      const comments = (commentsRes.data ?? []) as Comment[];
      const activity = (activityRes.data ?? []) as ActivityLog[];
      const merged: FeedEntry[] = [
        ...comments.map((c) => ({ kind: "comment" as const, data: c })),
        ...activity.map((a) => ({ kind: "activity" as const, data: a })),
      ].sort((a, b) => a.data.created_at.localeCompare(b.data.created_at));
      setEntries(merged);
      void ensureProfiles(merged.map((e) => e.data.user_id));
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, issue.id, data.activityVersion, reloadKey, ensureProfiles]);

  useEffect(() => {
    const channel = supabase
      .channel(`issue-${issue.id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "comments", filter: `item_id=eq.${issue.id}` },
        () => setReloadKey((k) => k + 1)
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "activity_log", filter: `item_id=eq.${issue.id}` },
        () => setReloadKey((k) => k + 1)
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, issue.id]);

  return (
    <section className="mt-10 border-t border-line pt-6">
      <h2 className="mb-4 text-[13px] font-medium text-fg-strong">Activity</h2>
      {entries === null ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-4 w-2/3 animate-pulse rounded bg-white/[0.04]" />
          ))}
        </div>
      ) : (
        <ol className="space-y-3">
          {entries.map((entry) =>
            entry.kind === "comment" ? (
              <li key={`c-${entry.data.id}`} className="group rounded-lg border border-line bg-white/[0.02] px-3.5 py-3">
                <div className="flex items-center gap-2 text-[12.5px]">
                  <Avatar name={data.personLabel(entry.data.user_id)} seed={entry.data.user_id} size={18} />
                  <span className="font-medium text-fg-strong">{data.personLabel(entry.data.user_id)}</span>
                  <span className="text-fg-subtle" title={new Date(entry.data.created_at).toLocaleString()}>
                    {relative(entry.data.created_at)}
                  </span>
                  <div className="flex-1" />
                  <CommentMenu
                    comment={entry.data}
                    canDelete={data.isAdmin || entry.data.user_id === data.currentUser.id}
                    onDelete={async () => {
                      const id = entry.data.id;
                      if (await deleteComment(id)) {
                        setEntries((list) => list?.filter((e) => !(e.kind === "comment" && e.data.id === id)) ?? list);
                        toast("Comment deleted");
                      }
                    }}
                  />
                </div>
                <Markdown source={entry.data.body} onOpenIssue={onOpenIssue} className="mt-1.5 text-[13.5px] leading-[1.6]" />
              </li>
            ) : (
              <li key={`a-${entry.data.id}`} className="flex items-start gap-3 pl-1 text-[12.5px] text-fg-subtle">
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
                  <ActivityIcon entry={entry.data} />
                </span>
                <p className="min-w-0 flex-1">
                  <span className="text-fg-muted">{data.personLabel(entry.data.user_id)}</span>{" "}
                  {describeActivity(entry.data)}
                  <span title={new Date(entry.data.created_at).toLocaleString()}> · {relative(entry.data.created_at)}</span>
                </p>
              </li>
            )
          )}
        </ol>
      )}
      <CommentComposer issueId={issue.id} />
    </section>
  );
}

function CommentMenu({ comment, canDelete, onDelete }: { comment: Comment; canDelete: boolean; onDelete: () => void }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(comment.body);
      toast("Copied comment");
    } catch {
      toast.error("Couldn't copy to clipboard");
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Comment actions"
        className="-my-1 flex size-6 items-center justify-center rounded-md text-fg-subtle opacity-0 group-hover:opacity-100 hover:bg-white/[0.05] hover:text-fg focus-visible:opacity-100 data-popup-open:bg-white/[0.06] data-popup-open:opacity-100 pointer-coarse:opacity-100"
      >
        <MoreHorizontal className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44 bg-overlay ring-line-strong">
        <DropdownMenuItem className="gap-2 text-[13px]" onClick={() => void copy()}>
          <Copy className="size-3.5" /> Copy text
        </DropdownMenuItem>
        {canDelete && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" className="gap-2 text-[13px]" onClick={onDelete}>
              <Trash2 className="size-3.5" /> Delete comment
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CommentComposer({ issueId }: { issueId: string }) {
  const { addComment } = useTrackerActions();
  const mod = useModKey();
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutosize(ref, body);

  const submit = async () => {
    const text = body.trim();
    if (!text || sending) return;
    setSending(true);
    const created = await addComment(issueId, text);
    setSending(false);
    if (created) setBody("");
  };

  const hint = useMemo(() => `${mod} Enter to send`, [mod]);

  return (
    <div className="mt-5 rounded-lg border border-line-strong bg-white/[0.02] focus-within:border-fg-subtle">
      <textarea
        ref={ref}
        value={body}
        rows={2}
        onChange={(event) => setBody(event.target.value)}
        onPaste={handleMarkdownPaste}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void submit();
            return;
          }
          if (event.key === "Escape") {
            event.currentTarget.blur();
            return;
          }
          handleMarkdownKeyDown(event);
        }}
        placeholder="Leave a comment…"
        aria-label="Comment"
        className="block max-h-80 min-h-[64px] w-full resize-none bg-transparent px-3.5 pt-3 text-[13.5px] text-fg outline-none placeholder:text-fg-subtle"
      />
      <div className="flex items-center justify-end gap-2 px-2.5 pb-2.5">
        <span className="hidden text-[11.5px] text-fg-subtle sm:inline" suppressHydrationWarning>
          {hint}
        </span>
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!body.trim() || sending}
          aria-label="Send comment"
          className="flex size-7 items-center justify-center rounded-full bg-brand text-white hover:bg-brand-hover disabled:bg-white/[0.06] disabled:text-fg-subtle"
        >
          <ArrowUp className="size-4" />
        </button>
      </div>
    </div>
  );
}