"use client";

import { useCallback, useRef, useState } from "react";
import { ChevronRight, CopyMinus, Link2, OctagonAlert, Plus, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Item } from "@/lib/types";
import { RELATION_KINDS, isDoneStatus, issueKey, type RelationKind } from "@/lib/tracker";
import { StatusIcon } from "./icons";
import { usePicker, type PickerOption } from "./picker";
import { toast } from "./toaster";
import { useTracker, useTrackerActions, type RelationEntry, type TrackerData } from "./tracker-provider";

export const RELATION_STYLE: Record<RelationKind, { icon: LucideIcon; tone: string; phrase: string }> = {
  blocked_by: { icon: OctagonAlert, tone: "text-[#eb5757]", phrase: "blocked by" },
  blocks: { icon: OctagonAlert, tone: "text-[#f2994a]", phrase: "blocking" },
  related: { icon: Link2, tone: "text-fg-muted", phrase: "related to" },
  duplicate_of: { icon: CopyMinus, tone: "text-fg-muted", phrase: "a duplicate of" },
  duplicated_by: { icon: CopyMinus, tone: "text-fg-muted", phrase: "duplicated by" },
};

export function relationLabel(kind: RelationKind) {
  return RELATION_KINDS.find((k) => k.kind === kind)!.label;
}

export function RelationIcon({ kind, className }: { kind: RelationKind; className?: string }) {
  const { icon: Icon, tone } = RELATION_STYLE[kind];
  return <Icon className={cn("size-3.5", tone, className)} />;
}

/** Issues that `issues` can be related to, newest first. */
export function relationIssueOptions(data: TrackerData, issues: Item[]): PickerOption[] {
  const ids = new Set(issues.map((issue) => issue.id));
  return data.items
    .filter((item) => !ids.has(item.id) && !item.archived_at)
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
    });
}

/** Adds "each of `issues` <kind> otherId" and confirms with a toast. */
export function useAddRelation() {
  const data = useTracker();
  const { addRelation } = useTrackerActions();
  return useCallback(
    async (kind: RelationKind, issues: Item[], otherId: string) => {
      const other = data.itemById.get(otherId);
      const ok = await addRelation(
        kind,
        issues.map((issue) => issue.id),
        otherId
      );
      if (!ok || !other) return;
      const subject = issues.length === 1 ? issueKey(data.prefix, issues[0]) : `${issues.length} issues`;
      toast(`Marked ${subject} as ${RELATION_STYLE[kind].phrase} ${issueKey(data.prefix, other)}`);
    },
    [data.itemById, data.prefix, addRelation]
  );
}

/** Pickers for adding relations: choose the kind first, or go straight to choosing the issue. */
export function useRelationPicker() {
  const data = useTracker();
  const add = useAddRelation();
  const { openPicker } = usePicker();

  const pickIssue = useCallback(
    (kind: RelationKind, issues: Item[], anchor: HTMLElement) => {
      if (issues.length === 0) return;
      openPicker({
        anchor,
        placeholder: RELATION_KINDS.find((k) => k.kind === kind)!.action,
        shortcuts: false,
        width: 400,
        selected: [],
        options: relationIssueOptions(data, issues),
        onSelect: (otherId) => void add(kind, issues, otherId),
      });
    },
    [data, add, openPicker]
  );

  const pickRelation = useCallback(
    (issues: Item[], anchor: HTMLElement) => {
      openPicker({
        anchor,
        placeholder: "Add relation…",
        selected: [],
        options: RELATION_KINDS.filter((k) => issues.length === 1 || k.kind !== "duplicated_by").map((k) => {
          const { icon: Icon, tone } = RELATION_STYLE[k.kind];
          return { value: k.kind, label: k.action.replace("…", ""), icon: <Icon className={cn("size-3.5", tone)} /> };
        }),
        // The picker closes after this returns; open the issue step once it has.
        onSelect: (kind) => requestAnimationFrame(() => pickIssue(kind as RelationKind, issues, anchor)),
      });
    },
    [openPicker, pickIssue]
  );

  return { pickIssue, pickRelation };
}

/** Relations of `issue`, grouped by kind in the order of RELATION_KINDS. */
export function groupedRelations(entries: RelationEntry[]) {
  return RELATION_KINDS.map(({ kind }) => ({ kind, entries: entries.filter((e) => e.kind === kind) })).filter(
    (group) => group.entries.length > 0
  );
}

export function RelationsSection({ issue, onOpenIssue }: { issue: Item; onOpenIssue: (issue: Item) => void }) {
  const data = useTracker();
  const { removeRelation } = useTrackerActions();
  const { pickRelation } = useRelationPicker();
  const [collapsed, setCollapsed] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const entries = data.relationsByItem.get(issue.id) ?? [];
  if (entries.length === 0) return null;

  return (
    <section className="mt-8">
      <div className="mb-1.5 flex h-8 items-center gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          className="-ml-1.5 flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[13px] font-medium text-fg-strong hover:bg-fg-strong/[0.04]"
        >
          <ChevronRight className={cn("size-3.5 text-fg-subtle transition-transform", !collapsed && "rotate-90")} />
          Relations
        </button>
        <span className="text-[12px] text-fg-subtle tabular-nums">{entries.length}</span>
        <div className="flex-1" />
        <button
          ref={addRef}
          type="button"
          aria-label="Add relation"
          title="Add relation"
          onClick={() => addRef.current && pickRelation([issue], addRef.current)}
          className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
        >
          <Plus className="size-4" />
        </button>
      </div>
      {!collapsed && (
        <div className="space-y-3">
          {groupedRelations(entries).map((group) => {
            const { icon: Icon, tone } = RELATION_STYLE[group.kind];
            return (
              <div key={group.kind}>
                <p className="mb-1 flex items-center gap-1.5 text-[12px] text-fg-subtle">
                  <Icon className={cn("size-3", tone)} />
                  {relationLabel(group.kind)}
                </p>
                <ul className="overflow-hidden rounded-lg border border-line">
                  {group.entries.map((entry) => {
                    const other = data.itemById.get(entry.otherId)!;
                    const key = issueKey(data.prefix, other);
                    return (
                      <li
                        key={entry.relation.id}
                        className="group flex h-9 items-center gap-2 border-b border-line px-2 last:border-b-0 hover:bg-fg-strong/[0.025]"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenIssue(other)}
                          className="flex h-full min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <StatusIcon name={other.status} />
                          <span className="w-[52px] shrink-0 text-[12.5px] text-fg-subtle tabular-nums">{key}</span>
                          <span
                            className={cn(
                              "min-w-0 flex-1 truncate text-[13px]",
                              isDoneStatus(other.status) ? "text-fg-muted" : "text-fg-strong"
                            )}
                          >
                            {other.title}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${relationLabel(group.kind).toLowerCase()} ${key}`}
                          title="Remove relation"
                          onClick={() => void removeRelation(entry.relation)}
                          className="flex size-6 shrink-0 items-center justify-center rounded text-fg-subtle opacity-0 group-hover:opacity-100 hover:bg-fg-strong/[0.06] hover:text-fg focus-visible:opacity-100 pointer-coarse:opacity-100"
                        >
                          <X className="size-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** "Blocked" and "Blocking" chips for list rows and board cards; finished issues don't count. */
export function RelationChips({ issue }: { issue: Item }) {
  const data = useTracker();
  const entries = data.relationsByItem.get(issue.id);
  if (!entries || isDoneStatus(issue.status)) return null;
  const open = (kind: RelationKind) =>
    entries
      .filter((e) => e.kind === kind)
      .map((e) => data.itemById.get(e.otherId)!)
      .filter((other) => !isDoneStatus(other.status));
  const chips = (["blocked_by", "blocks"] as const)
    .map((kind) => ({ kind, others: open(kind) }))
    .filter((chip) => chip.others.length > 0);
  if (chips.length === 0) return null;

  return (
    <>
      {chips.map(({ kind, others }) => {
        const { icon: Icon, tone } = RELATION_STYLE[kind];
        const keys = others.map((other) => issueKey(data.prefix, other)).join(", ");
        return (
          <span
            key={kind}
            title={`${relationLabel(kind)} ${keys}`}
            className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full border border-line-strong px-1.5 text-[11.5px] text-fg-muted"
          >
            <Icon className={cn("size-3", tone)} />
            {others.length > 1 ? others.length : issueKey(data.prefix, others[0])}
          </span>
        );
      })}
    </>
  );
}
