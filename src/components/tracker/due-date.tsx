import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Item } from "@/lib/types";
import { dueState, formatDue, relativeDue } from "@/lib/tracker";

export function dueTone(issue: Pick<Item, "due_date" | "status">) {
  const state = dueState(issue);
  return state === "overdue" ? "text-[#eb5757]" : state === "soon" ? "text-[#f2994a]" : "text-fg-muted";
}

export function dueTitle(issue: Pick<Item, "due_date" | "status">) {
  if (!issue.due_date) return "No due date";
  const relative = relativeDue(issue.due_date);
  return `Due ${formatDue(issue.due_date)} (${dueState(issue) === "overdue" ? `overdue, ${relative.toLowerCase()}` : relative})`;
}

/** Icon and date, coloured red when overdue and amber when due today or tomorrow. */
export function DueLabel({ issue, className }: { issue: Pick<Item, "due_date" | "status">; className?: string }) {
  if (!issue.due_date) return null;
  return (
    <span suppressHydrationWarning className={cn("inline-flex items-center gap-1 tabular-nums", dueTone(issue), className)}>
      <CalendarDays className="size-3.5 shrink-0" />
      <span suppressHydrationWarning>{formatDue(issue.due_date)}</span>
    </span>
  );
}
