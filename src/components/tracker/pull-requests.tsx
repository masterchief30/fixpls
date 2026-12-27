"use client";

import { useState, type ReactNode } from "react";
import { CircleDot, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { parseGithubLink, pullRequestRef, type PullRequestState } from "@/lib/github";
import type { Item, PullRequest } from "@/lib/types";
import { useTracker, useTrackerActions } from "./tracker-provider";

export const PULL_REQUEST_STATE: Record<PullRequestState, { label: string; color: string; icon: typeof GitPullRequest }> = {
  open: { label: "Open", color: "#4cb782", icon: GitPullRequest },
  draft: { label: "Draft", color: "#8a8f98", icon: GitPullRequestDraft },
  merged: { label: "Merged", color: "#a371f7", icon: GitMerge },
  closed: { label: "Closed", color: "#eb5757", icon: GitPullRequestClosed },
  unknown: { label: "No status yet", color: "#8a8f98", icon: GitPullRequest },
};

export function PullRequestIcon({ state, className }: { state: PullRequestState; className?: string }) {
  const { icon: Icon, color } = PULL_REQUEST_STATE[state];
  return <Icon className={cn("size-3.5 shrink-0", className)} style={{ color }} />;
}

function describe(pr: PullRequest) {
  const parts = [pullRequestRef(pr), pr.author && `by ${pr.author}`, pr.branch && `from ${pr.branch}`].filter(Boolean);
  const status = pr.state === "unknown" ? "Its status shows after its next update on GitHub." : PULL_REQUEST_STATE[pr.state].label;
  const effect = pr.closes ? "Merging it completes this issue." : "Linked only: merging it won't complete this issue.";
  return `${parts.join(" ")}\n${status}\n${effect}`;
}

/** One linked pull request or GitHub issue: opens on GitHub, with a button to unlink it. */
function GithubRow({
  url,
  tooltip,
  icon,
  label,
  detail,
  name,
  onUnlink,
}: {
  url: string;
  tooltip: string;
  icon: ReactNode;
  label: string;
  detail?: string;
  name: string;
  onUnlink: () => void;
}) {
  return (
    <li className="group -mx-1.5 flex h-7 items-center rounded-md pr-0.5 hover:bg-white/[0.05]">
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        title={tooltip}
        className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 text-[13px] text-fg focus-visible:ring-1 focus-visible:ring-brand focus-visible:outline-none"
      >
        {icon}
        <span className="min-w-0 truncate">{label}</span>
        {detail && <span className="shrink-0 text-[12px] text-fg-subtle tabular-nums">{detail}</span>}
      </a>
      <button
        type="button"
        aria-label={`Unlink ${name}`}
        title="Unlink"
        onClick={onUnlink}
        className="flex size-6 shrink-0 items-center justify-center rounded text-fg-subtle opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] hover:text-fg focus-visible:opacity-100 pointer-coarse:opacity-100"
      >
        <X className="size-3.5" />
      </button>
    </li>
  );
}

function repositoryName(repository: string) {
  return repository.split("/").pop();
}

/** Sidebar section with the issue's pull requests and GitHub issues, where they're linked and unlinked. */
export function GithubSection({ issue }: { issue: Item }) {
  const data = useTracker();
  const { unlinkGithub } = useTrackerActions();
  const [adding, setAdding] = useState(false);
  const pullRequests = data.pullRequestsByItem.get(issue.id) ?? [];
  const githubIssues = data.githubIssuesByItem.get(issue.id) ?? [];

  return (
    <section aria-label="GitHub" className="col-span-full mt-4 border-t border-line pt-4">
      <h3 className="mb-1 text-[12px] font-medium text-fg-subtle">GitHub</h3>
      <ul>
        {pullRequests.map((pr) => (
          <GithubRow
            key={pr.id}
            url={pr.url}
            tooltip={describe(pr)}
            icon={<PullRequestIcon state={pr.state} />}
            // Until GitHub reports on it, there's no title to show.
            label={pr.state === "unknown" ? `${repositoryName(pr.repository)}#${pr.number}` : pr.title}
            detail={pr.state === "unknown" ? undefined : `#${pr.number}`}
            name={`pull request ${pullRequestRef(pr)}`}
            onUnlink={() => void unlinkGithub("pull_request", pr.id)}
          />
        ))}
        {githubIssues.map((row) => (
          <GithubRow
            key={row.id}
            url={row.url}
            tooltip={`GitHub issue ${pullRequestRef(row)}`}
            icon={<CircleDot className="size-3.5 shrink-0 text-fg-muted" />}
            label={`${repositoryName(row.repository)}#${row.number}`}
            name={`GitHub issue ${pullRequestRef(row)}`}
            onUnlink={() => void unlinkGithub("issue", row.id)}
          />
        ))}
      </ul>
      {adding ? (
        <LinkInput issue={issue} onDone={() => setAdding(false)} />
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="-ml-1.5 flex h-7 max-w-full items-center gap-2 rounded-md px-1.5 text-[13px] text-fg-muted hover:bg-white/[0.05] hover:text-fg focus-visible:ring-1 focus-visible:ring-brand focus-visible:outline-none"
        >
          <Plus className="size-3.5 shrink-0" />
          <span className="truncate">Link pull request or issue</span>
        </button>
      )}
    </section>
  );
}

function LinkInput({ issue, onDone }: { issue: Item; onDone: () => void }) {
  const { linkGithub } = useTrackerActions();
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const link = parseGithubLink(value);
    if (!link) {
      setInvalid(true);
      return;
    }
    setBusy(true);
    const linked = await linkGithub(issue.id, link);
    setBusy(false);
    if (linked) onDone();
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void submit();
      }}
    >
      <input
        autoFocus
        aria-label="GitHub link"
        aria-invalid={invalid}
        value={value}
        readOnly={busy}
        placeholder="Paste a GitHub link, then Enter"
        onChange={(event) => {
          setValue(event.target.value);
          setInvalid(false);
        }}
        onBlur={() => !value.trim() && onDone()}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          onDone();
        }}
        className="-mx-1.5 h-7 w-[calc(100%+0.75rem)] rounded-md bg-white/[0.05] px-1.5 text-[13px] text-fg outline-none placeholder:text-fg-muted focus-visible:ring-1 focus-visible:ring-brand"
      />
      {invalid && (
        <p role="alert" className="mt-1 text-[12px] text-[#eb5757]">
          Use the address of a pull request or issue, like github.com/owner/repo/pull/12.
        </p>
      )}
    </form>
  );
}

/** Pull request chip for list rows and board cards: the open one if there is one, else the newest with a known state. */
export function PullRequestChip({ issue }: { issue: Item }) {
  const data = useTracker();
  const pullRequests = data.pullRequestsByItem.get(issue.id);
  if (!pullRequests?.length) return null;
  const shown =
    pullRequests.find((pr) => pr.state === "open" || pr.state === "draft") ??
    pullRequests.find((pr) => pr.state !== "unknown") ??
    pullRequests[0];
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
