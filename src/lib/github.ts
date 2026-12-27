import { statusMeta, type StatusType } from "./tracker";
import type { GithubIntegration, PullRequest } from "./types";

export type PullRequestState = PullRequest["state"];

export function pullRequestState(pr: { state?: string; draft?: boolean; merged?: boolean; merged_at?: string | null }) {
  if (pr.merged || pr.merged_at) return "merged" as const;
  if (pr.state === "closed") return "closed" as const;
  return pr.draft ? ("draft" as const) : ("open" as const);
}

export type GithubLinkKind = "pull_request" | "issue";

export interface GithubLink {
  kind: GithubLinkKind;
  repository: string;
  number: number;
}

/** The pull request or issue a GitHub address points at, or null. Tabs and anchors are fine: ".../pull/12/files". */
export function parseGithubLink(text: string): GithubLink | null {
  const match = text
    .trim()
    .match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+)\/(pull|issues)\/([1-9]\d{0,8})(?:[/?#]\S*)?$/i);
  if (!match) return null;
  return { kind: match[2].toLowerCase() === "pull" ? "pull_request" : "issue", repository: match[1], number: Number(match[3]) };
}

/** "owner/repo#12" for a pull request or issue. */
export function pullRequestRef(pr: Pick<PullRequest, "repository" | "number">) {
  return `${pr.repository}#${pr.number}`;
}

/** "owner/repo#12" (as stored in activity entries) → its GitHub URL. */
export function githubUrlFromRef(ref: string, kind: GithubLinkKind) {
  const match = ref.match(/^([\w.-]+\/[\w.-]+)#(\d+)$/);
  return match ? `https://github.com/${match[1]}/${kind === "issue" ? "issues" : "pull"}/${match[2]}` : null;
}

const CLOSING_WORDS = "close[sd]?|fix(?:e[sd])?|resolve[sd]?|complete[sd]?";
const LINKING_WORDS = "refs?|references|part of|related to|contributes to|towards";

/**
 * Issue numbers a pull request mentions, mapped to whether merging it should complete the issue.
 * The branch name and title always count as closing ("dra-12-fix-login", "DRA-12 Fix login").
 * In the description, "Fixes DRA-12" closes and "Part of DRA-12" only links; bare keys are ignored.
 */
export function findIssueReferences(
  prefix: string,
  pr: { branch?: string | null; title?: string | null; body?: string | null }
) {
  const key = `${prefix}-(\\d+)(?![A-Za-z0-9])`;
  const bareKey = new RegExp(`(?<![A-Za-z0-9])${key}`, "gi");
  const refs = new Map<number, boolean>();
  const add = (number: number, closes: boolean) => {
    if (number > 0) refs.set(number, closes || (refs.get(number) ?? false));
  };

  for (const text of [pr.branch, pr.title]) {
    for (const match of (text ?? "").matchAll(bareKey)) add(Number(match[1]), true);
  }

  const phrase = new RegExp(
    `\\b(${CLOSING_WORDS}|${LINKING_WORDS})\\b:?\\s+((?:${key}(?:\\s*(?:,|&|\\band\\b)\\s*)?)+)`,
    "gi"
  );
  const closing = new RegExp(`^(?:${CLOSING_WORDS})$`, "i");
  for (const match of (pr.body ?? "").matchAll(phrase)) {
    const closes = closing.test(match[1]);
    for (const ref of match[2].matchAll(bareKey)) add(Number(ref[1]), closes);
  }
  return refs;
}

const STAGE: Record<StatusType, number> = { backlog: 0, unstarted: 0, started: 1, blocked: 1, completed: 2, canceled: 2 };

/**
 * The status a linked issue should move to, or null to leave it where it is.
 * Issues only move forward, so a new pull request won't reopen a finished issue or pull one
 * that's already in review back to "In progress".
 */
export function forwardStatus(current: string, target: string | null, statuses: { name: string; sort_order: number }[]) {
  if (!target || target === current || !statuses.some((s) => s.name === target)) return null;
  const from = STAGE[statusMeta(current).type];
  const to = STAGE[statusMeta(target).type];
  if (from === 2) return null;
  if (to !== from) return to > from ? target : null;
  const order = (name: string) => statuses.find((s) => s.name === name)?.sort_order ?? -1;
  return order(target) > order(current) ? target : null;
}

/** Where linked issues go for a pull request event, before the forward-only check. */
export function targetStatus(
  settings: Pick<GithubIntegration, "open_status" | "review_status" | "merge_status">,
  state: PullRequestState,
  action: string,
  closes: boolean
) {
  if (state === "merged") return closes ? settings.merge_status : null;
  if (state === "closed") return null;
  if (action === "review_requested") return settings.review_status ?? settings.open_status;
  return settings.open_status;
}

/** Suggested automation for a workspace's statuses: "In progress", "In review" and the first done status. */
export function defaultGithubStatuses(statuses: { name: string; sort_order: number }[]) {
  const ordered = statuses.slice().sort((a, b) => a.sort_order - b.sort_order);
  const named = (name: string) => ordered.find((s) => s.name.trim().toLowerCase() === name)?.name ?? null;
  const firstOfType = (type: StatusType) => ordered.find((s) => statusMeta(s.name).type === type)?.name ?? null;
  return {
    open_status: named("in progress") ?? firstOfType("started"),
    review_status: named("in review"),
    merge_status: named("done") ?? named("fixed") ?? firstOfType("completed"),
  };
}

export function newWebhookSecret() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
