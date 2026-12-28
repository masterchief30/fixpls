"use client";

import { useState } from "react";
import { format, parseISO } from "date-fns";
import { Plus, Trash2 } from "lucide-react";
import { Popover } from "@base-ui/react/popover";
import { issueKey } from "@/lib/tracker";
import type { Item, Milestone } from "@/lib/types";
import type { ProjectMilestone } from "@/lib/planning";
import { MilestoneDiamond, MilestoneSummary } from "./milestone-progress";
import { Button } from "@/components/ui/button";
import { IconButton } from "./editable";
import { ProgressLabel, SectionHeader } from "./planning-ui";
import { useTracker, useTrackerActions } from "./tracker-provider";

export function MilestoneMarker({ milestone }: { milestone: ProjectMilestone }) {
  const { prefix } = useTracker();
  const { name, target_date, description, status, progress, members } = milestone;
  const date = format(parseISO(target_date), "PP");
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={80}
        aria-label={`${name}, ${date}, ${status}, ${progress.done} of ${progress.total} issues done`}
        className="inline-flex h-6 items-center gap-1 rounded-full border border-brand/30 bg-panel px-1.5 text-[11px] font-medium text-fg tabular-nums shadow-sm hover:bg-overlay focus-visible:ring-2 focus-visible:ring-brand"
      >
        <MilestoneDiamond milestone={milestone} />
        {progress.total}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" sideOffset={7} collisionPadding={8} className="z-[65]">
          <Popover.Popup className="max-h-[min(320px,var(--available-height))] w-64 overflow-auto rounded-lg border border-line-strong bg-overlay p-3 text-xs text-fg shadow-xl">
            <div className="text-fg-muted">{date}</div>
            <div className="mt-1 font-medium break-words text-fg-strong">{name}</div>
            {description && <p className="mt-1.5 whitespace-pre-wrap break-words text-fg-muted">{description}</p>}
            <div className="mt-3 flex items-center justify-between gap-2">
              {status} · {milestone.percent}%
              <ProgressLabel progress={progress} />
            </div>
            {members.length > 0 && (
              <ul className="mt-2 space-y-1 border-t border-line pt-2">
                {members.map((issue) => (
                  <li key={issue.id} className="break-words">
                    <span className="text-fg-muted">{issueKey(prefix, issue)}</span> {issue.title}
                  </li>
                ))}
              </ul>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function MilestonesSection({ projectId, milestones, issues }: {
  projectId: string;
  milestones: ProjectMilestone[];
  issues: Item[];
}) {
  const [editing, setEditing] = useState<Milestone | "new" | null>(null);
  return (
    <section className="mt-8">
      <SectionHeader title="Milestones">
        {!editing && <IconButton label="Create milestone" onClick={() => setEditing("new")}>
          <Plus className="size-4" />
        </IconButton>}
      </SectionHeader>
      {milestones.map((milestone) => (
        <div key={milestone.id}>
          {editing !== "new" && editing?.id === milestone.id ? (
            <MilestoneEditor projectId={projectId} milestone={milestone} issues={issues} onClose={() => setEditing(null)} />
          ) : (
            <button
              type="button"
              title={[milestone.status, milestone.description].filter(Boolean).join(" · ")}
              onClick={() => setEditing(milestone)}
              disabled={!!editing}
              className="-mx-2 flex h-9 w-[calc(100%+1rem)] items-center gap-2.5 rounded-md px-2 text-left text-[13px] enabled:hover:bg-fg-strong/[0.04]"
            >
              <MilestoneSummary milestone={milestone} />
            </button>
          )}
        </div>
      ))}
      {editing === "new" ? (
        <MilestoneEditor projectId={projectId} milestone={null} issues={issues} onClose={() => setEditing(null)} />
      ) : !milestones.length && (
        <button type="button" onClick={() => setEditing("new")} className="py-1 text-xs text-fg-muted hover:text-fg">
          Add a milestone
        </button>
      )}
    </section>
  );
}

function MilestoneEditor({ projectId, milestone, issues, onClose }: {
  projectId: string;
  milestone: Milestone | null;
  issues: Item[];
  onClose: () => void;
}) {
  const { milestones, prefix } = useTracker();
  const { saveMilestone, deleteMilestone, updateIssues } = useTrackerActions();
  const [id, setId] = useState(milestone?.id ?? null);
  const [name, setName] = useState(milestone?.name ?? "");
  const [description, setDescription] = useState(milestone?.description ?? "");
  const [date, setDate] = useState(milestone?.target_date ?? "");
  const [changes, setChanges] = useState(new Map<string, boolean>());
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const field = "mt-1 block w-full rounded-md border border-line-strong bg-panel px-2.5 py-2 text-[13px] text-fg outline-none focus:border-brand";
  const available = issues.filter((issue) => !issue.archived_at);
  const save = async () => {
    setBusy(true);
    const saved = await saveMilestone(projectId, id, { name: name.trim(), description: description.trim(), target_date: date });
    if (saved) {
      setId(saved.id);
      const updates = available.filter((issue) =>
        changes.has(issue.id) && changes.get(issue.id) !== (issue.milestone_id === saved.id)
      ).map((issue) => ({
        id: issue.id, patch: { milestone_id: changes.get(issue.id) ? saved.id : null },
      }));
      if (await updateIssues(updates)) onClose();
    }
    setBusy(false);
  };

  return (
    <div
      className="my-1 rounded-lg bg-fg-strong/[0.025] p-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 motion-safe:duration-200"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      {deleting && id ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-auto text-xs">Delete {name}? Issues stay in the project.</span>
          <Button variant="outline" disabled={busy} onClick={() => setDeleting(false)}>Cancel</Button>
          <Button variant="destructive" disabled={busy} onClick={async () => {
            setBusy(true);
            if (await deleteMilestone(id)) onClose();
            setBusy(false);
          }}>Delete milestone</Button>
        </div>
      ) : (
        <form className="space-y-3 text-xs text-fg-muted" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <div className="flex flex-wrap gap-3">
            <label className="min-w-32 flex-1">Name
              <input autoFocus placeholder="Milestone name" required className={field} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="block">Target date
              <input required type="date" className={field} value={date} onChange={(event) => setDate(event.target.value)} />
            </label>
          </div>
          <label className="block">Description
            <textarea className={field} rows={2} value={description} onChange={(event) => setDescription(event.target.value)} />
          </label>
          <fieldset>
            <legend className="mb-1">Project issues</legend>
            <div className="max-h-44 overflow-y-auto rounded-md border border-line">
              {available.length === 0 && <p className="p-2">No issues yet</p>}
              {available.map((issue) => {
                const other = milestones.find((m) => m.id === issue.milestone_id && m.id !== id);
                return (
                  <label key={issue.id} className="flex cursor-pointer items-center gap-2 px-2.5 py-2 hover:bg-fg-strong/[0.04]">
                    <input
                      type="checkbox"
                      className="accent-brand"
                      checked={changes.get(issue.id) ?? (!!id && issue.milestone_id === id)}
                      onChange={(event) => setChanges(new Map(changes).set(issue.id, event.target.checked))}
                    />
                    <span className="shrink-0">{issueKey(prefix, issue)}</span>
                    <span className="min-w-0 truncate text-fg">{issue.title}</span>
                    {other && <span className="max-w-28 truncate" title={other.name}>{other.name}</span>}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div className="flex justify-end gap-2">
            {id && <Button type="button" variant="ghost" aria-label="Delete milestone" className="mr-auto" disabled={busy} onClick={() => setDeleting(true)}><Trash2 /></Button>}
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !name.trim() || !date}>{busy ? "Saving…" : id ? "Save changes" : "Create milestone"}</Button>
          </div>
        </form>
      )}
    </div>
  );
}
