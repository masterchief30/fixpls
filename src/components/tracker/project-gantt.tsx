"use client";

import { useCallback, useRef, useState } from "react";
import {
  addDays,
  addMonths,
  addQuarters,
  addWeeks,
  differenceInCalendarDays,
  format,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfQuarter,
  startOfWeek,
} from "date-fns";
import { OctagonAlert } from "lucide-react";
import {
  isProjectComplete,
  orderProjectsByDependencies,
  projectDependenciesOf,
  progressOf,
} from "@/lib/planning";
import type { Item, Project } from "@/lib/types";
import { ProjectStatusIcon } from "./planning-icons";
import { useTracker } from "./tracker-provider";

const ROW_HEIGHT = 52;
const BAR_HEIGHT = 18;
const LABEL_COL_PX = 260;

type ZoomLevel = "fit" | "week" | "month" | "quarter";

const ZOOM_OPTIONS: { value: ZoomLevel; label: string; dayWidth: number | null }[] = [
  { value: "fit", label: "Fit", dayWidth: null },
  { value: "week", label: "Week", dayWidth: 32 },
  { value: "month", label: "Month", dayWidth: 14 },
  { value: "quarter", label: "Quarter", dayWidth: 5 },
];

interface ScheduledProject {
  project: Project;
  start: Date;
  end: Date;
  complete: boolean;
  isBlocked: boolean;
  hasConflict: boolean;
  estimated: boolean;
  progressText: string;
  blockers: Project[];
}

interface TimelineTick {
  day: number;
  label: string;
  year?: string;
}

function scheduleProjects(
  projects: Project[],
  issuesByProject: Map<string, Item[]>,
  data: ReturnType<typeof useTracker>,
  today: Date
) {
  const ordered = orderProjectsByDependencies(projects, data.projectDependencies);
  const byId = new Map(ordered.map((project) => [project.id, project]));
  const scheduled = new Map<string, ScheduledProject>();

  for (const project of ordered) {
    const summary = projectDependenciesOf(project.id, data.projects, data.projectDependencies, issuesByProject);
    const issues = issuesByProject.get(project.id) ?? [];
    const progress = progressOf(issues);
    const complete = isProjectComplete(issues);
    const visibleBlockers = summary.blockedBy
      .map((entry) => byId.get(entry.project.id))
      .filter((p): p is Project => Boolean(p));

    const blockerEnds = visibleBlockers
      .map((blocker) => scheduled.get(blocker.id)?.end)
      .filter((date): date is Date => Boolean(date));
    const afterBlockers = blockerEnds.length > 0 ? addDays(new Date(Math.max(...blockerEnds.map(Number))), 1) : null;

    const explicitStart = project.start_date ? parseISO(project.start_date) : null;
    const explicitEnd = project.target_date ? parseISO(project.target_date) : null;
    const estimated = !explicitStart || !explicitEnd;

    let start: Date;
    let end: Date;
    if (explicitStart && explicitEnd) {
      start = explicitStart;
      end = explicitEnd < explicitStart ? explicitStart : explicitEnd;
    } else if (explicitEnd) {
      const fallbackStart = afterBlockers ?? startOfDay(parseISO(project.created_at));
      start = fallbackStart <= explicitEnd ? fallbackStart : explicitEnd;
      end = explicitEnd;
    } else if (explicitStart) {
      start = explicitStart;
      end = explicitStart;
    } else {
      start = afterBlockers ?? today;
      end = start;
    }

    scheduled.set(project.id, {
      project,
      start,
      end,
      complete,
      isBlocked: summary.isBlocked,
      hasConflict: summary.dateConflicts.length > 0 || (!!explicitStart && !!explicitEnd && explicitEnd < explicitStart),
      estimated,
      progressText: `${progress.done}/${progress.total}`,
      blockers: visibleBlockers,
    });
  }

  return ordered.map((project) => scheduled.get(project.id)!);
}

function buildTicks(first: Date, last: Date, days: number, zoom: ZoomLevel, currentYear: number): TimelineTick[] {
  const offset = (date: Date) => differenceInCalendarDays(date, first);

  if (zoom === "fit") {
    const tickCount = Math.min(days, 4);
    const tickDays = Array.from({ length: tickCount }, (_, i) =>
      Math.round((i * (days - 1)) / Math.max(1, tickCount - 1))
    );
    return tickDays.map((day, index) => {
      const date = addDays(first, day);
      const previousYear = index === 0 ? currentYear : addDays(first, tickDays[index - 1]).getFullYear();
      return {
        day,
        label: format(date, "MMM d"),
        year: date.getFullYear() !== previousYear ? format(date, "yyyy") : undefined,
      };
    });
  }

  const ticks: TimelineTick[] = [];
  let cursor: Date;
  let step: (d: Date) => Date;

  if (zoom === "week") {
    cursor = startOfWeek(first, { weekStartsOn: 1 });
    if (cursor < first) cursor = addWeeks(cursor, 1);
    step = (d) => addWeeks(d, 1);
  } else if (zoom === "month") {
    cursor = startOfMonth(first);
    if (cursor < first) cursor = addMonths(cursor, 1);
    step = (d) => addMonths(d, 1);
  } else {
    cursor = startOfQuarter(first);
    if (cursor < first) cursor = addQuarters(cursor, 1);
    step = (d) => addQuarters(d, 1);
  }

  let previousYear = currentYear;
  while (cursor <= last) {
    const day = offset(cursor);
    if (day >= 0 && day < days) {
      const year = cursor.getFullYear();
      const showYear = year !== previousYear || (zoom === "quarter" && ticks.length === 0);
      const label =
        zoom === "week"
          ? format(cursor, "MMM d")
          : zoom === "month"
            ? format(cursor, "MMM")
            : `Q${Math.floor(cursor.getMonth() / 3) + 1}`;
      ticks.push({
        day,
        label,
        year: showYear ? format(cursor, "yyyy") : undefined,
      });
      previousYear = year;
    }
    cursor = step(cursor);
  }

  if (ticks.length === 0) {
    ticks.push({
      day: 0,
      label: format(first, "MMM d"),
      year: first.getFullYear() !== currentYear ? format(first, "yyyy") : undefined,
    });
  }
  return ticks;
}

export function ProjectGantt({
  projects,
  issuesByProject,
  onOpen,
}: {
  projects: Project[];
  issuesByProject: Map<string, Item[]>;
  onOpen: (id: string) => void;
}) {
  const data = useTracker();
  const [zoom, setZoom] = useState<ZoomLevel>("fit");
  const scrollRef = useRef<HTMLDivElement>(null);
  const today = startOfDay(new Date());
  const rows = scheduleProjects(projects, issuesByProject, data, today);

  // Include today with a small margin so the Today marker is always visible and bars have breathing room.
  const endpoints = [...rows.flatMap((row) => [row.start, row.end]), today].map(Number);
  const minDate = endpoints.length ? new Date(Math.min(...endpoints)) : today;
  const maxDate = endpoints.length ? new Date(Math.max(...endpoints)) : today;
  const padDays = zoom === "quarter" ? 14 : zoom === "month" ? 5 : 2;
  const first = addDays(minDate, -padDays);
  const last = addDays(maxDate, padDays);
  const offset = (date: Date) => differenceInCalendarDays(date, first);
  const days = Math.max(1, offset(last) + 1);
  const todayDay = offset(today);
  const currentYear = today.getFullYear();
  const ticks = buildTicks(first, last, days, zoom, currentYear);

  const zoomConfig = ZOOM_OPTIONS.find((option) => option.value === zoom)!;
  const trackWidth = zoomConfig.dayWidth ? Math.max(480, days * zoomConfig.dayWidth) : null;
  const position = (day: number) => `${(100 * (day + 0.5)) / days}%`;
  const inset = trackWidth ? "3px" : `min(8px, ${24 / Math.max(days, 1)}%)`;
  const barStart = (date: Date) => `calc(${(100 * offset(date)) / days}% + ${inset})`;
  const barEnd = (date: Date) => `calc(${(100 * (offset(date) + 1)) / days}% - ${inset})`;
  const indexById = new Map(rows.map((row, index) => [row.project.id, index]));

  const scrollToToday = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const timelineWidth = Math.max(0, el.scrollWidth - LABEL_COL_PX);
    const todayX = LABEL_COL_PX + ((todayDay + 0.5) / days) * timelineWidth;
    const viewportTimeline = Math.max(0, el.clientWidth - LABEL_COL_PX);
    el.scrollTo({
      left: Math.max(0, todayX - LABEL_COL_PX - viewportTimeline / 2),
      behavior: "smooth",
    });
  }, [todayDay, days]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 pb-20 sm:px-6">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Timeline zoom" className="inline-flex rounded-md border border-line p-0.5">
            {ZOOM_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={zoom === option.value}
                onClick={() => setZoom(option.value)}
                className="rounded px-2.5 py-0.5 text-[12px] text-fg-muted hover:text-fg aria-pressed:bg-fg-strong/[0.08] aria-pressed:text-fg-strong"
              >
                {option.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={scrollToToday}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2.5 text-[12px] text-fg-muted hover:bg-fg-strong/[0.04] hover:text-fg"
          >
            <span className="size-1.5 rounded-full bg-brand" />
            Today
          </button>
        </div>
        <div className="hidden items-center gap-3 text-[11.5px] text-fg-subtle sm:flex">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-sm bg-indigo-500" />
            On track
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-sm bg-[#eb5757]/80" />
            Blocked
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-sm bg-amber-500" />
            Overlap / At risk
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-sm bg-emerald-500" />
            Complete
          </span>
        </div>
      </div>
      <div className="overflow-hidden rounded-lg border border-line text-xs">
        <div ref={scrollRef} className="overflow-x-auto">
          <div
            style={trackWidth ? { width: LABEL_COL_PX + trackWidth } : undefined}
            className={trackWidth ? undefined : last.getFullYear() - first.getFullYear() > 1 ? "min-w-[700px]" : "min-w-[600px]"}
          >
            <div
              className="grid items-center border-b border-line bg-elevated text-fg-muted"
              style={{ gridTemplateColumns: `${LABEL_COL_PX}px 1fr` }}
            >
              <span className="sticky left-0 z-20 border-r border-line bg-elevated px-3 py-2 font-medium text-fg-muted">
                Project
              </span>
              <div className="relative h-10 tabular-nums">
                {ticks.map((tick) => {
                  const padding = tick.year ? 46 : 28;
                  return (
                    <span
                      key={tick.day}
                      className="absolute top-1.5 -translate-x-1/2 whitespace-nowrap text-fg"
                      style={{
                        left:
                          zoom === "fit"
                            ? `clamp(${padding}px, ${position(tick.day)}, 100% - ${padding}px)`
                            : position(tick.day),
                      }}
                    >
                      {tick.label}
                      {tick.year && <span className="text-fg-muted"> {tick.year}</span>}
                    </span>
                  );
                })}
                <span
                  aria-label={`Today, ${format(today, "PP")}`}
                  title={`Today · ${format(today, "PP")}`}
                  className="pointer-events-none absolute bottom-0.5 z-10 -translate-x-1/2 rounded bg-brand px-1.5 py-px text-[10px] font-medium text-white shadow-xs"
                  style={{ left: `clamp(22px, ${position(todayDay)}, 100% - 22px)` }}
                >
                  Today
                </span>
              </div>
            </div>
            <div className="relative">
              {rows.map((row) => {
                const { project } = row;
                const barTone = row.complete
                  ? "bg-emerald-500"
                  : row.hasConflict
                    ? "bg-amber-500"
                    : row.isBlocked
                      ? "bg-[#eb5757]/80"
                      : project.status === "off_track"
                        ? "bg-red-500"
                        : project.status === "at_risk"
                          ? "bg-amber-500"
                          : "bg-indigo-500";
                const description = [
                  project.name,
                  row.isBlocked && "Blocked",
                  row.hasConflict && "Schedule overlap",
                  project.start_date && `Start ${format(parseISO(project.start_date), "PP")}`,
                  project.target_date && `Due ${format(parseISO(project.target_date), "PP")}`,
                  `${row.progressText} issues done`,
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <button
                    key={project.id}
                    type="button"
                    title={description}
                    aria-label={description}
                    onClick={() => onOpen(project.id)}
                    style={{ height: ROW_HEIGHT, gridTemplateColumns: `${LABEL_COL_PX}px 1fr` }}
                    className="group grid w-full items-center border-b border-line text-left last:border-0 hover:bg-focus focus-visible:outline-offset-[-2px]"
                  >
                    <span className="sticky left-0 z-20 flex h-full min-w-0 items-center gap-2 border-r border-line bg-panel px-3 group-hover:bg-focus">
                      <ProjectStatusIcon status={project.status} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-medium text-fg-strong">{project.name}</span>
                          {row.isBlocked && <OctagonAlert className="size-3 shrink-0 text-[#eb5757]" />}
                        </span>
                        <span className="block truncate text-[11px] text-fg-muted tabular-nums">
                          {row.progressText}
                          {project.start_date || project.target_date
                            ? ` · ${project.start_date ? format(parseISO(project.start_date), "MMM d") : "…"} → ${
                                project.target_date ? format(parseISO(project.target_date), "MMM d") : "…"
                              }`
                            : " · No dates"}
                        </span>
                      </span>
                    </span>
                    <span className="relative flex h-full items-center">
                      {ticks.map((tick) => (
                        <span
                          key={tick.day}
                          className="absolute inset-y-0 border-l border-line/70"
                          style={{ left: position(tick.day) }}
                        />
                      ))}
                      <span
                        className={`absolute z-10 rounded ${barTone} ${row.estimated ? "border border-dashed border-panel opacity-85" : ""}`}
                        style={{
                          height: BAR_HEIGHT,
                          left: barStart(row.start),
                          right: `calc(100% - ${barEnd(row.end)})`,
                        }}
                      />
                    </span>
                  </button>
                );
              })}
              {/* Today vertical marker line + dependency connectors */}
              <div
                className="pointer-events-none absolute inset-0 grid"
                style={{ gridTemplateColumns: `${LABEL_COL_PX}px 1fr` }}
              >
                <div aria-hidden="true" className="relative col-start-2">
                  <div
                    className="absolute inset-y-0 z-[15] border-l-2 border-brand/80"
                    style={{ left: position(todayDay) }}
                  />
                  {rows.map((row, index) =>
                    row.blockers.map((blocker) => {
                      const source = indexById.get(blocker.id);
                      if (source === undefined || source >= index) return null;
                      const sourceRow = rows[source];
                      const height = (index - source) * ROW_HEIGHT;
                      const overlaps = offset(row.start) <= offset(sourceRow.end);
                      const conflictTone = !sourceRow.complete && row.start < sourceRow.end ? "text-amber-500" : "text-fg-muted";
                      if (overlaps) {
                        return (
                          <div
                            key={`${blocker.id}-${row.project.id}`}
                            className={`absolute z-[12] ${conflictTone}`}
                            style={{
                              left: barStart(row.start),
                              right: `calc(100% - (${barEnd(sourceRow.end)}))`,
                              top: source * ROW_HEIGHT + ROW_HEIGHT / 2,
                              height,
                            }}
                          >
                            <span className="absolute right-0 top-0 bottom-6 border-r-2 border-current" />
                            <span className="absolute right-0 left-0 bottom-6 border-b-2 border-current" />
                            <span className="absolute left-0 bottom-0 h-6 border-l-2 border-current" />
                            <span className="absolute -right-[3px] -top-[2px] size-1.5 rounded-full bg-current" />
                            <span className="absolute -left-[3px] bottom-0 border-x-4 border-t-[6px] border-x-transparent border-t-current" />
                          </div>
                        );
                      }
                      return (
                        <div
                          key={`${blocker.id}-${row.project.id}`}
                          className={`absolute z-[12] ${conflictTone}`}
                          style={{
                            left: barEnd(sourceRow.end),
                            right: `calc(100% - (${barStart(row.start)}))`,
                            top: source * ROW_HEIGHT + ROW_HEIGHT / 2,
                            height,
                          }}
                        >
                          <span className="absolute left-0 top-0 bottom-6 right-[calc(50%-1px)] rounded-tr-[4px] border-t-2 border-r-2 border-current" />
                          <span className="absolute bottom-0 right-0 h-[26px] left-[calc(50%-1px)] rounded-bl-[4px] border-b-2 border-l-2 border-current" />
                          <span className="absolute -left-[3px] -top-[2px] size-1.5 rounded-full bg-current" />
                          <span className="absolute -bottom-[3px] right-0 border-y-4 border-l-[6px] border-y-transparent border-l-current" />
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
