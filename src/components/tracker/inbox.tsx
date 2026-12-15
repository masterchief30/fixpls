"use client";

import { formatDistanceToNowStrict } from "date-fns";
import {
  AtSign,
  CheckCheck,
  GitPullRequest,
  Inbox,
  Mail,
  MailOpen,
  Menu,
  MessageSquare,
  MoreHorizontal,
  Trash2,
  UserRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { Item, Notification } from "@/lib/types";
import { issueKey } from "@/lib/tracker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, StatusIcon } from "./icons";
import { useTracker, useTrackerActions, type TrackerData } from "./tracker-provider";

/** All notifications about one issue; the inbox shows one row per issue. */
export interface InboxEntry {
  issue: Item;
  /** Newest first. */
  notifications: Notification[];
  unread: boolean;
}

export type InboxFilter = "all" | "unread";

/** Groups notifications (newest first) by issue, ordered by each issue's newest notification. */
export function groupNotifications(notifications: Notification[], itemById: Map<string, Item>): InboxEntry[] {
  const byIssue = new Map<string, Notification[]>();
  for (const notification of notifications) {
    if (!itemById.has(notification.item_id)) continue;
    const list = byIssue.get(notification.item_id);
    if (list) list.push(notification);
    else byIssue.set(notification.item_id, [notification]);
  }
  return Array.from(byIssue, ([id, list]) => ({
    issue: itemById.get(id)!,
    notifications: list,
    unread: list.some((n) => !n.read_at),
  }));
}

function describeNotification(notification: Notification) {
  switch (notification.type) {
    case "assigned":
      return "assigned the issue to you";
    case "mentioned":
      return notification.comment_id ? "mentioned you in a comment" : "mentioned you in the description";
    case "commented":
      return "commented";
    case "status_changed":
      return `changed the status to ${notification.to_value ?? "a new status"}`;
  }
}

/** Set by the database function github_record_pull_request on the changes it makes. */
const GITHUB_PREFIX = "GitHub: ";

/** What GitHub did, for changes it made ("pull request drawden/app#42 was merged"); null for people's changes. */
function githubSource(notification: Notification) {
  return !notification.actor_id && notification.body?.startsWith(GITHUB_PREFIX)
    ? notification.body.slice(GITHUB_PREFIX.length)
    : null;
}

function actorLabel(notification: Notification, data: TrackerData) {
  if (notification.actor_id) return `${data.personLabel(notification.actor_id)} `;
  return githubSource(notification) ? "GitHub " : "";
}

function NotificationIcon({ notification, data }: { notification: Notification; data: TrackerData }) {
  if (notification.actor_id) {
    return <Avatar name={data.personLabel(notification.actor_id)} seed={notification.actor_id} size={22} />;
  }
  if (githubSource(notification)) {
    return (
      <span className="flex size-[22px] items-center justify-center rounded-full bg-white/[0.06] text-fg-muted">
        <GitPullRequest className="size-3" />
      </span>
    );
  }
  const Icon = notification.type === "mentioned" ? AtSign : notification.type === "commented" ? MessageSquare : UserRound;
  return (
    <span className="flex size-[22px] items-center justify-center rounded-full bg-white/[0.06] text-fg-muted">
      <Icon className="size-3" />
    </span>
  );
}

function ago(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : formatDistanceToNowStrict(date, { addSuffix: false });
}

export function InboxView({
  entries,
  filter,
  onFilterChange,
  selectedIssueId,
  onOpen,
  onOpenSidebar,
  className,
}: {
  entries: InboxEntry[];
  filter: InboxFilter;
  onFilterChange: (filter: InboxFilter) => void;
  selectedIssueId: string | null;
  onOpen: (entry: InboxEntry) => void;
  onOpenSidebar: () => void;
  className?: string;
}) {
  const data = useTracker();
  const { markNotificationsRead, deleteNotifications } = useTrackerActions();
  const all = groupNotifications(data.notifications, data.itemById);
  const readIds = data.notifications.filter((n) => n.read_at).map((n) => n.id);

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-2 sm:px-4">
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label="Open sidebar"
          className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-white/[0.05] hover:text-fg md:hidden"
        >
          <Menu className="size-4" />
        </button>
        <h1 className="text-[13px] font-medium text-fg-strong">Inbox</h1>
        <div className="flex-1" />
        <div className="flex rounded-md border border-line-strong p-px" role="group" aria-label="Show">
          {(["all", "unread"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => onFilterChange(value)}
              className={cn(
                "h-6 rounded-[5px] px-2 text-[12px] font-medium",
                filter === value ? "bg-white/[0.08] text-fg-strong" : "text-fg-muted hover:text-fg"
              )}
            >
              {value === "all" ? "All" : "Unread"}
            </button>
          ))}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Inbox actions"
            className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-white/[0.05] hover:text-fg data-popup-open:bg-white/[0.06]"
          >
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60 bg-overlay ring-line-strong">
            <DropdownMenuItem
              className="gap-2 text-[13px]"
              disabled={data.unreadCount === 0}
              onClick={() => void markNotificationsRead(data.notifications.map((n) => n.id), true)}
            >
              <CheckCheck className="size-3.5" /> Mark all as read
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              className="gap-2 text-[13px]"
              disabled={readIds.length === 0}
              onClick={() => void deleteNotifications(readIds)}
            >
              <Trash2 className="size-3.5" /> Delete read notifications
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {entries.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl border border-line-strong bg-white/[0.02]">
            <Inbox className="size-5 text-fg-subtle" />
          </div>
          <p className="text-[14px] font-medium text-fg-strong">
            {filter === "unread" && all.length > 0 ? "No unread notifications" : "You're all caught up"}
          </p>
          <p className="max-w-xs text-fg-muted">
            You&apos;re notified when someone assigns you, mentions you, or updates an issue you subscribe to.
          </p>
        </div>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto" aria-label="Notifications">
          {entries.map((entry) => {
            const latest = entry.notifications[0];
            const selected = entry.issue.id === selectedIssueId;
            const ids = entry.notifications.map((n) => n.id);
            const key = issueKey(data.prefix, entry.issue);
            const source = githubSource(latest);
            return (
              <li key={entry.issue.id} className="group relative border-b border-line/60">
                <button
                  type="button"
                  data-inbox-issue={entry.issue.id}
                  aria-current={selected ? "true" : undefined}
                  onClick={() => onOpen(entry)}
                  className={cn(
                    "flex w-full items-start gap-3 px-3 py-2.5 text-left sm:px-4",
                    selected ? "bg-white/[0.06]" : "hover:bg-white/[0.025]"
                  )}
                >
                  <span className="mt-0.5 shrink-0">
                    <NotificationIcon notification={latest} data={data} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate text-[13px]",
                          entry.unread ? "font-medium text-fg-strong" : "text-fg-muted"
                        )}
                      >
                        {entry.issue.title}
                      </span>
                      <span className="shrink-0 text-[11.5px] text-fg-subtle tabular-nums group-hover:invisible" suppressHydrationWarning>
                        {ago(latest.created_at)}
                      </span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-fg-subtle">
                      <StatusIcon name={entry.issue.status} size={11} />
                      <span className="shrink-0">{key}</span>
                      <span className="min-w-0 truncate">
                        · {actorLabel(latest, data)}
                        {describeNotification(latest)}
                        {entry.notifications.length > 1 && ` · ${entry.notifications.length} updates`}
                      </span>
                    </span>
                    {latest.body && (
                      <span className="mt-1 line-clamp-2 text-[12.5px] leading-[1.45] text-fg-muted">
                        {source ? source[0].toUpperCase() + source.slice(1) : latest.body}
                      </span>
                    )}
                  </span>
                  {entry.unread && <span aria-label="Unread" className="mt-1.5 size-2 shrink-0 rounded-full bg-brand" />}
                </button>
                <div className="absolute top-2 right-3 hidden items-center gap-0.5 rounded-md border border-line-strong bg-overlay p-0.5 group-hover:flex group-focus-within:flex sm:right-4">
                  <button
                    type="button"
                    aria-label={entry.unread ? "Mark as read" : "Mark as unread"}
                    title={entry.unread ? "Mark as read (U)" : "Mark as unread (U)"}
                    onClick={() => void markNotificationsRead(ids, entry.unread)}
                    className="flex size-6 items-center justify-center rounded text-fg-muted hover:bg-white/[0.07] hover:text-fg"
                  >
                    {entry.unread ? <MailOpen className="size-3.5" /> : <Mail className="size-3.5" />}
                  </button>
                  <button
                    type="button"
                    aria-label="Delete notification"
                    title="Delete notification (Backspace)"
                    onClick={() => void deleteNotifications(ids)}
                    className="flex size-6 items-center justify-center rounded text-fg-muted hover:bg-white/[0.07] hover:text-fg"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
