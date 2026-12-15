"use client";

import { useState } from "react";
import { ChevronRight, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { pullRequestRef, type PullRequestState } from "@/lib/github";
import type { Item, PullRequest } from "@/lib/types";
import { useTracker, useTrackerActions } from "./tracker-provider";

export const PULL_REQUEST_STATE: Record<PullRequestState, { label: string; color: string; icon: typeof GitPullRequest }> = {
  open: { label: "Open", color: "#4cb782", icon: GitPullRequest },
  draft: { label: "Draft", color: "#8a8f98", icon: GitPullRequestDraft },
  merged: { label: "Merged", color: "#a371f7", icon: GitMerge },
  closed: { label: "Closed", color: "#eb5757", icon: GitPullRequestClosed },
};

export function PullRequestIcon({ state, className }: { state: PullRequestState; className?: string }) {
  const { icon: Icon, color } = PULL_REQUEST_STATE[state];
  return <Icon className={cn("size-3.5 shrink-0", className)} style={{ color }} />;
}

function describe(pr: PullRequest) {
  const parts = [pullRequestRef(pr), pr.author && `by ${pr.author}`, pr.branch && `from ${pr.branch}`].filter(Boolean);
  const effect = pr.closes ? "Merging it completes this issue." : "Linked only: merging it won't complete this issue.";
  return `${parts.join(" ")}\n${effect}`;
}

export function PullRequestsSection({ issue }: { issue: Item }) {
  const data = useTracker();
  const { unlinkPullRequest } = useTrackerActions();
  const [collapsed, setCollapsed] = useState(false);
  const pullRequests = data.pullRequestsByItem.get(issue.id) ?? [];
  if (pullRequests.length === 0) return null;

  return (
    <section className="mt-8">
      <div className="mb-1.5 flex h-8 items-center gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          className="-ml-1.5 flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[13px] font-medium text-fg-strong hover:bg-white/[0.04]"
        >
          <ChevronRight className={cn("size-3.5 text-fg-subtle transition-transform", !collapsed && "rotate-90")} />
          Pull requests
        </button>
        <span className="text-[12px] text-fg-subtle tabular-nums">{pullRequests.length}</span>
      </div>
      {!collapsed && (
        <ul className="overflow-hidden rounded-lg border border-line">
          {pullRequests.map((pr) => {
            const state = PULL_REQUEST_STATE[pr.state];
            return (
              <li
                key={pr.id}
                className="group flex h-9 items-center gap-2 border-b border-line px-2 last:border-b-0 hover:bg-white/[0.025]"
              >
                <a
                  href={pr.url}
                  target="_blank"
                  rel="noreferrer"
                  title={describe(pr)}
                  className="flex h-full min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <PullRequestIcon state={pr.state} />
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate text-[13px]",
                      pr.state === "open" || pr.state === "draft" ? "text-fg-strong" : "text-fg-muted"
                    )}
                  >
                    {pr.title}
                  </span>
                  <span className="hidden shrink-0 text-[12px] text-fg-subtle tabular-nums sm:inline">
                    {pr.repository.split("/").pop()}#{pr.number}
                  </span>
                  <span className="w-[50px] shrink-0 text-right text-[12px]" style={{ color: state.color }}>
                    {state.label}
                  </span>
                </a>
                <button
                  type="button"
                  aria-label={`Unlink pull request ${pullRequestRef(pr)}`}
                  title="Unlink pull request"
                  onClick={() => void unlinkPullRequest(pr)}
                  className="flex size-6 shrink-0 items-center justify-center rounded text-fg-subtle opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] hover:text-fg focus-visible:opacity-100 pointer-coarse:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Pull request chip for list rows and board cards: the open one if there is one, else the newest. */
export function PullRequestChip({ issue }: { issue: Item }) {
  const data = useTracker();
  const pullRequests = data.pullRequestsByItem.get(issue.id);
  if (!pullRequests?.length) return null;
  const shown = pullRequests.find((pr) => pr.state === "open" || pr.state === "draft") ?? pullRequests[0];
  return (
    <span
      title={pullRequests.map((pr) => `${pullRequestRef(pr)} ${pr.title} (${PULL_REQUEST_STATE[pr.state].label})`).join("\n")}
      className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full border border-line-strong px-1.5 text-[11.5px] text-fg-muted tabular-nums"
    >
      <PullRequestIcon state={shown.state} className="size-3" />
      {pullRequests.length > 1 ? pullRequests.length : `#${shown.number}`}
    </span>
  );
}
