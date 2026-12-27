"use client";

import { useEffect, useRef } from "react";
import { Box, Building2, ChevronsLeftRight, Minimize2, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Item } from "@/lib/types";
import { issueKey, personName, statusMeta, type ViewState } from "@/lib/tracker";
import { Avatar, LabelDot, Pill, PriorityIcon, StatusIcon, UnassignedIcon } from "./icons";
import { useLongPress, type IssueInteraction, type ScrollTarget } from "./interaction";
import { CellButton, DueChip, GroupIcon, ProjectChip, SelectBox, SubIssueChips, shortDate } from "./issue-list";
import { PullRequestChip } from "./pull-requests";
import { RelationChips } from "./relations";
import { useTracker } from "./tracker-provider";
import { effectiveGroupBy, type IssueGroup } from "./view-model";

interface IssueBoardProps {
  groups: IssueGroup[];
  view: ViewState;
  interaction: IssueInteraction;
  scrollTarget: ScrollTarget | null;
  onToggleGroup: (groupId: string) => void;
  onCreateInGroup: (group: IssueGroup) => void;
}

export function IssueBoard({ groups, view, interaction, scrollTarget, onToggleGroup, onCreateInGroup }: IssueBoardProps) {
  const boardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!scrollTarget) return;
    boardRef.current
      ?.querySelector<HTMLElement>(`[data-issue-id="${scrollTarget.id}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [scrollTarget]);

  return (
    <div
      ref={boardRef}
      role="grid"
      aria-label="Issue board"
      aria-multiselectable
      className="flex min-h-0 flex-1 snap-x snap-mandatory gap-2.5 overflow-x-auto overflow-y-hidden px-3 pt-3 sm:snap-none sm:px-4"
    >
      {groups.map((group) =>
        view.collapsed.includes(group.id) ? (
          <CollapsedColumn key={group.id} group={group} interaction={interaction} onExpand={() => onToggleGroup(group.id)} />
        ) : (
          <Column
            key={group.id}
            group={group}
            view={view}
            interaction={interaction}
            onCollapse={() => onToggleGroup(group.id)}
            onCreate={() => onCreateInGroup(group)}
          />
        )
      )}
      <div className="w-1 shrink-0" aria-hidden />
    </div>
  );
}

function Column({
  group,
  view,
  interaction,
  onCollapse,
  onCreate,
}: {
  group: IssueGroup;
  view: ViewState;
  interaction: IssueInteraction;
  onCollapse: () => void;
  onCreate: () => void;
}) {
  const { drag } = interaction;
  const manual = view.orderBy === "manual";
  const indicator = drag.indicator(group);
  const isDropZone = drag.drop?.groupId === group.id;

  return (
    <section
      aria-label={group.label}
      {...drag.zoneProps(group)}
      className={cn(
        "group/column flex w-[86vw] max-w-[340px] shrink-0 snap-start flex-col rounded-lg transition-colors sm:w-[300px]",
        isDropZone ? "bg-brand/[0.07]" : "bg-fg-strong/[0.015]"
      )}
    >
      <header className="flex h-10 shrink-0 items-center gap-2 px-2.5">
        <GroupIcon group={group} />
        <span className="min-w-0 truncate text-[13px] font-medium text-fg-strong">{group.label}</span>
        <span className="text-[12.5px] text-fg-subtle tabular-nums">{group.issues.length}</span>
        <div className="flex-1" />
        <button
          type="button"
          onClick={onCollapse}
          aria-label={`Collapse ${group.label}`}
          title="Collapse column"
          className="flex size-6 items-center justify-center rounded-md text-fg-subtle opacity-0 transition-opacity group-hover/column:opacity-100 hover:bg-fg-strong/[0.06] hover:text-fg focus-visible:opacity-100"
        >
          <Minimize2 className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={onCreate}
          aria-label={`New issue in ${group.label}`}
          className="flex size-6 items-center justify-center rounded-md text-fg-subtle hover:bg-fg-strong/[0.06] hover:text-fg"
        >
          <Plus className="size-4" />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-1.5 pb-24">
        {group.issues.map((issue) => (
          <div key={issue.id} className="relative">
            {manual && indicator === issue.id && <CardDropLine />}
            <IssueCard issue={issue} view={view} interaction={interaction} />
          </div>
        ))}
        {manual && indicator === "end" && (
          <div className="relative h-0">
            <CardDropLine />
          </div>
        )}
        {group.issues.length === 0 && !isDropZone && (
          <button
            type="button"
            onClick={onCreate}
            className="flex h-16 items-center justify-center rounded-md border border-dashed border-line text-[12.5px] text-fg-subtle hover:border-line-strong hover:text-fg-muted"
          >
            <Plus className="mr-1 size-3.5" /> Add issue
          </button>
        )}
      </div>
    </section>
  );
}

function CardDropLine() {
  return <div aria-hidden className="pointer-events-none absolute inset-x-1 -top-[4px] z-[3] h-0.5 rounded-full bg-brand" />;
}

function CollapsedColumn({
  group,
  interaction,
  onExpand,
}: {
  group: IssueGroup;
  interaction: IssueInteraction;
  onExpand: () => void;
}) {
  const { drag } = interaction;
  const isDropZone = drag.drop?.groupId === group.id;
  return (
    <section
      aria-label={`${group.label} (collapsed)`}
      {...drag.zoneProps(group)}
      className={cn("flex w-10 shrink-0 flex-col items-center rounded-lg py-2", isDropZone ? "bg-brand/[0.1]" : "bg-fg-strong/[0.015]")}
    >
      <button
        type="button"
        onClick={onExpand}
        aria-label={`Expand ${group.label}`}
        title="Expand column"
        className="flex flex-col items-center gap-2 rounded-md px-1.5 py-1.5 hover:bg-fg-strong/[0.05]"
      >
        <ChevronsLeftRight className="size-3.5 text-fg-subtle" />
        <GroupIcon group={group} />
        <span className="text-[12px] text-fg-subtle tabular-nums">{group.issues.length}</span>
        <span className="text-[13px] font-medium text-fg-muted [writing-mode:vertical-rl]">{group.label}</span>
      </button>
    </section>
  );
}

function IssueCard({ issue, view, interaction }: { issue: Item; view: ViewState; interaction: IssueInteraction }) {
  const data = useTracker();
  const { display } = view;
  const { drag } = interaction;
  const focused = interaction.focusedId === issue.id;
  const selected = interaction.selectedIds.has(issue.id);
  const dragging = drag.draggingIds?.includes(issue.id) ?? false;
  const longPress = useLongPress(() => interaction.onToggleSelect(issue, false));
  const groupBy = effectiveGroupBy(view);
  const category = issue.category_id ? data.categoryById.get(issue.category_id) : undefined;
  const component = issue.component_id ? data.componentById.get(issue.component_id) : undefined;
  const owner = issue.owner_company_id ? data.companyById.get(issue.owner_company_id) : undefined;
  const assigneeName = issue.assignee_id ? personName(data.profilesById.get(issue.assignee_id)) : "Unassigned";
  const canceled = statusMeta(issue.status).type === "canceled";

  return (
    <div
      role="gridcell"
      data-issue-id={issue.id}
      aria-selected={selected}
      {...drag.itemProps(issue.id)}
      {...longPress}
      onMouseMove={() => !focused && interaction.onFocus(issue.id)}
      onClick={(event) => interaction.onClick(issue, event)}
      className={cn(
        "group/card relative cursor-default rounded-md border px-3 pt-2.5 pb-2.5 text-[13px] select-none [-webkit-touch-callout:none]",
        "shadow-[0_1px_2px_rgba(0,0,0,0.25)] transition-[border-color,background-color]",
        selected
          ? "border-brand/60 bg-brand/[0.12]"
          : focused
            ? "border-line-strong bg-focus"
            : "border-line bg-elevated hover:border-line-strong",
        dragging && "opacity-40"
      )}
    >
      <div className="flex h-5 items-center gap-1.5">
        <SelectBox
          checked={selected}
          onToggle={(range) => interaction.onToggleSelect(issue, range)}
          className={cn(
            "-ml-0.5",
            !selected && !interaction.selectionActive && "hidden sm:flex sm:opacity-0 sm:group-hover/card:opacity-100"
          )}
        />
        {display.id && <span className="text-[12px] text-fg-subtle tabular-nums">{issueKey(data.prefix, issue)}</span>}
        <div className="flex-1" />
        {display.assignee && (
          <CellButton kind="assignee" issue={issue} label={`Assignee: ${assigneeName}`} className="-mr-1 size-6 rounded-full">
            {issue.assignee_id ? (
              <Avatar name={assigneeName} seed={issue.assignee_id} size={18} />
            ) : (
              <UnassignedIcon size={18} />
            )}
          </CellButton>
        )}
      </div>
      <div className="mt-1 flex items-start gap-1.5">
        {groupBy !== "status" && (
          <CellButton kind="status" issue={issue} label={`Status: ${issue.status}`} className="-ml-1 size-5">
            <StatusIcon name={issue.status} />
          </CellButton>
        )}
        <p className={cn("line-clamp-3 min-w-0 flex-1 leading-[1.4] font-medium", canceled ? "text-fg-muted" : "text-fg-strong")}>
          {issue.title}
        </p>
      </div>
      {(display.priority ||
        (display.label && category) ||
        (display.component && component) ||
        (display.project && issue.project_id) ||
        (display.owner && owner) ||
        (display.due && issue.due_date) ||
        (display.subIssues && (issue.parent_id || data.childrenById.has(issue.id))) ||
        (display.relations && data.relationsByItem.has(issue.id)) ||
        display.created) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {display.priority && groupBy !== "priority" && (
            <CellButton kind="priority" issue={issue} label="Priority" className="h-[22px] w-[26px] rounded-md border border-line-strong">
              <PriorityIcon value={issue.priority ?? 0} size={13} />
            </CellButton>
          )}
          {display.due && <DueChip issue={issue} />}
          {display.relations && <RelationChips issue={issue} />}
          {display.pullRequests && <PullRequestChip issue={issue} />}
          {display.subIssues && <SubIssueChips issue={issue} />}
          {display.label && category && groupBy !== "label" && (
            <CellButton kind="label" issue={issue} label="Label" className="rounded-full">
              <Pill title={category.name}>
                <LabelDot color={category.color ?? "#8a8f98"} />
                <span className="truncate">{category.name}</span>
              </Pill>
            </CellButton>
          )}
          {display.component && component && (
            <CellButton kind="component" issue={issue} label="Component" className="rounded-full">
              <Pill title={component.name}>
                <Box className="size-3 shrink-0" />
                <span className="truncate">{component.name}</span>
              </Pill>
            </CellButton>
          )}
          {display.project && groupBy !== "project" && <ProjectChip issue={issue} />}
          {display.owner && owner && (
            <CellButton kind="owner" issue={issue} label="Owner" className="rounded-full">
              <Pill title={owner.name}>
                <Building2 className="size-3 shrink-0" />
                <span className="truncate">{owner.name}</span>
              </Pill>
            </CellButton>
          )}
          {display.created && (
            <span suppressHydrationWarning className="ml-auto text-[11.5px] text-fg-subtle tabular-nums">
              {shortDate(issue.created_at)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
