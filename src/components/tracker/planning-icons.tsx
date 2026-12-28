import { Activity, Circle, CircleCheck, CirclePlay, FileText, FolderKanban, Target } from "lucide-react";
import { cn } from "@/lib/utils";
import type { InitiativeStatus, ProjectStatus } from "@/lib/types";

export function ProjectIcon({ className }: { className?: string }) {
  return <FolderKanban className={cn("size-3.5 shrink-0", className)} aria-hidden />;
}

export function InitiativeIcon({ className }: { className?: string }) {
  return <Target className={cn("size-3.5 shrink-0", className)} aria-hidden />;
}

export function DocumentIcon({ className }: { className?: string }) {
  return <FileText className={cn("size-3.5 shrink-0", className)} aria-hidden />;
}

const PROJECT_STATUS_STYLE = {
  on_track: { icon: Activity, tone: "text-emerald-500" },
  at_risk: { icon: Activity, tone: "text-amber-500" },
  off_track: { icon: Activity, tone: "text-red-500" },
} as const satisfies Record<ProjectStatus, unknown>;

export function ProjectStatusIcon({ status, className }: { status: ProjectStatus; className?: string }) {
  const { icon: Icon, tone } = PROJECT_STATUS_STYLE[status] ?? PROJECT_STATUS_STYLE.on_track;
  return <Icon className={cn("size-3.5 shrink-0", tone, className)} aria-hidden />;
}

const INITIATIVE_STATUS_STYLE = {
  planned: { icon: Circle, tone: "text-fg-muted" },
  active: { icon: CirclePlay, tone: "text-[#f2c94c]" },
  completed: { icon: CircleCheck, tone: "text-[#4cb782]" },
} as const satisfies Record<InitiativeStatus, unknown>;

export function InitiativeStatusIcon({ status, className }: { status: InitiativeStatus; className?: string }) {
  const { icon: Icon, tone } = INITIATIVE_STATUS_STYLE[status] ?? INITIATIVE_STATUS_STYLE.planned;
  return <Icon className={cn("size-3.5 shrink-0", tone, className)} aria-hidden />;
}
