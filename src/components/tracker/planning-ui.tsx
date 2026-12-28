"use client";

import { Fragment, useCallback, useState, type ReactNode } from "react";
import { Bell, BellOff, CalendarDays, CalendarX2, ChevronRight, ListPlus, Menu, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { NONE, formatDue, issueKey } from "@/lib/tracker";
import { progressOf, type Progress } from "@/lib/planning";
import type { DocumentInfo, Item } from "@/lib/types";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { DueLabel } from "./due-date";
import { IconButton } from "./editable";
import { Avatar, ProgressRing, StatusIcon } from "./icons";
import type { ProjectMilestone } from "@/lib/planning";
import { MilestoneSummary } from "./milestone-progress";
import { IssueGantt } from "./issue-gantt";
import { IssueLine } from "./issue-line";
import { shortDate } from "./issue-list";
import { usePicker, type PickerOption } from "./picker";
import { DocumentIcon } from "./planning-icons";
import { propertyOptions, propertySuggestions } from "./properties";
import { useTracker, useTrackerActions } from "./tracker-provider";
import { pageSubscribers, type PageKind } from "./use-planning";
import { orderedStatusNames } from "./view-model";

/** Pieces shared by the project, initiative and document pages. */

/** Where the planning pages can send you. */
export interface PlanningNav {
  openIssue: (issue: Item) => void;
  openProjects: () => void;
  openProject: (id: string) => void;
  openInitiatives: () => void;
  openInitiative: (id: string) => void;
  openDocuments: () => void;
  /** `created` focuses the title, for a document that was just added. */
  openDocument: (id: string, created?: boolean) => void;
  openSidebar: () => void;
}

export function PageHeader({
  crumbs,
  onOpenSidebar,
  children,
}: {
  /** The last one is the page itself. */
  crumbs: { label: string; onClick?: () => void }[];
  onOpenSidebar: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-2 sm:px-4">
      <button
        type="button"
        onClick={onOpenSidebar}
        aria-label="Open sidebar"
        className="flex size-7 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg md:hidden"
      >
        <Menu className="size-4" />
      </button>
      {crumbs.map((crumb, index) => (
        <Fragment key={`${index}-${crumb.label}`}>
          {index > 0 && <span className="text-fg-subtle">›</span>}
          {crumb.onClick ? (
            <button type="button" onClick={crumb.onClick} className="max-w-48 shrink-0 truncate text-[13px] text-fg-muted hover:text-fg">
              {crumb.label}
            </button>
          ) : (
            <span className="min-w-0 truncate text-[13px] font-medium text-fg-strong">{crumb.label}</span>
          )}
        </Fragment>
      ))}
      <div className="flex-1" />
      {children}
    </header>
  );
}

/** Whether you're notified about this page. */
export function SubscribeButton({ kind, id }: { kind: PageKind; id: string }) {
  const data = useTracker();
  const { setPageSubscribed } = useTrackerActions();
  const subscribers = pageSubscribers(data.planningSubscriptions, kind, id);
  const subscribed = subscribers.includes(data.currentUser.id);
  const what = kind === "document" ? "edits and mentions" : "status changes and mentions";
  return (
    <button
      type="button"
      onClick={() => void setPageSubscribed(kind, id, !subscribed)}
      title={
        (subscribed ? `Stop getting notified about this ${kind}` : `Get notified about ${what}`) +
        (subscribers.length ? `\nSubscribers: ${subscribers.map((user) => data.personLabel(user)).join(", ")}` : "")
      }
      className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
    >
      {subscribed ? <BellOff className="size-3.5" /> : <Bell className="size-3.5" />}
      <span className="hidden sm:inline">{subscribed ? "Unsubscribe" : "Subscribe"}</span>
      <span className="sr-only sm:hidden">{subscribed ? "Unsubscribe" : "Subscribe"}</span>
    </button>
  );
}

export function PrimaryButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-brand px-2.5 text-[12.5px] font-medium text-white hover:bg-brand-hover"
    >
      {children}
    </button>
  );
}

export function PlanningEmpty({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <div className="flex size-12 items-center justify-center rounded-xl border border-line-strong bg-fg-strong/[0.02] text-fg-subtle">
        {icon}
      </div>
      <p className="text-[14px] font-medium text-fg-strong">{title}</p>
      <p className="max-w-sm text-fg-muted">{text}</p>
      {children}
    </div>
  );
}

export function ProgressLabel({ progress, className }: { progress: Progress; className?: string }) {
  return (
    <span
      title={progress.total === 0 ? "No issues" : `${progress.done} of ${progress.total} issues done`}
      className={cn("flex items-center gap-1.5 text-[12px] text-fg-subtle tabular-nums", className)}
    >
      <ProgressRing value={progress.value} />
      {progress.done}/{progress.total}
    </span>
  );
}

/** A target date; red once it has passed while the work is still open. */
export function TargetLabel({ date, closed, className }: { date: string | null; closed: boolean; className?: string }) {
  return <DueLabel issue={{ due_date: date, status: closed ? "Closed" : "New" }} className={cn("text-[12px]", className)} />;
}

export function SummaryInput({ value, onSave }: { value: string | null; onSave: (value: string | null) => void }) {
  const [text, setText] = useState(value ?? "");
  return (
    <input
      value={text}
      maxLength={300}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => text.trim() !== (value ?? "") && onSave(text.trim() || null)}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setText(value ?? "");
          const input = event.currentTarget;
          requestAnimationFrame(() => input.blur());
        }
      }}
      aria-label="Summary"
      placeholder="Add a short summary…"
      className="mt-1 w-full bg-transparent text-[14px] text-fg-muted outline-none placeholder:text-fg-subtle"
    />
  );
}

export function PropAction({
  onClick,
  muted,
  children,
}: {
  onClick: (anchor: HTMLElement) => void;
  /** Nothing is set yet. */
  muted?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={(event) => onClick(event.currentTarget)}
      className={cn(
        "-ml-1.5 flex h-7 max-w-full items-center gap-2 rounded-md px-1.5 text-[13px] hover:bg-fg-strong/[0.05] focus-visible:ring-1 focus-visible:ring-brand focus-visible:outline-none",
        muted ? "text-fg-muted" : "text-fg"
      )}
    >
      {children}
    </button>
  );
}

export function PersonValue({ id, empty }: { id: string | null; empty: string }) {
  const data = useTracker();
  if (!id) return <span className="truncate">{empty}</span>;
  const name = data.personLabel(id);
  return (
    <>
      <Avatar name={name} seed={id} size={18} />
      <span className="truncate">{name}</span>
    </>
  );
}

export function DateValue({ date, empty }: { date: string | null; empty: string }) {
  return (
    <>
      <CalendarDays className="size-3.5 shrink-0 text-fg-muted" />
      <span className="truncate" suppressHydrationWarning>
        {date ? formatDue(date) : empty}
      </span>
    </>
  );
}

/** Pickers for the properties projects and initiatives share. */
export function usePlanningPickers() {
  const data = useTracker();
  const { openPicker } = usePicker();

  const pickStatus = useCallback(
    (anchor: HTMLElement, options: PickerOption[], selected: string, onSelect: (value: string) => void) =>
      openPicker({ anchor, placeholder: "Change status…", options, selected: [selected], onSelect }),
    [openPicker]
  );

  const pickPerson = useCallback(
    (anchor: HTMLElement, noun: "lead" | "owner", selected: string | null, onSelect: (id: string | null) => void) =>
      openPicker({
        anchor,
        placeholder: `Set ${noun}…`,
        options: propertyOptions("assignee", data).map((o) => (o.value === NONE ? { ...o, label: `No ${noun}` } : o)),
        selected: [selected ?? NONE],
        onSelect: (value) => onSelect(value === NONE ? null : value),
      }),
    [data, openPicker]
  );

  const pickDate = useCallback(
    (anchor: HTMLElement, noun: "start date" | "target date", selected: string | null, onSelect: (date: string | null) => void) =>
      openPicker({
        anchor,
        placeholder: "Try “fri”, “in 2 weeks” or “dec 20”…",
        options: [
          { value: NONE, label: `No ${noun}`, icon: <CalendarX2 className="size-3.5 text-fg-subtle" /> },
          ...propertyOptions("due", data).filter((o) => o.value !== NONE),
        ],
        suggest: (query) => propertySuggestions("due", query),
        shortcuts: false,
        width: 300,
        selected: [selected ?? NONE],
        onSelect: (value) => onSelect(value === NONE ? null : value),
      }),
    [data, openPicker]
  );

  /** Checks issues on and off; `onToggle` gets whether the issue should now be linked. */
  const pickIssues = useCallback(
    (anchor: HTMLElement, linkedIds: string[], onToggle: (id: string, linked: boolean) => void) => {
      const linked = new Set(linkedIds);
      openPicker({
        anchor,
        placeholder: "Add issues…",
        multiple: true,
        shortcuts: false,
        width: 380,
        selected: linkedIds,
        options: data.items
          .filter((item) => !item.archived_at || linked.has(item.id))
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
        onSelect: (id) => {
          const next = !linked.has(id);
          if (next) linked.add(id);
          else linked.delete(id);
          onToggle(id, next);
        },
      });
    },
    [data, openPicker]
  );

  return { openPicker, pickStatus, pickPerson, pickDate, pickIssues };
}

export function SectionHeader({ title, detail, children }: { title: string; detail?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-1.5 flex h-8 items-center gap-2">
      <h2 className="text-[13px] font-medium text-fg-strong">{title}</h2>
      {detail}
      <div className="flex-1" />
      {children}
    </div>
  );
}

export function SectionEmpty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-line px-3 py-3 text-[12.5px] text-fg-subtle">{children}</p>;
}

/** The issues of a project, or the ones an initiative links itself: open work first. */
export function IssuesSection({
  title = "Issues",
  milestones,
  groupByMilestone = false,
  issues,
  empty,
  onAddExisting,
  onCreate,
  onOpenAsView,
  onOpenIssue,
  onRemove,
  removeLabel,
}: {
  title?: string;
  milestones?: ProjectMilestone[];
  groupByMilestone?: boolean;
  issues: Item[];
  empty: string;
  onAddExisting: (anchor: HTMLElement) => void;
  onCreate?: () => void;
  /** Shows the same issues in the main list, where they can be filtered, grouped and edited together. */
  onOpenAsView?: () => void;
  onOpenIssue: (issue: Item) => void;
  onRemove: (issue: Item) => void;
  removeLabel: (key: string) => string;
}) {
  const data = useTracker();
  const order = orderedStatusNames(data.statusNames);
  const rank = (status: string) => (order.includes(status) ? order.indexOf(status) : order.length);
  const listed = issues
    .filter((issue) => !issue.archived_at)
    .sort((a, b) => rank(a.status) - rank(b.status) || (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.item_number - b.item_number);
  const archived = issues.length - listed.length;
  const [gantt, setGantt] = useState(false);

  const [grouped, setGrouped] = useState(groupByMilestone);
  const groups = new Map(milestones?.map((m) => [m.id, [] as Item[]]));
  const unassigned: Item[] = [];
  if (grouped && !gantt) {
    for (const issue of listed) {
      const bucket = issue.milestone_id ? groups.get(issue.milestone_id) : undefined;
      (bucket ?? unassigned).push(issue);
    }
  }
  const issueList = (items: Item[]) => (
        <ul className="overflow-hidden rounded-lg border border-line">
          {items.map((issue) => (
            <IssueLine
              key={issue.id}
              issue={issue}
              onOpen={() => onOpenIssue(issue)}
              onRemove={() => onRemove(issue)}
              removeLabel={removeLabel(issueKey(data.prefix, issue))}
            />
          ))}
        </ul>
  );

  return (
    <section className="mt-8">
      <SectionHeader title={title} detail={issues.length > 0 && <ProgressLabel progress={progressOf(issues)} />}>
        {onOpenAsView && listed.length > 0 && (
          <button
            type="button"
            onClick={onOpenAsView}
            className="h-7 rounded-md px-2 text-[12.5px] text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
          >
            Open as view
          </button>
        )}
        <AnchorButton label="Add existing issues" onClick={onAddExisting}>
          <ListPlus className="size-4" />
        </AnchorButton>
        {onCreate && (
          <IconButton label="Create issue" onClick={onCreate}>
            <Plus className="size-4" />
          </IconButton>
        )}
      </SectionHeader>
      {milestones && (listed.length > 0 || milestones.length > 0) && (
        <div role="group" aria-label="Issue layout" className="mb-2 inline-flex rounded-md border border-line p-0.5">
          {["List", "Gantt"].map((label) => (
            <button
              key={label}
              type="button"
              aria-pressed={gantt === (label === "Gantt")}
              onClick={() => setGantt(label === "Gantt")}
              className="rounded px-3 py-1 text-xs text-fg-muted hover:text-fg aria-pressed:bg-fg-strong/[0.08] aria-pressed:text-fg-strong"
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {groupByMilestone && !gantt && !!milestones?.length && (
        <select
          aria-label="Group issues by"
          className="ml-3 h-7 rounded-md border border-line bg-panel px-2 text-xs text-fg-muted"
          value={grouped ? "milestone" : "none"}
          onChange={(event) => setGrouped(event.target.value === "milestone")}
        >
          <option value="milestone">Group by milestone</option>
          <option value="none">No grouping</option>
        </select>
      )}
      {milestones && gantt && (listed.length > 0 || milestones.length > 0) ? (
        <IssueGantt issues={listed} milestones={milestones} onOpen={onOpenIssue} />
      ) : listed.length === 0 ? (
        <SectionEmpty>{empty}</SectionEmpty>
      ) : (
        grouped && milestones?.length ? (
          <div className="space-y-4">
            {milestones.map((milestone) => {
              const items = groups.get(milestone.id) ?? [];
              return (
                <details open key={milestone.id} className="group">
                  <summary className="flex h-10 cursor-pointer list-none items-center gap-2 rounded-md px-1 text-[13px] hover:bg-fg-strong/[0.04]">
                    <ChevronRight className="size-3.5 text-fg-muted transition-transform group-open:rotate-90" />
                    <MilestoneSummary milestone={milestone} />
                  </summary>
                  {items.length ? issueList(items) : <p className="py-2 pl-7 text-xs text-fg-muted">No issues</p>}
                </details>
              );
            })}
            {unassigned.length > 0 && (
              <details open className="group">
                <summary className="flex h-10 cursor-pointer list-none items-center gap-2 px-1 text-[13px] font-medium">
                  <ChevronRight className="size-3.5 text-fg-muted transition-transform group-open:rotate-90" />
                  No milestone <span className="text-fg-muted">{unassigned.length}</span>
                </summary>
                {issueList(unassigned)}
              </details>
            )}
          </div>
        ) : issueList(listed)
      )}
      {archived > 0 && (
        <p className="mt-1.5 text-[12px] text-fg-subtle">
          {archived} archived {archived === 1 ? "issue isn't" : "issues aren't"} listed.
        </p>
      )}
    </section>
  );
}

/** An icon button that opens a picker under itself. */
export function AnchorButton({ label, onClick, children }: { label: string; onClick: (anchor: HTMLElement) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => onClick(event.currentTarget)}
      className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
    >
      {children}
    </button>
  );
}

export function DocumentsSection({
  documents,
  onCreate,
  onOpen,
}: {
  documents: DocumentInfo[];
  onCreate: () => void;
  onOpen: (id: string) => void;
}) {
  return (
    <section className="mt-8">
      <SectionHeader title="Documents">
        <IconButton label="New document" onClick={onCreate}>
          <Plus className="size-4" />
        </IconButton>
      </SectionHeader>
      {documents.length === 0 ? (
        <SectionEmpty>Write specs, plans and notes here, next to the work they describe.</SectionEmpty>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-line">
          {documents.map((document) => (
            <DocumentRow key={document.id} document={document} onOpen={() => onOpen(document.id)} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function DocumentRow({
  document,
  place,
  onOpen,
}: {
  document: DocumentInfo;
  /** The project or initiative it belongs to, where that isn't obvious. */
  place?: ReactNode;
  onOpen: () => void;
}) {
  const data = useTracker();
  const editor = document.updated_by ?? document.created_by;
  return (
    <li className="border-b border-line last:border-b-0">
      <button type="button" onClick={onOpen} className="flex h-10 w-full items-center gap-2.5 px-3 text-left hover:bg-fg-strong/[0.025]">
        <DocumentIcon className="text-fg-muted" />
        <span className="min-w-0 flex-1 truncate text-[13px] text-fg-strong">{document.title}</span>
        {place}
        <span
          suppressHydrationWarning
          title={`Updated ${new Date(document.updated_at).toLocaleString()}`}
          className="hidden w-20 shrink-0 text-right text-[12px] text-fg-subtle tabular-nums sm:inline"
        >
          {shortDate(document.updated_at)}
        </span>
        {editor && <Avatar name={data.personLabel(editor)} seed={editor} size={18} />}
      </button>
    </li>
  );
}

/** A linked project or initiative, with its progress. */
export function LinkedRow({
  icon,
  name,
  detail,
  onOpen,
  onRemove,
  removeLabel,
}: {
  icon: ReactNode;
  name: string;
  detail: ReactNode;
  onOpen: () => void;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  return (
    <li className="group flex h-10 items-center border-b border-line pr-2 last:border-b-0 hover:bg-fg-strong/[0.025]">
      <button type="button" onClick={onOpen} className="flex h-full min-w-0 flex-1 items-center gap-2.5 pl-3 text-left">
        {icon}
        <span className="min-w-0 flex-1 truncate text-[13px] text-fg-strong">{name}</span>
        {detail}
      </button>
      {onRemove ? (
        <button
          type="button"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={onRemove}
          className="ml-1 rounded px-1.5 text-[12px] text-fg-subtle opacity-0 group-hover:opacity-100 hover:text-fg focus-visible:opacity-100 pointer-coarse:opacity-100"
        >
          Remove
        </button>
      ) : (
        <ChevronRight className="ml-2 size-3.5 text-fg-subtle" />
      )}
    </li>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  text,
  action,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  text: string;
  action: string;
  onConfirm: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-tracker-overlay className="border border-line-strong bg-overlay sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="border-line bg-transparent">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await onConfirm();
              setBusy(false);
              onOpenChange(false);
            }}
          >
            {busy ? "Deleting…" : action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
