"use client";

import { useEffect, useRef } from "react";
import { format, isSameYear } from "date-fns";
import { Box, Building2, CalendarDays, Check, ChevronRight, ListTree, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Item } from "@/lib/types";
import { NONE, formatDue, isDoneStatus, issueKey, personName, statusMeta, type ViewState } from "@/lib/tracker";
import { dueTitle, dueTone } from "./due-date";
import { Avatar, LabelDot, Pill, PriorityIcon, ProgressRing, StatusIcon, UnassignedIcon } from "./icons";
import { useLongPress, type IssueInteraction, type ScrollTarget } from "./interaction";
import { ProjectIcon, ProjectStatusIcon } from "./planning-icons";
import { usePropertyPicker, type PropertyKind } from "./properties";
import { PullRequestChip } from "./pull-requests";
import { RelationChips } from "./relations";
import { useTracker } from "./tracker-provider";
import type { IssueGroup } from "./view-model";

export function shortDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return isSameYear(date, new Date()) ? format(date, "MMM d") : format(date, "MMM d, yyyy");
}

interface IssueListProps {
  groups: IssueGroup[];
  view: ViewState;
  interaction: IssueInteraction;
  scrollTarget: ScrollTarget | null;
  onToggleGroup: (groupId: string) => void;
  onCreateInGroup: (group: IssueGroup) => void;
}

export function IssueList({ groups, view, interaction, scrollTarget, onToggleGroup, onCreateInGroup }: IssueListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { drag } = interaction;
  const manual = view.orderBy === "manual";

  useEffect(() => {
    if (!scrollTarget) return;
    const container = containerRef.current;
    const row = container?.querySelector<HTMLElement>(`[data-issue-id="${scrollTarget.id}"]`);
    if (!container || !row) return;
    const header = 36;
    const rowTop = row.offsetTop;
    if (rowTop - header < container.scrollTop) container.scrollTop = rowTop - header;
    else if (rowTop + row.offsetHeight > container.scrollTop + container.clientHeight) {
      container.scrollTop = rowTop + row.offsetHeight - container.clientHeight;
    }
  }, [scrollTarget]);

  return (
    <div
      ref={containerRef}
      role="grid"
      aria-label="Issues"
      aria-multiselectable
      className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto pb-20"
    >
      {groups.map((group) => {
        const collapsed = view.collapsed.includes(group.id);
        const indicator = drag.indicator(group);
        const isDropZone = drag.drop?.groupId === group.id;
        return (
          <section
            key={group.id}
            aria-label={group.label}
            {...drag.zoneProps(group)}
            className={cn("relative", isDropZone && (!manual || collapsed) && "bg-brand/[0.06]")}
          >
            {group.kind !== "none" && (
              <GroupHeader
                group={group}
                collapsed={collapsed}
                onToggle={() => onToggleGroup(group.id)}
                onCreate={() => onCreateInGroup(group)}
              />
            )}
            {!collapsed &&
              group.issues.map((issue) => (
                <div key={issue.id}>
                  {manual && indicator === issue.id && <DropLine />}
                  <IssueRow issue={issue} view={view} interaction={interaction} />
                </div>
              ))}
            {!collapsed && manual && indicator === "end" && <DropLine />}
          </section>
        );
      })}
    </div>
  );
}

function DropLine() {
  return (
    <div className="relative h-0" aria-hidden>
      <div className="absolute inset-x-2 -top-px z-[3] h-0.5 rounded-full bg-brand" />
    </div>
  );
}

export function GroupIcon({ group }: { group: IssueGroup }) {
  const data = useTracker();
  switch (group.kind) {
    case "status":
      return <StatusIcon name={group.value} />;
    case "priority":
      return <PriorityIcon value={Number(group.value)} />;
    case "assignee":
      return group.value === NONE ? (
        <UnassignedIcon size={16} />
      ) : (
        <Avatar name={group.label} seed={group.value} size={16} />
      );
    case "label": {
      const color = data.categoryById.get(group.value)?.color;
      return <LabelDot color={color ?? "#62666d"} />;
    }
    case "project": {
      const project = data.projectById.get(group.value);
      return project ? <ProjectStatusIcon status={project.status} /> : <ProjectIcon className="text-fg-subtle" />;
    }
    default:
      return null;
  }
}

function GroupHeader({
  group,
  collapsed,
  onToggle,
  onCreate,
}: {
  group: IssueGroup;
  collapsed: boolean;
  onToggle: () => void;
  onCreate: () => void;
}) {
  return (
    <div className="group/header sticky top-0 z-[2] flex h-9 items-center gap-1 border-b border-line bg-elevated pr-2 pl-2 sm:pl-4">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        className="flex h-7 min-w-0 items-center gap-2 rounded-md px-2 text-[13px] hover:bg-fg-strong/[0.04]"
      >
        <ChevronRight
          className={cn("size-3 shrink-0 text-fg-subtle transition-transform duration-150", !collapsed && "rotate-90")}
        />
        <GroupIcon group={group} />
        <span className="truncate font-medium text-fg-strong">{group.label}</span>
        <span className="text-fg-subtle tabular-nums">{group.issues.length}</span>
      </button>
      <div className="flex-1" />
      <button
        type="button"
        onClick={onCreate}
        aria-label={`New issue in ${group.label}`}
        className="flex size-7 items-center justify-center rounded-md text-fg-subtle opacity-0 transition-opacity group-hover/header:opacity-100 hover:bg-fg-strong/[0.06] hover:text-fg focus-visible:opacity-100"
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

export function CellButton({
  kind,
  issue,
  label,
  className,
  children,
}: {
  kind: PropertyKind;
  issue: Item;
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  const openProperty = usePropertyPicker();
  return (
    <button
      type="button"
      data-prop={kind}
      aria-label={label}
      title={label}
      draggable={false}
      onClick={(event) => {
        event.stopPropagation();
        openProperty(kind, [issue], event.currentTarget);
      }}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-[5px] outline-none hover:bg-fg-strong/[0.07] focus-visible:ring-1 focus-visible:ring-brand",
        className
      )}
    >
      {children}
    </button>
  );
}

/** The issue's project; click to change it. */
export function ProjectChip({ issue, className }: { issue: Item; className?: string }) {
  const data = useTracker();
  const project = issue.project_id ? data.projectById.get(issue.project_id) : undefined;
  if (!project) return null;
  return (
    <CellButton kind="project" issue={issue} label={`Project: ${project.name}`} className={cn("rounded-full", className)}>
      <Pill title={project.name}>
        <ProjectIcon className="size-3" />
        <span className="truncate">{project.name}</span>
      </Pill>
    </CellButton>
  );
}

/** Due date pill; click to change it. */
export function DueChip({ issue, className }: { issue: Item; className?: string }) {
  if (!issue.due_date) return null;
  return (
    <CellButton kind="due" issue={issue} label={dueTitle(issue)} className={cn("rounded-full", className)}>
      <Pill className={dueTone(issue)}>
        <CalendarDays className="size-3 shrink-0" />
        <span suppressHydrationWarning className="tabular-nums">
          {formatDue(issue.due_date)}
        </span>
      </Pill>
    </CellButton>
  );
}

/** Sub-issue progress on parents, and the parent's key on sub-issues. */
export function SubIssueChips({ issue, className }: { issue: Item; className?: string }) {
  const data = useTracker();
  const children = data.childrenById.get(issue.id);
  const parent = issue.parent_id ? data.itemById.get(issue.parent_id) : undefined;
  if (!children && !parent) return null;
  const done = children?.filter((child) => isDoneStatus(child.status)).length ?? 0;
  return (
    <>
      {parent && (
        <Pill className={cn("max-w-32", className)} title={`Sub-issue of ${issueKey(data.prefix, parent)} ${parent.title}`}>
          <ListTree className="size-3 shrink-0" />
          <span className="truncate">{issueKey(data.prefix, parent)}</span>
        </Pill>
      )}
      {children && (
        <Pill className={className} title={`${done} of ${children.length} sub-issues done`}>
          <ProgressRing value={done / children.length} size={12} />
          <span className="tabular-nums">
            {done}/{children.length}
          </span>
        </Pill>
      )}
    </>
  );
}

export function SelectBox({
  checked,
  className,
  onToggle,
}: {
  checked: boolean;
  className?: string;
  onToggle: (range: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={checked ? "Deselect issue" : "Select issue"}
      draggable={false}
      onClick={(event) => {
        event.stopPropagation();
        onToggle(event.shiftKey);
      }}
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-[4px] border outline-none focus-visible:ring-1 focus-visible:ring-brand",
        checked ? "border-brand bg-brand" : "border-line-strong bg-panel hover:border-fg-subtle",
        className
      )}
    >
      {checked && <Check className="size-3 text-white" strokeWidth={3} />}
    </button>
  );
}

function IssueRow({ issue, view, interaction }: { issue: Item; view: ViewState; interaction: IssueInteraction }) {
  const data = useTracker();
  const { display } = view;
  const { drag } = interaction;
  const focused = interaction.focusedId === issue.id;
  const selected = interaction.selectedIds.has(issue.id);
  const dragging = drag.draggingIds?.includes(issue.id) ?? false;
  const longPress = useLongPress(() => interaction.onToggleSelect(issue, false));
  const category = issue.category_id ? data.categoryById.get(issue.category_id) : undefined;
  const component = issue.component_id ? data.componentById.get(issue.component_id) : undefined;
  const owner = issue.owner_company_id ? data.companyById.get(issue.owner_company_id) : undefined;
  const assignee = issue.assignee_id ? data.profilesById.get(issue.assignee_id) : undefined;
  const assigneeName = issue.assignee_id ? personName(assignee) : "Unassigned";
  const done = statusMeta(issue.status).type === "canceled";
  const key = issueKey(data.prefix, issue);

  return (
    <div
      role="row"
      data-issue-id={issue.id}
      aria-selected={selected}
      {...drag.itemProps(issue.id)}
      {...longPress}
      onMouseMove={() => !focused && interaction.onFocus(issue.id)}
      onClick={(event) => interaction.onClick(issue, event)}
      className={cn(
        "group/row relative flex h-11 cursor-default items-center gap-2 border-b border-line/60 pr-3 pl-3 text-[13px] select-none [-webkit-touch-callout:none] sm:h-[38px] sm:pr-5 sm:pl-2.5",
        selected ? (focused ? "bg-brand/[0.16]" : "bg-brand/[0.1]") : focused ? "bg-focus" : "bg-panel",
        dragging && "opacity-40"
      )}
    >
      {focused && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-brand/70" />}
      <SelectBox
        checked={selected}
        onToggle={(range) => interaction.onToggleSelect(issue, range)}
        className={cn(
          interaction.selectionActive || selected ? "flex" : "hidden sm:flex",
          !selected && !interaction.selectionActive && "sm:opacity-0 sm:group-hover/row:opacity-100 sm:focus-visible:opacity-100"
        )}
      />
      {display.priority && (
        <CellButton kind="priority" issue={issue} label="Priority" className="size-6">
          <PriorityIcon value={issue.priority ?? 0} />
        </CellButton>
      )}
      {display.id && (
        <span className="hidden min-w-[58px] shrink-0 text-[12.5px] text-fg-subtle tabular-nums sm:inline">{key}</span>
      )}
      <CellButton kind="status" issue={issue} label={`Status: ${issue.status}`} className="size-6">
        <StatusIcon name={issue.status} />
      </CellButton>
      <span className={cn("min-w-0 flex-1 truncate pl-0.5", done ? "text-fg-muted" : "text-fg")}>{issue.title}</span>

      <div className="hidden min-w-0 shrink items-center justify-end gap-1.5 md:flex">
        {display.relations && <RelationChips issue={issue} />}
        {display.pullRequests && <PullRequestChip issue={issue} />}
        {display.subIssues && <SubIssueChips issue={issue} />}
        {display.label && category && (
          <CellButton kind="label" issue={issue} label="Label" className="rounded-full">
            <Pill title={category.name}>
              <LabelDot color={category.color ?? "#8a8f98"} />
              <span className="truncate">{category.name}</span>
            </Pill>
          </CellButton>
        )}
        {display.component && component && (
          <CellButton kind="component" issue={issue} label="Component" className="hidden rounded-full lg:flex">
            <Pill title={component.name}>
              <Box className="size-3 shrink-0" />
              <span className="truncate">{component.name}</span>
            </Pill>
          </CellButton>
        )}
        {display.project && view.groupBy !== "project" && <ProjectChip issue={issue} />}
        {display.owner && owner && (
          <CellButton kind="owner" issue={issue} label="Owner" className="hidden rounded-full lg:flex">
            <Pill title={owner.name}>
              <Building2 className="size-3 shrink-0" />
              <span className="truncate">{owner.name}</span>
            </Pill>
          </CellButton>
        )}
      </div>

      {display.due && <DueChip issue={issue} className="hidden sm:flex" />}
      {display.created && (
        <span
          suppressHydrationWarning
          title={`Created ${new Date(issue.created_at).toLocaleString()}`}
          className="hidden w-[52px] shrink-0 text-right text-[12px] text-fg-subtle tabular-nums sm:inline"
        >
          {shortDate(issue.created_at)}
        </span>
      )}
      {display.updated && (
        <span
          suppressHydrationWarning
          title={`Updated ${new Date(issue.updated_at).toLocaleString()}`}
          className="hidden w-[52px] shrink-0 text-right text-[12px] text-fg-subtle tabular-nums sm:inline"
        >
          {shortDate(issue.updated_at)}
        </span>
      )}
      {display.assignee && (
        <CellButton kind="assignee" issue={issue} label={`Assignee: ${assigneeName}`} className="size-7 rounded-full">
          {issue.assignee_id ? (
            <Avatar name={assigneeName} seed={issue.assignee_id} size={20} />
          ) : (
            <UnassignedIcon size={20} />
          )}
        </CellButton>
      )}
    </div>
  );
}
