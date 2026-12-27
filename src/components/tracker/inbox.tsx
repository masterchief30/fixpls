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
import { INITIATIVE_STATUSES, PROJECT_STATUSES } from "@/lib/planning";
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
import { DocumentIcon, InitiativeIcon, ProjectIcon } from "./planning-icons";
import { useTracker, useTrackerActions, type TrackerData } from "./tracker-provider";

/** What notifications are about: an issue, or a page where someone was mentioned. */
export type InboxSubject =
  | { kind: "issue"; issue: Item }
  | { kind: "document" | "project" | "initiative"; id: string; name: string };

/** All notifications about one thing; the inbox shows one row for each. */
export interface InboxEntry {
  /** Identifies the row, e.g. "issue:<id>". */
  key: string;
  subject: InboxSubject;
  /** Newest first. */
  notifications: Notification[];
  unread: boolean;
}

export type InboxFilter = "all" | "unread";

type InboxSources = Pick<TrackerData, "itemById" | "documentById" | "projectById" | "initiativeById">;

function subjectOf(notification: Notification, data: InboxSources): InboxSubject | null {
  const issue = notification.item_id && data.itemById.get(notification.item_id);
  if (issue) return { kind: "issue", issue };
  const document = notification.document_id && data.documentById.get(notification.document_id);
  if (document) return { kind: "document", id: document.id, name: document.title };
  const project = notification.project_id && data.projectById.get(notification.project_id);
  if (project) return { kind: "project", id: project.id, name: project.name };
  const initiative = notification.initiative_id && data.initiativeById.get(notification.initiative_id);
  if (initiative) return { kind: "initiative", id: initiative.id, name: initiative.name };
  return null;
}

/** Groups notifications (newest first) by what they're about, ordered by each one's newest notification. */
export function groupNotifications(notifications: Notification[], data: InboxSources): InboxEntry[] {
  const entries = new Map<string, InboxEntry>();
  for (const notification of notifications) {
    const subject = subjectOf(notification, data);
    if (!subject) continue;
    const key = `${subject.kind}:${subject.kind === "issue" ? subject.issue.id : subject.id}`;
    const entry = entries.get(key) ?? { key, subject, notifications: [], unread: false };
    entry.notifications.push(notification);
    if (!notification.read_at) entry.unread = true;
    entries.set(key, entry);
  }
  return Array.from(entries.values());
}

const PLACES = { document: "Document", project: "Project", initiative: "Initiative" };
const PLACE_ICONS = { document: DocumentIcon, project: ProjectIcon, initiative: InitiativeIcon };

function statusName({ project_id, initiative_id, to_value }: Notification) {
  if (project_id) return PROJECT_STATUSES.find((s) => s.value === to_value)?.label;
  if (initiative_id) return INITIATIVE_STATUSES.find((s) => s.value === to_value)?.label;
  return to_value;
}

function describeNotification(notification: Notification) {
  switch (notification.type) {
    case "assigned":
      if (notification.item_id) return "assigned the issue to you";
      if (notification.to_value === "contributor") return "added you as a contributor";
      return `made you the ${notification.to_value ?? "lead"}`;
    case "mentioned":
      if (notification.comment_id) return "mentioned you in a comment";
      if (notification.item_id) return "mentioned you in the description";
      return notification.document_id ? "mentioned you" : "mentioned you in the overview";
    case "commented":
      return "commented";
    case "status_changed":
      return `changed the status to ${statusName(notification) ?? "a new status"}`;
    case "updated":
      return "edited the document";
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
      <span className="flex size-[22px] items-center justify-center rounded-full bg-fg-strong/[0.06] text-fg-muted">
        <GitPullRequest className="size-3" />
      </span>
    );
  }
  const Icon = notification.type === "mentioned" ? AtSign : notification.type === "commented" ? MessageSquare : UserRound;
  return (
    <span className="flex size-[22px] items-center justify-center rounded-full bg-fg-strong/[0.06] text-fg-muted">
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
  selectedKey,
  onOpen,
  onOpenSidebar,
  className,
}: {
  entries: InboxEntry[];
  filter: InboxFilter;
  onFilterChange: (filter: InboxFilter) => void;
  /** The open entry's key. */
  selectedKey: string | null;
  onOpen: (entry: InboxEntry) => void;
  onOpenSidebar: () => void;
  className?: string;
}) {
  const data = useTracker();
  const { markNotificationsRead, deleteNotifications } = useTrackerActions();
  const all = groupNotifications(data.notifications, data);
  const readIds = data.notifications.filter((n) => n.read_at).map((n) => n.id);

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-2 sm:px-4">
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label="Open sidebar"
          className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg md:hidden"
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
                filter === value ? "bg-fg-strong/[0.08] text-fg-strong" : "text-fg-muted hover:text-fg"
              )}
            >
              {value === "all" ? "All" : "Unread"}
            </button>
          ))}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Inbox actions"
            className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg data-popup-open:bg-fg-strong/[0.06]"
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
          <div className="flex size-12 items-center justify-center rounded-xl border border-line-strong bg-fg-strong/[0.02]">
            <Inbox className="size-5 text-fg-subtle" />
          </div>
          <p className="text-[14px] font-medium text-fg-strong">
            {filter === "unread" && all.length > 0 ? "No unread notifications" : "You're all caught up"}
          </p>
          <p className="max-w-xs text-fg-muted">
            You&apos;re notified when someone assigns you, mentions you, or makes you a project&apos;s lead or contributor, and about changes to anything you subscribe to.
          </p>
        </div>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto" aria-label="Notifications">
          {entries.map((entry) => {
            const latest = entry.notifications[0];
            const { subject } = entry;
            const selected = entry.key === selectedKey;
            const PlaceIcon = subject.kind === "issue" ? null : PLACE_ICONS[subject.kind];
            const ids = entry.notifications.map((n) => n.id);
            const source = githubSource(latest);
            return (
              <li key={entry.key} className="group relative border-b border-line/60">
                <button
                  type="button"
                  aria-current={selected ? "true" : undefined}
                  onClick={() => onOpen(entry)}
                  className={cn(
                    "flex w-full items-start gap-3 px-3 py-2.5 text-left sm:px-4",
                    selected ? "bg-fg-strong/[0.06]" : "hover:bg-fg-strong/[0.025]"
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
                        {subject.kind === "issue" ? subject.issue.title : subject.name}
                      </span>
                      <span className="shrink-0 text-[11.5px] text-fg-subtle tabular-nums group-hover:invisible" suppressHydrationWarning>
                        {ago(latest.created_at)}
                      </span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-fg-subtle">
                      {subject.kind === "issue" ? (
                        <>
                          <StatusIcon name={subject.issue.status} size={11} />
                          <span className="shrink-0">{issueKey(data.prefix, subject.issue)}</span>
                        </>
                      ) : (
                        <>
                          {PlaceIcon && <PlaceIcon className="size-[11px]" />}
                          <span className="shrink-0">{PLACES[subject.kind]}</span>
                        </>
                      )}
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
                    className="flex size-6 items-center justify-center rounded text-fg-muted hover:bg-fg-strong/[0.07] hover:text-fg"
                  >
                    {entry.unread ? <MailOpen className="size-3.5" /> : <Mail className="size-3.5" />}
                  </button>
                  <button
                    type="button"
                    aria-label="Delete notification"
                    title="Delete notification (Backspace)"
                    onClick={() => void deleteNotifications(ids)}
                    className="flex size-6 items-center justify-center rounded text-fg-muted hover:bg-fg-strong/[0.07] hover:text-fg"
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
