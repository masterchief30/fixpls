import { addDays, differenceInCalendarDays, format, parseISO, startOfDay } from "date-fns";
import { isDoneStatus, issueKey } from "@/lib/tracker";
import type { Item } from "@/lib/types";
import type { ProjectMilestone } from "@/lib/planning";
import { MilestoneMarker } from "./milestones";
import { StatusIcon } from "./icons";
import { useTracker } from "./tracker-provider";

type Schedule = { issue: Item; blockers: Item[]; start: Date; end: Date; late: boolean };

function scheduleIssues(issues: Item[], { relationsByItem, itemById }: ReturnType<typeof useTracker>) {
  // Include upstream work from other projects in the calculation, but only render project rows.
  const ancestors = new Set(issues);
  const blockers = new Map<Item, Item[]>();
  const successors = new Map<Item, Item[]>();
  const pending = new Map<Item, number>();
  for (const issue of ancestors) {
    const dependencies = (relationsByItem.get(issue.id) ?? [])
      .filter((entry) => entry.kind === "blocked_by")
      .map((entry) => itemById.get(entry.otherId)!);
    blockers.set(issue, dependencies);
    pending.set(issue, dependencies.length);
    for (const dependency of dependencies) {
      ancestors.add(dependency);
      const next = successors.get(dependency) ?? [];
      next.push(issue);
      successors.set(dependency, next);
    }
  }

  const today = startOfDay(new Date());
  const ready = [...ancestors].filter((issue) => !pending.get(issue));
  const scheduled = new Map<Item, Schedule>();
  for (const issue of ready) {
    const dependencies = blockers.get(issue)!;
    const due = issue.due_date ? parseISO(issue.due_date) : null;
    const created = startOfDay(parseISO(issue.created_at));
    let start = due && due < created ? due : created;
    if (dependencies.length) {
      const finishes = dependencies.map((dependency) => +scheduled.get(dependency)!.end);
      start = addDays(new Date(Math.max(...finishes)), 1);
    } else if (!due && !isDoneStatus(issue.status)) {
      start = today;
    }
    const late = !!due && due < start;
    scheduled.set(issue, { issue, blockers: dependencies, start, end: due && !late ? due : start, late });
    for (const next of successors.get(issue) ?? []) {
      const remaining = pending.get(next)! - 1;
      pending.set(next, remaining);
      if (!remaining) ready.push(next);
    }
  }

  const visible = new Set(issues);
  const rows = [...scheduled.values()].filter(({ issue }) => visible.has(issue));
  // A cycle also prevents scheduling any downstream work.
  const unresolved = issues.filter((issue) => !scheduled.has(issue));
  return { rows, unresolved, blockers };
}

const rowHeight = 48;
const barHeight = 16;

export function IssueGantt({ issues, milestones, onOpen }: {
  milestones: ProjectMilestone[];
  issues: Item[];
  onOpen: (issue: Item) => void;
}) {
  const data = useTracker();
  const { prefix } = data;
  const { rows, unresolved, blockers } = scheduleIssues(issues, data);
  const dates = milestones.map((m) => parseISO(m.target_date));
  const endpoints = [...dates, ...rows.flatMap((row) => [row.start, row.end])].map(Number);
  const first = endpoints.length ? new Date(Math.min(...endpoints)) : startOfDay(new Date());
  const last = endpoints.length ? new Date(Math.max(...endpoints)) : first;
  const offset = (date: Date) => differenceInCalendarDays(date, first);
  const days = offset(last) + 1;
  // Use the smallest timeline width to keep nearby flags in separate lanes.
  const lanes: number[] = [];
  const markers = milestones.map((milestone, index) => {
    const day = offset(dates[index]);
    const x = (day + 0.5) * 288 / days;
    let lane = lanes.findIndex((end) => end <= x);
    if (lane === -1) lane = lanes.length;
    lanes[lane] = x + 48;
    return { milestone, day, lane };
  });
  const tickCount = Math.min(days, 3);
  const ticks = Array.from({ length: tickCount }, (_, i) =>
    Math.round(i * (days - 1) / Math.max(1, tickCount - 1))
  );
  const position = (day: number) => `${100 * (day + 0.5) / days}%`;
  // Reserve room for horizontal connectors at each day boundary.
  const inset = `min(10px, ${30 / Math.max(days, 1)}%)`;
  const barStart = (date: Date) => `calc(${100 * offset(date) / days}% + ${inset})`;
  const barEnd = (date: Date) => `calc(${100 * (offset(date) + 1) / days}% - ${inset})`;
  const currentYear = new Date().getFullYear();
  const indexByIssue = new Map(rows.map((row, index) => [row.issue, index]));
  const keyFor = (issue: Item) => issueKey(prefix, issue);

  return (
    <div className="overflow-hidden rounded-lg border border-line text-xs">
      <div className="overflow-auto">
        <div className={last.getFullYear() - first.getFullYear() > 1 ? "min-w-[660px]" : "min-w-[510px]"}>
          <div className="grid grid-cols-[40%_1fr] items-center border-b border-line px-3 py-2 text-fg-muted">
            <span>Issue</span>
            <div className="relative h-4 tabular-nums">
              {ticks.map((day, index) => {
                const date = addDays(first, day);
                const previousYear = index === 0 ? currentYear : addDays(first, ticks[index - 1]).getFullYear();
                const showYear = date.getFullYear() !== previousYear;
                const padding = showYear ? 60 : 42;
                return (
                  <span
                    key={day}
                    className="absolute -translate-x-1/2 whitespace-nowrap text-fg"
                    style={{ left: `clamp(${padding}px, ${position(day)}, 100% - ${padding}px)` }}
                  >
                    {format(date, "MMMM d")}
                    {showYear && <span className="text-fg-muted">, {format(date, "yyyy")}</span>}
                  </span>
                );
              })}
            </div>
          </div>
          {markers.length > 0 && (
            <div className="grid grid-cols-[40%_1fr] items-center border-b border-line px-3 text-fg-muted">
              <span>Milestones</span>
              <div className="relative mx-px" style={{ height: lanes.length * 28 + 6 }}>
                {markers.map(({ milestone, day, lane }) => (
                  <div
                    key={milestone.id}
                    className="absolute -translate-x-1/2"
                    style={{ left: `clamp(20px, ${position(day)}, 100% - 20px)`, top: 5 + lane * 28 }}
                  >
                    <MilestoneMarker milestone={milestone} />
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="relative">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-[40%_1fr] px-3">
              <div className="relative col-start-2 mx-px">
                {markers.map(({ milestone, day }) => (
                  <div key={milestone.id} className="absolute inset-y-0 border-l border-dashed border-brand/70" style={{ left: position(day) }} />
                ))}
              </div>
            </div>
            {issuesInOrder().map((issue) => {
              const index = indexByIssue.get(issue);
              const row = index === undefined ? null : rows[index];
              const dependencies = blockers.get(issue)!;
              const offChart = dependencies.filter((item) => !indexByIssue.has(item)).map(keyFor).join(", ");
              const description = [
                keyFor(issue), issue.title, issue.status,
                dependencies.length > 0 && "Depends on " + dependencies.map((item) => keyFor(item) + " " + item.title).join(", "),
                row && "Start " + format(row.start, "PP"),
                row && "Finish " + format(row.end, "PP"),
                issue.due_date ? "Due " + format(parseISO(issue.due_date), "PP") : "Estimated duration of one day",
                !row && "Circular dependency",
              ].filter(Boolean).join(" · ");
              return (
                <button
                  key={issue.id}
                  type="button"
                  title={description}
                  aria-label={description}
                  onClick={() => onOpen(issue)}
                  className="grid h-12 w-full grid-cols-[40%_1fr] items-center border-b border-line px-3 text-left last:border-0 hover:bg-fg-strong/[0.04] focus-visible:outline-offset-[-2px]"
                >
                  <span className="flex min-w-0 items-center gap-2 pr-3">
                    <StatusIcon name={issue.status} />
                    <span className="min-w-0">
                      <span className="block truncate">{issue.title}</span>
                      <span className="block truncate text-[11px] text-fg-muted">
                        {keyFor(issue)}{offChart && " · After " + offChart}
                      </span>
                    </span>
                  </span>
                  <span className="relative flex h-full items-center border-x border-line">
                    {ticks.slice(1, -1).map((day) => (
                      <span key={day} className="absolute inset-y-0 border-l border-line" style={{ left: position(day) }} />
                    ))}
                    {row ? (
                      <span
                        className={`absolute z-10 rounded ${row.late ? "bg-amber-500" : isDoneStatus(issue.status) ? "bg-emerald-500" : "bg-indigo-500"} ${!issue.due_date ? "border border-dashed border-panel" : ""}`}
                        style={{
                          height: barHeight,
                          left: barStart(row.start),
                          right: `calc(100% - ${barEnd(row.end)})`,
                        }}
                      />
                    ) : <span className="pl-2 text-amber-600">Circular dependency</span>}
                  </span>
                </button>
              );
            })}
            {rows.length > 0 && (
              <div className="pointer-events-none absolute inset-0 grid grid-cols-[40%_1fr] px-3">
                <div aria-hidden="true" className="relative col-start-2 border-x border-transparent text-fg-muted">
                  {rows.map((row, index) => row.blockers.map((blocker) => {
                    const source = indexByIssue.get(blocker);
                    if (source === undefined) return null;
                    // Turn in the gap before the successor, clear of intervening bars.
                    const height = (index - source) * rowHeight;
                    return (
                      <div
                        key={blocker.id + row.issue.id}
                        className="absolute"
                        style={{
                          left: barEnd(rows[source].end),
                          right: `calc(100% - (${barStart(row.start)}))`,
                          top: source * rowHeight + rowHeight / 2,
                          height,
                        }}
                      >
                        <span className="absolute left-0 top-0 bottom-6 right-[calc(50%-1px)] rounded-tr-[4px] border-t-2 border-r-2 border-current" />
                        <span className="absolute bottom-0 right-0 h-[26px] left-[calc(50%-1px)] rounded-bl-[4px] border-b-2 border-l-2 border-current" />
                        <span className="absolute -left-[3px] -top-[2px] size-1.5 rounded-full bg-current" />
                        <span className="absolute -bottom-[3px] right-0 border-y-4 border-l-[6px] border-y-transparent border-l-current" />
                      </div>
                    );
                  }))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  function issuesInOrder() {
    return [...rows.map((row) => row.issue), ...unresolved];
  }
}
