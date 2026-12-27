"use client";

import type { ReactNode } from "react";
import { Box, Building2, CalendarDays, CircleDashed, ListTree, SignalHigh, Tag, Trash2, UserRound, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Kbd } from "./icons";
import { ProjectIcon } from "./planning-icons";
import type { PropertyKind } from "./properties";

const ACTIONS: { kind: PropertyKind; label: string; icon: ReactNode; shortcut?: string; wide?: boolean }[] = [
  { kind: "status", label: "Status", icon: <CircleDashed className="size-3.5" />, shortcut: "S" },
  { kind: "priority", label: "Priority", icon: <SignalHigh className="size-3.5" />, shortcut: "P" },
  { kind: "assignee", label: "Assignee", icon: <UserRound className="size-3.5" />, shortcut: "A" },
  { kind: "label", label: "Label", icon: <Tag className="size-3.5" />, shortcut: "L" },
  { kind: "project", label: "Project", icon: <ProjectIcon /> },
  { kind: "due", label: "Due date", icon: <CalendarDays className="size-3.5" /> },
  { kind: "parent", label: "Parent", icon: <ListTree className="size-3.5" />, wide: true },
  { kind: "component", label: "Component", icon: <Box className="size-3.5" />, wide: true },
  { kind: "owner", label: "Owner", icon: <Building2 className="size-3.5" />, wide: true },
];

export function BulkBar({
  count,
  canDelete,
  onClear,
  onPick,
  onDelete,
}: {
  count: number;
  canDelete: boolean;
  onClear: () => void;
  onPick: (kind: PropertyKind, anchor: HTMLElement) => void;
  onDelete: () => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-2 sm:bottom-5">
      <div
        role="toolbar"
        aria-label={`${count} selected issues`}
        className="pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-line-strong bg-overlay p-1 text-[12.5px] shadow-[0_12px_40px_rgba(0,0,0,0.55)] animate-in fade-in-0 slide-in-from-bottom-2"
      >
        <span className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-dashed border-line-strong pr-1 pl-2 text-fg-strong">
          <span className="tabular-nums">{count}</span> selected
          <button
            type="button"
            onClick={onClear}
            aria-label="Clear selection"
            title="Clear selection (Esc)"
            className="flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-fg-strong/[0.06] hover:text-fg"
          >
            <X className="size-3.5" />
          </button>
        </span>
        <span className="mx-1 h-4 w-px shrink-0 bg-line-strong" aria-hidden />
        {ACTIONS.map((action) => (
          <button
            key={action.kind}
            type="button"
            data-bulk-prop={action.kind}
            onClick={(event) => onPick(action.kind, event.currentTarget)}
            title={action.shortcut ? `${action.label} (${action.shortcut})` : action.label}
            className={cn(
              "h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-fg-muted hover:bg-fg-strong/[0.06] hover:text-fg",
              action.wide ? "hidden lg:flex" : "flex"
            )}
          >
            {action.icon}
            <span className="hidden sm:inline">{action.label}</span>
            {action.shortcut && <Kbd className="hidden h-4 min-w-4 text-[10px] md:inline-flex">{action.shortcut}</Kbd>}
          </button>
        ))}
        {canDelete && (
          <>
            <span className="mx-1 h-4 w-px shrink-0 bg-line-strong" aria-hidden />
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Delete ${count} issues`}
              title="Delete"
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-[#eb5757]/15 hover:text-[#eb5757]"
            >
              <Trash2 className="size-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
