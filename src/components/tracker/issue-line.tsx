"use client";

import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { isDoneStatus, issueKey } from "@/lib/tracker";
import type { Item } from "@/lib/types";
import { DueLabel } from "./due-date";
import { Avatar, PriorityIcon, StatusIcon, UnassignedIcon } from "./icons";
import { usePropertyPicker } from "./properties";
import { useTracker } from "./tracker-provider";

/** One issue in a short list inside another page: sub-issues, and a project's or initiative's issues. */
export function IssueLine({
  issue,
  onOpen,
  onRemove,
  removeLabel,
}: {
  issue: Item;
  onOpen: () => void;
  onRemove?: () => void;
  /** Accessible name of the remove button, e.g. "Remove DRA-4 from project". */
  removeLabel?: string;
}) {
  const data = useTracker();
  const openProperty = usePropertyPicker();
  const assignee = issue.assignee_id ? data.personLabel(issue.assignee_id) : null;
  return (
    <li className="group flex h-9 items-center gap-2 border-b border-line px-2 last:border-b-0 hover:bg-fg-strong/[0.025]">
      <button
        type="button"
        aria-label={`Change status (${issue.status})`}
        onClick={(event) => openProperty("status", [issue], event.currentTarget)}
        className="flex size-6 shrink-0 items-center justify-center rounded hover:bg-fg-strong/[0.06]"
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
      {onRemove && (
        <button
          type="button"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={onRemove}
          className="flex size-6 shrink-0 items-center justify-center rounded text-fg-subtle opacity-0 group-hover:opacity-100 hover:bg-fg-strong/[0.06] hover:text-fg focus-visible:opacity-100 pointer-coarse:opacity-100"
        >
          <X className="size-3.5" />
        </button>
      )}
    </li>
  );
}
