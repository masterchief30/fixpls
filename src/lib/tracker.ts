import { addDays, addMonths, differenceInCalendarDays, endOfMonth, format, isSameYear, isValid, nextDay, parseISO } from "date-fns";
import type { Item, ItemRelation, Profile } from "./types";

/** Value used for "no value" options (unassigned, no label, ...) in pickers and filters. */
export const NONE = "__none__";

export type StatusType = "backlog" | "unstarted" | "started" | "blocked" | "completed" | "canceled";

export interface StatusMeta {
  type: StatusType;
  color: string;
  progress: number;
}

const KNOWN_STATUSES: Record<string, StatusMeta> = {
  backlog: { type: "backlog", color: "#8a8f98", progress: 0 },
  triage: { type: "backlog", color: "#f2994a", progress: 0 },
  new: { type: "unstarted", color: "#bec2c8", progress: 0 },
  todo: { type: "unstarted", color: "#bec2c8", progress: 0 },
  acknowledged: { type: "unstarted", color: "#4ea7fc", progress: 0 },
  "in progress": { type: "started", color: "#f2c94c", progress: 0.5 },
  "in review": { type: "started", color: "#4cb782", progress: 0.75 },
  blocked: { type: "blocked", color: "#eb5757", progress: 0 },
  delayed: { type: "blocked", color: "#f2994a", progress: 0 },
  fixed: { type: "completed", color: "#4cb782", progress: 1 },
  done: { type: "completed", color: "#5e6ad2", progress: 1 },
  verified: { type: "completed", color: "#5e6ad2", progress: 1 },
  closed: { type: "completed", color: "#8a8f98", progress: 1 },
  canceled: { type: "canceled", color: "#8a8f98", progress: 0 },
  cancelled: { type: "canceled", color: "#8a8f98", progress: 0 },
  duplicate: { type: "canceled", color: "#8a8f98", progress: 0 },
};

export function statusMeta(name: string): StatusMeta {
  const key = name.trim().toLowerCase();
  const known = KNOWN_STATUSES[key];
  if (known) return known;
  if (/(cancel|won.?t|duplicate|reject)/.test(key)) return { type: "canceled", color: "#8a8f98", progress: 0 };
  if (/(done|fixed|complete|resolved|verified|shipped|released|closed)/.test(key)) {
    return { type: "completed", color: "#4cb782", progress: 1 };
  }
  if (/(block|hold|wait|stuck)/.test(key)) return { type: "blocked", color: "#eb5757", progress: 0 };
  if (/(progress|review|doing|testing|qa|started)/.test(key)) {
    return { type: "started", color: "#f2c94c", progress: 0.5 };
  }
  if (/(backlog|triage|idea|later)/.test(key)) return { type: "backlog", color: "#8a8f98", progress: 0 };
  return { type: "unstarted", color: "#bec2c8", progress: 0 };
}

export function isDoneStatus(name: string) {
  const { type } = statusMeta(name);
  return type === "completed" || type === "canceled";
}

/** Where an issue goes once it's marked as a duplicate: "Duplicate", else a canceled or closed status. */
export function duplicateStatus(statusNames: string[]) {
  return (
    statusNames.find((name) => name.trim().toLowerCase() === "duplicate") ??
    statusNames.find((name) => statusMeta(name).type === "canceled") ??
    statusNames.find((name) => name.trim().toLowerCase() === "closed") ??
    null
  );
}

export const PRIORITIES = [
  { value: 0, label: "No priority" },
  { value: 1, label: "Urgent" },
  { value: 2, label: "High" },
  { value: 3, label: "Medium" },
  { value: 4, label: "Low" },
] as const;

export function priorityLabel(value: number) {
  return PRIORITIES.find((p) => p.value === value)?.label ?? "No priority";
}

/** Sort rank where urgent comes first and "no priority" last. */
export function priorityRank(value: number) {
  return value === 0 ? 5 : value;
}

export function issuePriority(issue: Pick<Item, "priority">) {
  return issue.priority ?? 0;
}

export function workspacePrefix(name: string) {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "ISS";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

export function issueKey(prefix: string, issue: Pick<Item, "item_number">) {
  return `${prefix}-${issue.item_number ?? "?"}`;
}

/** The browser tab's title. */
export function documentTitle(workspaceName: string, issue?: Pick<Item, "item_number" | "title"> | null) {
  return issue ? `${issueKey(workspacePrefix(workspaceName), issue)} ${issue.title}` : `${workspaceName} · plsfix`;
}

/** Fills columns that are missing until migrations 0015–0017 and 0022 are applied. */
export function normalizeItem<T extends Partial<Pick<Item, "priority" | "parent_id" | "due_date" | "archived_at" | "project_id" | "milestone_id">>>(row: T) {
  return {
    ...row,
    priority: row.priority ?? 0,
    parent_id: row.parent_id ?? null,
    due_date: row.due_date ?? null,
    archived_at: row.archived_at ?? null,
    milestone_id: row.milestone_id ?? null,
    project_id: row.project_id ?? null,
  };
}

// ---------------------------------------------------------------------------
// @mentions: the part of a member's email before the @ ("@sam"), or the whole email when
// two members share it. The database function mentioned_user_ids reads them the same way.
// ---------------------------------------------------------------------------

export const MENTION_TOKEN = "[A-Za-z0-9._+-]+(?:@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+)?";
/** "@" plus a handle, not preceded by characters that would make it part of an email address. */
export const MENTION_BOUNDARY = "(?<![\\w.@-])";

export interface Mentionable {
  user_id: string;
  profile: Pick<Profile, "email" | "full_name"> | null;
}

function emailName(email: string) {
  return email.split("@")[0].toLowerCase();
}

export function mentionHandle(member: Mentionable, members: Mentionable[]) {
  const email = member.profile?.email?.toLowerCase();
  if (!email) return null;
  const name = emailName(email);
  const shared = members.some(
    (other) => other.user_id !== member.user_id && !!other.profile?.email && emailName(other.profile.email) === name
  );
  return shared ? email : name;
}

/** The member a mention like "sam" or "sam@acme.co" refers to. */
export function resolveMention<T extends Mentionable>(token: string, members: T[]): T | null {
  const value = token.toLowerCase();
  return (
    members.find((m) => m.profile?.email?.toLowerCase() === value) ??
    members.find((m) => !!m.profile?.email && emailName(m.profile.email) === value) ??
    null
  );
}

// ---------------------------------------------------------------------------
// Relations. Rows read "item_id blocks related_item_id" and "item_id is a duplicate of
// related_item_id"; "related" goes both ways.
// ---------------------------------------------------------------------------

export type RelationKind = "blocked_by" | "blocks" | "related" | "duplicate_of" | "duplicated_by";

export const RELATION_KINDS: { kind: RelationKind; label: string; action: string }[] = [
  { kind: "blocked_by", label: "Blocked by", action: "Mark as blocked by…" },
  { kind: "blocks", label: "Blocking", action: "Mark as blocking…" },
  { kind: "related", label: "Related", action: "Add related issue…" },
  { kind: "duplicate_of", label: "Duplicate of", action: "Mark as duplicate of…" },
  { kind: "duplicated_by", label: "Duplicated by", action: "Mark another issue as a duplicate of this…" },
];

export const INVERSE_RELATION: Record<RelationKind, RelationKind> = {
  blocked_by: "blocks",
  blocks: "blocked_by",
  related: "related",
  duplicate_of: "duplicated_by",
  duplicated_by: "duplicate_of",
};

/** How `relation` reads from `itemId`'s side, and the issue at the other end. */
export function relationFrom(itemId: string, relation: Pick<ItemRelation, "item_id" | "related_item_id" | "type">) {
  const outgoing = relation.item_id === itemId;
  if (!outgoing && relation.related_item_id !== itemId) return null;
  const otherId = outgoing ? relation.related_item_id : relation.item_id;
  const kind: RelationKind =
    relation.type === "blocks"
      ? outgoing
        ? "blocks"
        : "blocked_by"
      : relation.type === "duplicate"
        ? outgoing
          ? "duplicate_of"
          : "duplicated_by"
        : "related";
  return { kind, otherId };
}

/** The row that stores "itemId <kind> otherId". */
export function relationRow(kind: RelationKind, itemId: string, otherId: string) {
  switch (kind) {
    case "blocks":
      return { item_id: itemId, related_item_id: otherId, type: "blocks" as const };
    case "blocked_by":
      return { item_id: otherId, related_item_id: itemId, type: "blocks" as const };
    case "duplicate_of":
      return { item_id: itemId, related_item_id: otherId, type: "duplicate" as const };
    case "duplicated_by":
      return { item_id: otherId, related_item_id: itemId, type: "duplicate" as const };
    case "related":
      return itemId < otherId
        ? { item_id: itemId, related_item_id: otherId, type: "related" as const }
        : { item_id: otherId, related_item_id: itemId, type: "related" as const };
  }
}

// ---------------------------------------------------------------------------
// Attachments are served by the /api/attachments/<id> route.
// ---------------------------------------------------------------------------

const ATTACHMENT_URL = /^\/api\/attachments\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function attachmentUrl(id: string) {
  return `/api/attachments/${id}`;
}

/** crypto.randomUUID only exists on https and localhost pages. */
export function newUuid() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function attachmentIdFromUrl(url: string) {
  return url.match(ATTACHMENT_URL)?.[1] ?? null;
}

/** Linear-style branch name, e.g. "dra-12-fix-reset-email-link". */
export function branchName(prefix: string, issue: Pick<Item, "item_number" | "title">) {
  const slug = issue.title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  let short = slug;
  if (short.length > 48) {
    short = short.slice(0, 48);
    const cut = short.lastIndexOf("-");
    if (cut > 24) short = short.slice(0, cut);
  }
  return [issueKey(prefix, issue).toLowerCase(), short].filter(Boolean).join("-");
}

// ---------------------------------------------------------------------------
// Due dates (stored as plain "yyyy-MM-dd" dates, read in local time)
// ---------------------------------------------------------------------------

export function toDateValue(date: Date) {
  return format(date, "yyyy-MM-dd");
}

export function parseDateValue(value: string | null | undefined) {
  if (!value) return null;
  const date = parseISO(value.slice(0, 10));
  return isValid(date) ? date : null;
}

function startOfToday() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Days from today until the due date (negative when overdue), or null without a date. */
export function daysUntil(value: string | null | undefined) {
  const date = parseDateValue(value);
  return date ? differenceInCalendarDays(date, startOfToday()) : null;
}

export function formatDue(value: string | null | undefined) {
  const date = parseDateValue(value);
  if (!date) return "";
  return isSameYear(date, new Date()) ? format(date, "MMM d") : format(date, "MMM d, yyyy");
}

export function relativeDue(value: string | null | undefined) {
  const days = daysUntil(value);
  if (days === null) return "";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  if (days < 0) return `${-days} days ago`;
  if (days < 7) return format(parseDateValue(value)!, "EEEE");
  return `In ${days} days`;
}

/** "overdue" and "soon" (today or tomorrow) are highlighted; done issues are never overdue. */
export function dueState(issue: Pick<Item, "due_date" | "status">): "overdue" | "soon" | "later" | null {
  const days = daysUntil(issue.due_date);
  if (days === null) return null;
  if (isDoneStatus(issue.status)) return "later";
  if (days < 0) return "overdue";
  if (days <= 1) return "soon";
  return "later";
}

export interface DueSuggestion {
  label: string;
  value: string;
}

/** Presets shown in the due date picker. */
export function dueSuggestions(): DueSuggestion[] {
  const today = startOfToday();
  const friday = today.getDay() === 5 ? today : nextDay(today, 5);
  const list = [
    { label: "Today", value: toDateValue(today) },
    { label: "Tomorrow", value: toDateValue(addDays(today, 1)) },
    { label: "End of this week", value: toDateValue(friday) },
    { label: "In one week", value: toDateValue(addDays(today, 7)) },
    { label: "In two weeks", value: toDateValue(addDays(today, 14)) },
    { label: "End of month", value: toDateValue(endOfMonth(today)) },
  ];
  return list.filter((entry, i) => list.findIndex((other) => other.value === entry.value) === i);
}

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function monthIndex(word: string) {
  return word.length >= 3 ? MONTHS.indexOf(word.slice(0, 3)) : -1;
}

function dayFirstLocale() {
  try {
    return !/^en-US|^en-CA|^en-PH/.test(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return true;
  }
}

/** A calendar date that lands on or after today, rolling into next year when needed. */
function upcoming(month: number, day: number, year?: number) {
  const today = startOfToday();
  const fullYear = year === undefined ? today.getFullYear() : year < 100 ? 2000 + year : year;
  let date = new Date(fullYear, month, day);
  if (date.getMonth() !== month) return null;
  if (year === undefined && date < today) date = new Date(fullYear + 1, month, day);
  return date;
}

/**
 * Understands "today", "tomorrow", weekdays ("fri", "next mon"), offsets ("in 3 days",
 * "2w"), "end of week/month", "next week/month", and dates ("dec 20", "20 dec",
 * "2026-12-20", "20/12").
 */
export function parseDueInput(input: string): string | null {
  const text = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (!text) return null;
  const today = startOfToday();
  const result = (date: Date | null) => (date && isValid(date) ? toDateValue(date) : null);

  if (/^(today|tod|now)$/.test(text)) return result(today);
  if (/^(tomorrow|tmr|tmrw|tom)$/.test(text)) return result(addDays(today, 1));
  if (/^yesterday$/.test(text)) return result(addDays(today, -1));
  if (/^(end of (the )?week|eow)$/.test(text)) return result(today.getDay() === 5 ? today : nextDay(today, 5));
  if (/^(end of (the )?month|eom)$/.test(text)) return result(endOfMonth(today));
  if (/^next week$/.test(text)) return result(nextDay(today, 1));
  if (/^next month$/.test(text)) return result(new Date(today.getFullYear(), today.getMonth() + 1, 1));

  const offset = text.match(/^(?:in )?(\d{1,3}) ?(d|day|days|w|wk|week|weeks|m|mo|month|months)$/);
  if (offset) {
    const n = Number(offset[1]);
    const unit = offset[2][0];
    return result(unit === "d" ? addDays(today, n) : unit === "w" ? addDays(today, n * 7) : addMonths(today, n));
  }

  const weekday = text.match(/^(next |this )?([a-z]{3,9})$/);
  if (weekday) {
    const index = WEEKDAYS.indexOf(weekday[2].slice(0, 3));
    if (index !== -1 && (weekday[2].length === 3 || /^(sun|mon|tues|wednes|thurs|fri|satur)day$/.test(weekday[2]))) {
      if (weekday[1] === "next ") return result(addDays(nextDay(today, 1), (index + 6) % 7));
      return result(nextDay(today, index as 0 | 1 | 2 | 3 | 4 | 5 | 6));
    }
  }

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return result(upcoming(Number(iso[2]) - 1, Number(iso[3]), Number(iso[1])));

  const numeric = text.match(/^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?$/);
  if (numeric) {
    const [a, b] = [Number(numeric[1]), Number(numeric[2])];
    const [day, month] = dayFirstLocale() ? [a, b] : [b, a];
    return result(upcoming(month - 1, day, numeric[3] ? Number(numeric[3]) : undefined));
  }

  const monthFirst = text.match(/^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?,?(?: (\d{4}))?$/);
  if (monthFirst && monthIndex(monthFirst[1]) !== -1) {
    return result(upcoming(monthIndex(monthFirst[1]), Number(monthFirst[2]), monthFirst[3] ? Number(monthFirst[3]) : undefined));
  }

  const dayFirst = text.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)\.?,?(?: (\d{4}))?$/);
  if (dayFirst && monthIndex(dayFirst[2]) !== -1) {
    return result(upcoming(monthIndex(dayFirst[2]), Number(dayFirst[1]), dayFirst[3] ? Number(dayFirst[3]) : undefined));
  }

  const dayOnly = text.match(/^(\d{1,2})(?:st|nd|rd|th)?$/);
  if (dayOnly) {
    const day = Number(dayOnly[1]);
    const thisMonth = new Date(today.getFullYear(), today.getMonth(), day);
    if (thisMonth.getDate() !== day) return null;
    return result(thisMonth < today ? new Date(today.getFullYear(), today.getMonth() + 1, day) : thisMonth);
  }

  return null;
}

/** Ids of `id`'s sub-issues, their sub-issues, and so on. */
export function descendantIds(id: string, childrenById: Map<string, Item[]>) {
  const found = new Set<string>();
  const stack = [id];
  while (stack.length) {
    for (const child of childrenById.get(stack.pop()!) ?? []) {
      if (found.has(child.id)) continue;
      found.add(child.id);
      stack.push(child.id);
    }
  }
  return found;
}

export function personName(profile: Pick<Profile, "full_name" | "email"> | null | undefined) {
  if (!profile) return "Unknown";
  return profile.full_name?.trim() || profile.email?.split("@")[0] || "Unknown";
}

type Reporter = Pick<Item, "reporter_name" | "reporter_email" | "reporter_source">;

/**
 * The reporter of a new issue. It's the person creating it, unless they name someone else or it came from
 * outside the team: then only what they gave is kept, so nobody is recorded as a client by mistake.
 * Empty fields count as not given, since agents often send every field.
 */
export function reporterForNew(given: Partial<Reporter>, me: Pick<Profile, "full_name" | "email"> | null | undefined): Reporter {
  const { reporter_name = null, reporter_email = null, reporter_source = null } = given;
  if (me && !reporter_name && !reporter_email && (reporter_source ?? "Internal") === "Internal") {
    return { reporter_name: personName(me), reporter_email: me.email.trim().toLowerCase() || null, reporter_source: "Internal" };
  }
  return { reporter_name, reporter_email, reporter_source };
}

/** The reporter as activity entries store it. */
export function reporterText(item: Reporter) {
  return [item.reporter_name ?? "—", item.reporter_email ?? "—", item.reporter_source ?? "—"].join(" | ");
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const AVATAR_COLORS = [
  "#5e6ad2",
  "#26b5ce",
  "#4cb782",
  "#f2994a",
  "#eb5757",
  "#bb87fc",
  "#f7c8c1",
  "#0f7488",
  "#d4a72c",
  "#7a5af8",
];

export function avatarColor(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

// ---------------------------------------------------------------------------
// View state
// ---------------------------------------------------------------------------

export type ViewLayout = "list" | "board";
export type GroupBy = "status" | "priority" | "assignee" | "label" | "project" | "none";
export type OrderBy = "manual" | "priority" | "due" | "updated" | "created";
export type ViewTab = "all" | "active" | "done" | "archived";
export type ViewScope = "all" | "mine";
export type DisplayProp =
  | "id"
  | "priority"
  | "label"
  | "component"
  | "project"
  | "owner"
  | "due"
  | "subIssues"
  | "relations"
  | "pullRequests"
  | "created"
  | "updated"
  | "assignee";

/** Due date filter buckets. */
export type DueFilter = "overdue" | "today" | "week" | "any" | typeof NONE;

export interface ViewFilters {
  status: string[];
  priority: number[];
  assignee: string[];
  label: string[];
  component: string[];
  project: string[];
  owner: string[];
  due: DueFilter[];
}

export interface ViewState {
  tab: ViewTab;
  scope: ViewScope;
  layout: ViewLayout;
  groupBy: GroupBy;
  orderBy: OrderBy;
  showEmptyGroups: boolean;
  showSubIssues: boolean;
  display: Record<DisplayProp, boolean>;
  filters: ViewFilters;
  collapsed: string[];
}

export const EMPTY_FILTERS: ViewFilters = {
  status: [],
  priority: [],
  assignee: [],
  label: [],
  component: [],
  project: [],
  owner: [],
  due: [],
};

export const DEFAULT_VIEW: ViewState = {
  tab: "active",
  scope: "all",
  layout: "list",
  groupBy: "status",
  orderBy: "manual",
  showEmptyGroups: false,
  showSubIssues: true,
  display: {
    id: true,
    priority: true,
    label: true,
    component: true,
    project: true,
    owner: false,
    due: true,
    subIssues: true,
    relations: true,
    pullRequests: true,
    created: true,
    updated: false,
    assignee: true,
  },
  filters: EMPTY_FILTERS,
  collapsed: [],
};

export const DUE_FILTERS: { value: DueFilter; label: string }[] = [
  { value: "overdue", label: "Overdue" },
  { value: "today", label: "Due today" },
  { value: "week", label: "Due within a week" },
  { value: "any", label: "Has a due date" },
  { value: NONE, label: "No due date" },
];

/** Whether an issue falls in a due date filter bucket. */
export function matchesDueFilter(issue: Pick<Item, "due_date" | "status">, bucket: DueFilter) {
  const days = daysUntil(issue.due_date);
  switch (bucket) {
    case "overdue":
      return dueState(issue) === "overdue";
    case "today":
      return days === 0;
    case "week":
      return days !== null && days >= 0 && days < 7;
    case "any":
      return days !== null;
    default:
      return days === null;
  }
}

export function normalizeView(raw: unknown): ViewState {
  if (!raw || typeof raw !== "object") return DEFAULT_VIEW;
  const value = raw as Partial<ViewState>;
  return {
    ...DEFAULT_VIEW,
    ...value,
    layout: value.layout === "board" ? "board" : "list",
    showSubIssues: value.showSubIssues !== false,
    display: { ...DEFAULT_VIEW.display, ...(value.display ?? {}) },
    filters: { ...EMPTY_FILTERS, ...(value.filters ?? {}) },
    collapsed: Array.isArray(value.collapsed) ? value.collapsed : [],
  };
}

export interface SavedView {
  id: string;
  name: string;
  view: ViewState;
}

/** A saved view that's currently open, with any unsaved edits. */
export interface OpenSavedView {
  id: string;
  view: ViewState;
}

/** The parts of a view that a saved view remembers (everything except collapsed groups). */
function viewKey(view: ViewState) {
  const sorted = Object.fromEntries(
    Object.entries(view.filters).map(([key, list]) => [key, [...(list as (string | number)[])].map(String).sort()])
  );
  return JSON.stringify([
    view.tab,
    view.scope,
    view.layout,
    view.groupBy,
    view.orderBy,
    view.showEmptyGroups,
    view.showSubIssues,
    view.display,
    sorted,
  ]);
}

export function sameView(a: ViewState, b: ViewState) {
  return viewKey(a) === viewKey(b);
}

export const NO_SAVED_VIEWS: SavedView[] = [];

export function normalizeSavedViews(raw: unknown): SavedView[] {
  if (!Array.isArray(raw)) return NO_SAVED_VIEWS;
  return raw
    .filter((entry): entry is SavedView => !!entry && typeof entry.id === "string" && typeof entry.name === "string")
    .map((entry) => ({ id: entry.id, name: entry.name, view: { ...normalizeView(entry.view), collapsed: [] } }));
}

export function normalizeOpenSavedView(raw: unknown): OpenSavedView | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<OpenSavedView>;
  return typeof value.id === "string" ? { id: value.id, view: normalizeView(value.view) } : null;
}

export function activeFilterCount(filters: ViewFilters) {
  return Object.values(filters).reduce((sum, list) => sum + (list.length > 0 ? 1 : 0), 0);
}
