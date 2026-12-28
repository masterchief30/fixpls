"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  Bell,
  Palette,
  BellOff,
  Bot,
  Boxes,
  Building2,
  CalendarDays,
  CircleDot,
  Columns3,
  Copy,
  GitBranch,
  GitPullRequest,
  Inbox,
  Keyboard,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Link2,
  ListFilter,
  ListTree,
  Plus,
  LogOut,
  RotateCcw,
  Rows3,
  Save,
  Search,
  SquareCheck,
  SquarePen,
  Star,
  Tag,
  Trash2,
  UserPlus,
  UserRound,
  Users,
  Workflow,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  DEFAULT_VIEW,
  DUE_FILTERS,
  EMPTY_FILTERS,
  NONE,
  NO_SAVED_VIEWS,
  RELATION_KINDS,
  activeFilterCount,
  branchName,
  documentTitle,
  issueKey,
  isDoneStatus,
  normalizeOpenSavedView,
  normalizeSavedViews,
  normalizeView,
  priorityLabel,
  sameView,
  type OpenSavedView,
  type RelationKind,
  type SavedView,
  type ViewScope,
  type ViewState,
} from "@/lib/tracker";
import { useStoredState } from "@/lib/use-stored-state";
import { ManageComponentsDialog } from "@/components/workspace-detail/manage-components-dialog";
import { ManageStatusesDialog } from "@/components/workspace-detail/manage-statuses-dialog";
import { ManageCategoriesDialog } from "@/components/workspace-detail/manage-categories-dialog";
import { ManageCompaniesDialog } from "@/components/workspace-detail/manage-companies-dialog";
import { BulkBar } from "./bulk-bar";
import { CommandMenu, type Command } from "./command-menu";
import { CreateIssueDialog, type DraftPreset } from "./create-issue-dialog";
import { CreatePlanningDialog, type PlanningDraft } from "./create-planning-dialog";
import { DeleteIssuesDialog } from "./delete-issues-dialog";
import { DocumentPage, DocumentsPage } from "./documents";
import { PriorityIcon, StatusIcon } from "./icons";
import { InboxView, groupNotifications, type InboxEntry, type InboxFilter } from "./inbox";
import { useFinePointer, useIssueDrag, type IssueInteraction, type ScrollTarget } from "./interaction";
import { InitiativePage, InitiativesPage } from "./initiatives";
import { IssueBoard } from "./issue-board";
import { IssueList } from "./issue-list";
import { IssueView } from "./issue-view";
import { PickerProvider } from "./picker";
import { DocumentIcon, InitiativeIcon, ProjectIcon } from "./planning-icons";
import type { PlanningNav } from "./planning-ui";
import { pageSubscribers } from "./use-planning";
import { ProjectPage, ProjectsPage } from "./projects";
import { useApplyUpdates, usePropertyPicker, type PropertyKind } from "./properties";
import { RelationIcon, relationIssueOptions, useAddRelation, useRelationPicker } from "./relations";
import { SaveViewDialog } from "./save-view-dialog";
import { SettingsPage, settingsTabFrom, type SettingsTab } from "./settings";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { TrackerSidebar, type SettingsDialog, type SidebarPage } from "./sidebar";
import { GithubSettingsDialog } from "./github-settings-dialog";
import { MembersDialog } from "./members-dialog";
import { TemplatesDialog, type UseTemplate } from "./templates-dialog";
import { Toaster, toast } from "./toaster";
import { TrackerProvider, useTracker, useTrackerActions, type TrackerInit } from "./tracker-provider";
import { useModKey } from "./use-mod-key";
import { ViewHeader, focusIssueSearch, headerButtonClass } from "./view-header";
import {
  filterIssues,
  groupIssues,
  isInGroup,
  planMove,
  sortIssues,
  visibleIssues,
  type IssueGroup,
} from "./view-model";

export function TrackerApp(init: TrackerInit) {
  return (
    <TrackerProvider init={init}>
      <PickerProvider>
        <TrackerShell />
      </PickerProvider>
      <Toaster />
    </TrackerProvider>
  );
}

const HOTKEY_PROPS: Record<string, PropertyKind> = { s: "status", p: "priority", a: "assignee", l: "label" };
/** Second key of the M chord, e.g. M then B marks the issue as blocked by another. */
const RELATION_HOTKEYS: Record<string, RelationKind> = { b: "blocked_by", x: "blocks", r: "related", d: "duplicate_of" };
const RELATION_KEYWORDS: Record<RelationKind, string> = {
  blocked_by: "relation blocker dependency depends",
  blocks: "relation blocker dependency",
  related: "relation link",
  duplicate_of: "relation dupe",
  duplicated_by: "relation dupe",
};

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el?.closest?.("input, textarea, select, [contenteditable='true']");
}

function overlayOpen() {
  return !!document.querySelector("[data-tracker-overlay], [role='dialog'], [role='menu'], [role='alertdialog']");
}

function visibleElement(selector: string) {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).find((el) => el.offsetParent !== null) ?? null;
}

function newId() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Pages for planning, each with its own query parameter. */
type PlanningPage =
  | { kind: "projects" | "initiatives" | "documents" }
  | { kind: "project" | "initiative" | "document"; id: string };

function planningPageFrom(params: { get: (key: string) => string | null; has: (key: string) => boolean }): PlanningPage | null {
  for (const kind of ["project", "initiative", "document"] as const) {
    const id = params.get(kind);
    if (id) return { kind, id };
  }
  for (const kind of ["projects", "initiatives", "documents"] as const) if (params.has(kind)) return { kind };
  return null;
}

function planningQuery(page: PlanningPage) {
  return "id" in page ? `${page.kind}=${encodeURIComponent(page.id)}` : page.kind;
}

type ViewDialogState = { mode: "create" } | { mode: "rename"; view: SavedView } | null;

function TrackerShell() {
  const data = useTracker();
  const actions = useTrackerActions();
  const openProperty = usePropertyPicker();
  const applyUpdates = useApplyUpdates();
  const finePointer = useFinePointer();
  const mod = useModKey();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const workspaceId = data.workspace.id;

  // ---- View state ---------------------------------------------------------
  // The base view backs "Issues" / "My issues"; an open saved view is a working copy on top of it.
  const [baseView, setBaseView] = useStoredState<ViewState>(`plsfix:view:${workspaceId}`, DEFAULT_VIEW, normalizeView);
  const [savedViews, setSavedViews] = useStoredState<SavedView[]>(
    `plsfix:saved-views:${workspaceId}`,
    NO_SAVED_VIEWS,
    normalizeSavedViews
  );
  const [openSaved, setOpenSaved] = useStoredState<OpenSavedView | null>(
    `plsfix:open-view:${workspaceId}`,
    null,
    normalizeOpenSavedView
  );
  const loadedView = openSaved ? savedViews.find((v) => v.id === openSaved.id) ?? null : null;
  const view = loadedView && openSaved ? openSaved.view : baseView;
  const edited = !!loadedView && !!openSaved && !sameView(openSaved.view, loadedView.view);
  const board = view.layout === "board";

  const setView = useCallback(
    (update: (v: ViewState) => ViewState) => {
      if (loadedView) setOpenSaved((current) => (current ? { ...current, view: update(current.view) } : current));
      else setBaseView(update);
    },
    [loadedView, setOpenSaved, setBaseView]
  );

  const [query, setQuery] = useState("");
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [scrollTarget, setScrollTarget] = useState<ScrollTarget | null>(null);
  /** `anchor` is where Shift+click ranges start. */
  const [selection, setSelection] = useState<{ ids: string[]; anchor: string | null }>({ ids: [], anchor: null });
  const [createState, setCreateState] = useState<{ open: boolean; preset: DraftPreset }>({ open: false, preset: {} });
  const [paletteState, setPaletteState] = useState<{ open: boolean; page: PropertyKind | null }>({ open: false, page: null });
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settings, setSettings] = useState<SettingsDialog | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [deleteTargets, setDeleteTargets] = useState<Item[] | null>(null);
  const [viewDialog, setViewDialog] = useState<ViewDialogState>(null);
  const [planningDraft, setPlanningDraft] = useState<PlanningDraft | null>(null);
  /** A document that was just created, so its title is ready to type over. */
  const [newDocumentId, setNewDocumentId] = useState<string | null>(null);
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>("all");
  const chord = useRef<{ key: string; at: number } | null>(null);
  const addRelation = useAddRelation();
  const { pickIssue: pickRelatedIssue, pickRelation } = useRelationPicker();

  // ---- Derived view -------------------------------------------------------
  const groups = useMemo(() => {
    const filtered = filterIssues(data.items, view, data, query);
    return groupIssues(sortIssues(filtered, view), view, data);
  }, [data, view, query]);
  const visible = useMemo(() => visibleIssues(groups, view.collapsed), [groups, view.collapsed]);
  const boardColumns = useMemo(() => groups.filter((g) => !view.collapsed.includes(g.id)), [groups, view.collapsed]);
  const issueCount = useMemo(() => groups.reduce((n, g) => n + g.issues.length, 0), [groups]);
  const counts = useMemo(() => {
    const active = data.items.filter((i) => !i.archived_at && !isDoneStatus(i.status));
    return { all: active.length, mine: active.filter((i) => i.assignee_id === data.currentUser.id).length };
  }, [data.items, data.currentUser.id]);

  const selectedSet = useMemo(() => new Set(selection.ids), [selection.ids]);
  const selectedIssues = useMemo(() => visible.filter((i) => selectedSet.has(i.id)), [visible, selectedSet]);
  const selectionActive = selectedIssues.length > 0;

  // ---- Open issue (URL driven) ------------------------------------------
  const issueParam = searchParams.get("issue");
  const openIssue = issueParam ? data.items.find((i) => String(i.item_number) === issueParam) ?? null : null;

  // ---- Inbox (URL driven: ?inbox, ?inbox&issue=N) ------------------------
  const inboxOpen = searchParams.has("inbox");

  // ---- Planning pages (URL driven: ?projects, ?project=ID, ?project=ID&issue=N) ----
  const planningPage = useMemo(() => (inboxOpen ? null : planningPageFrom(searchParams)), [inboxOpen, searchParams]);
  /** A page open inside the inbox, from a mention: ?inbox&document=ID. */
  const inboxPage = useMemo(() => (inboxOpen ? planningPageFrom(searchParams) : null), [inboxOpen, searchParams]);
  const shownPage = planningPage ?? inboxPage;
  // ---- Your settings (URL driven: ?settings, ?settings=api) ----------------
  const settingsTab = inboxOpen || planningPage || issueParam ? null : settingsTabFrom(searchParams);

  /** Place in the issue list; planning pages show their own issues, so there's no next or previous. */
  const openIndex = openIssue && !planningPage ? visible.findIndex((i) => i.id === openIssue.id) : -1;
  /** The page an open issue goes back to; empty for the issue list. */
  const pageQuery = inboxOpen ? "inbox" : planningPage ? planningQuery(planningPage) : "";
  const openIssueId = openIssue?.id ?? null;
  const openInboxKey = !inboxOpen
    ? null
    : openIssueId
      ? `issue:${openIssueId}`
      : inboxPage && "id" in inboxPage
        ? `${inboxPage.kind}:${inboxPage.id}`
        : null;
  const inboxEntries = useMemo(() => {
    const entries = groupNotifications(data.notifications, data);
    // Keep the open entry listed after opening it marks it read.
    return inboxFilter === "unread" ? entries.filter((e) => e.unread || e.key === openInboxKey) : entries;
  }, [data, inboxFilter, openInboxKey]);
  const inboxIndex = openInboxKey ? inboxEntries.findIndex((e) => e.key === openInboxKey) : -1;
  const inboxEntry = inboxIndex === -1 ? null : inboxEntries[inboxIndex];

  const focusIssue = useCallback((id: string) => {
    setFocusedId(id);
    setScrollTarget((previous) => ({ id, token: (previous?.token ?? 0) + 1 }));
  }, []);

  const showIssue = useCallback(
    (issue: Item, mode: "push" | "replace" = "push") => {
      const url = `${pathname}?${pageQuery ? `${pageQuery}&` : ""}issue=${issue.item_number}`;
      if (mode === "push") window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
      focusIssue(issue.id);
    },
    [pathname, pageQuery, focusIssue]
  );

  /** Opens an issue in the list context, leaving the inbox. */
  const showIssueInList = useCallback(
    (issue: Item) => {
      window.history.pushState(null, "", `${pathname}?issue=${issue.item_number}`);
      focusIssue(issue.id);
    },
    [pathname, focusIssue]
  );

  const closeIssue = useCallback(() => {
    window.history.pushState(null, "", pageQuery ? `${pathname}?${pageQuery}` : pathname);
  }, [pathname, pageQuery]);

  const goList = useCallback(() => {
    window.history.pushState(null, "", pathname);
  }, [pathname]);

  const goInbox = useCallback(() => {
    window.history.pushState(null, "", `${pathname}?inbox`);
  }, [pathname]);

  const goPlanning = useCallback(
    (page: PlanningPage) => window.history.pushState(null, "", `${pathname}?${planningQuery(page)}`),
    [pathname]
  );

  const goSettings = useCallback(
    (tab?: SettingsTab) => window.history.pushState(null, "", `${pathname}?settings${tab ? `=${tab}` : ""}`),
    [pathname]
  );

  const openInboxEntry = useCallback(
    (entry: InboxEntry, mode: "push" | "replace" = "push") => {
      const { subject } = entry;
      if (subject.kind === "issue") return showIssue(subject.issue, mode);
      const url = `${pathname}?inbox&${planningQuery({ kind: subject.kind, id: subject.id })}`;
      if (mode === "push") window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    [pathname, showIssue]
  );

  // Opening a notification marks it read once; U can still mark it unread while it stays open.
  const markedOpenKey = useRef<string | null>(null);
  useEffect(() => {
    if (!inboxEntry) {
      markedOpenKey.current = null;
      return;
    }
    if (markedOpenKey.current === inboxEntry.key) return;
    markedOpenKey.current = inboxEntry.key;
    const unread = inboxEntry.notifications.filter((n) => !n.read_at).map((n) => n.id);
    if (unread.length > 0) void actions.markNotificationsRead(unread, true);
  }, [inboxEntry, actions]);

  const toggleInboxRead = useCallback(
    (entry: InboxEntry) => {
      const read = entry.unread;
      void actions.markNotificationsRead(
        entry.notifications.map((n) => n.id),
        read
      );
      toast(read ? "Marked as read" : "Marked as unread");
    },
    [actions]
  );

  const deleteInboxEntry = useCallback(
    (entry: InboxEntry) => {
      const index = inboxEntries.findIndex((e) => e.key === entry.key);
      const next = inboxEntries[index + 1] ?? inboxEntries[index - 1] ?? null;
      void actions.deleteNotifications(entry.notifications.map((n) => n.id));
      if (openInboxKey === entry.key) {
        if (next) openInboxEntry(next, "replace");
        else closeIssue();
      }
    },
    [inboxEntries, actions, openInboxKey, openInboxEntry, closeIssue]
  );

  const openProject = shownPage?.kind === "project" ? data.projectById.get(shownPage.id) ?? null : null;
  const openInitiative = shownPage?.kind === "initiative" ? data.initiativeById.get(shownPage.id) ?? null : null;
  const openDocument = shownPage?.kind === "document" ? data.documentById.get(shownPage.id) ?? null : null;
  const planningName =
    openProject?.name ??
    openInitiative?.name ??
    openDocument?.title ??
    (shownPage && !("id" in shownPage) ? { projects: "Projects", initiatives: "Initiatives", documents: "Documents" }[shownPage.kind] : null);

  useEffect(() => {
    const page = settingsTab ? "Settings" : planningName;
    document.title = !openIssue && page ? `${page} · ${data.workspace.name}` : documentTitle(data.workspace.name, openIssue);
  }, [openIssue, planningName, settingsTab, data.workspace.name]);

  const focused = focusedId ? data.items.find((i) => i.id === focusedId) ?? null : null;
  /** The issue list is on screen (no issue page, not the inbox, a planning page or settings). */
  const inList = !issueParam && !inboxOpen && !planningPage && !settingsTab;
  const target = openIssue ?? (inList ? focused : null);
  /** What property shortcuts and commands act on: the selection, else the open or focused issue. */
  const targets = useMemo(
    () => (inList && selectionActive ? selectedIssues : target ? [target] : []),
    [inList, selectionActive, selectedIssues, target]
  );

  // ---- Navigation ---------------------------------------------------------
  const openCreate = useCallback(
    (preset: DraftPreset = {}) => {
      const base: DraftPreset = !planningPage && view.scope === "mine" ? { assignee_id: data.currentUser.id } : {};
      if (openProject) base.project_id = openProject.id;
      setCreateState({ open: true, preset: { ...base, ...preset } });
    },
    [view.scope, data.currentUser.id, planningPage, openProject]
  );

  const createSubIssue = useCallback(
    (parent: Item) =>
      openCreate({
        parent_id: parent.id,
        component_id: parent.component_id,
        owner_company_id: parent.owner_company_id,
        project_id: parent.project_id,
      }),
    [openCreate]
  );

  const createInGroup = useCallback(
    (group: IssueGroup) => {
      const value = group.value === NONE ? null : group.value;
      switch (group.kind) {
        case "status":
          return openCreate({ status: group.value });
        case "priority":
          return openCreate({ priority: Number(group.value) });
        case "assignee":
          return openCreate({ assignee_id: value });
        case "label":
          return openCreate({ category_id: value });
        case "project":
          return openCreate({ project_id: value });
        default:
          return openCreate();
      }
    },
    [openCreate]
  );

  const moveFocus = useCallback(
    (delta: 1 | -1) => {
      if (visible.length === 0) return null;
      const index = visible.findIndex((i) => i.id === focusedId);
      const next =
        index === -1 ? (delta === 1 ? 0 : visible.length - 1) : Math.min(Math.max(index + delta, 0), visible.length - 1);
      focusIssue(visible[next].id);
      return visible[next].id;
    },
    [visible, focusedId, focusIssue]
  );

  const moveFocusBoard = useCallback(
    (dx: number, dy: number) => {
      const column = boardColumns.findIndex((g) => g.issues.some((i) => i.id === focusedId));
      if (column === -1) {
        const first = boardColumns.find((g) => g.issues.length > 0)?.issues[0];
        if (first) focusIssue(first.id);
        return first?.id ?? null;
      }
      const row = boardColumns[column].issues.findIndex((i) => i.id === focusedId);
      let next: Item | undefined;
      if (dy !== 0) {
        const list = boardColumns[column].issues;
        next = list[Math.min(Math.max(row + dy, 0), list.length - 1)];
      } else {
        let k = column + dx;
        while (k >= 0 && k < boardColumns.length && boardColumns[k].issues.length === 0) k += dx;
        const list = boardColumns[k]?.issues;
        next = list ? list[Math.min(row, list.length - 1)] : undefined;
      }
      if (next) focusIssue(next.id);
      return next?.id ?? null;
    },
    [boardColumns, focusedId, focusIssue]
  );

  const moveVertical = useCallback(
    (delta: 1 | -1) => (board ? moveFocusBoard(0, delta) : moveFocus(delta)),
    [board, moveFocusBoard, moveFocus]
  );

  const stepIssue = useCallback(
    (delta: 1 | -1) => {
      if (inboxOpen) {
        const index = inboxIndex === -1 ? (delta === 1 ? 0 : inboxEntries.length - 1) : inboxIndex + delta;
        const next = inboxEntries[index];
        if (next) openInboxEntry(next, openInboxKey ? "replace" : "push");
        return;
      }
      if (openIndex === -1) return;
      const next = visible[openIndex + delta];
      if (next) showIssue(next, "replace");
    },
    [inboxOpen, inboxIndex, inboxEntries, openInboxEntry, openInboxKey, openIndex, visible, showIssue]
  );

  // ---- Selection ----------------------------------------------------------
  const toggleSelect = useCallback(
    (id: string, range = false) => {
      const current = selectedIssues.map((i) => i.id);
      const { anchor } = selection;
      if (range && anchor && anchor !== id) {
        const ids = visible.map((i) => i.id);
        const a = ids.indexOf(anchor);
        const b = ids.indexOf(id);
        if (a !== -1 && b !== -1) {
          const [from, to] = a < b ? [a, b] : [b, a];
          const union = new Set([...current, ...ids.slice(from, to + 1)]);
          setSelection({ ids: ids.filter((x) => union.has(x)), anchor });
          return;
        }
      }
      setSelection({ ids: current.includes(id) ? current.filter((x) => x !== id) : [...current, id], anchor: id });
    },
    [selectedIssues, selection, visible]
  );

  const extendSelection = useCallback(
    (delta: 1 | -1) => {
      const from = focusedId && visible.some((i) => i.id === focusedId) ? focusedId : null;
      const to = moveVertical(delta);
      if (!to) return;
      const ids = new Set(selectedIssues.map((i) => i.id));
      if (from) ids.add(from);
      ids.add(to);
      setSelection((previous) => ({
        ids: visible.map((i) => i.id).filter((id) => ids.has(id)),
        anchor: previous.anchor ?? from ?? to,
      }));
    },
    [focusedId, visible, moveVertical, selectedIssues]
  );

  const selectAll = useCallback(() => {
    setSelection({ ids: visible.map((i) => i.id), anchor: visible[0]?.id ?? null });
  }, [visible]);

  const clearSelection = useCallback(() => setSelection({ ids: [], anchor: null }), []);

  const onIssueClick = useCallback(
    (issue: Item, event: React.MouseEvent) => {
      if (event.metaKey || event.ctrlKey) toggleSelect(issue.id);
      else if (event.shiftKey) toggleSelect(issue.id, true);
      else if (selectionActive && !finePointer) toggleSelect(issue.id);
      else showIssue(issue);
    },
    [toggleSelect, selectionActive, finePointer, showIssue]
  );

  // ---- Issue actions ------------------------------------------------------
  const moveIssues = useCallback(
    (ids: string[], group: IssueGroup, index: number) => {
      const byId = new Map(data.items.map((i) => [i.id, i]));
      const moving = ids.map((id) => byId.get(id)).filter((i): i is Item => !!i);
      if (moving.length === 0) return;
      const manual = view.orderBy === "manual";
      if (!manual && moving.every((i) => isInGroup(i, group))) {
        toast("Switch ordering to Manual to reorder", { description: "Display → Ordering → Manual" });
        return;
      }
      const updates = planMove(moving, group, index, manual);
      if (updates.length === 0) return;
      void applyUpdates(updates, moving.length > 1 ? `Moved ${moving.length} issues to ${group.label}` : undefined);
    },
    [data.items, view.orderBy, applyUpdates]
  );

  const orderedIds = useMemo(() => visible.map((i) => i.id), [visible]);
  const drag = useIssueDrag({ selectedIds: selectedSet, orderedIds, onMove: moveIssues });

  const interaction: IssueInteraction = useMemo(
    () => ({
      focusedId,
      selectedIds: selectedSet,
      selectionActive,
      onFocus: setFocusedId,
      onClick: onIssueClick,
      onToggleSelect: (issue, range) => toggleSelect(issue.id, range),
      drag,
    }),
    [focusedId, selectedSet, selectionActive, onIssueClick, toggleSelect, drag]
  );

  const reorder = useCallback(
    (issue: Item, direction: "up" | "down") => {
      if (view.orderBy !== "manual") {
        toast("Switch ordering to Manual to reorder", { description: "Display → Ordering → Manual" });
        return;
      }
      const group = groups.find((g) => g.issues.some((i) => i.id === issue.id));
      if (!group) return;
      const index = group.issues.findIndex((i) => i.id === issue.id);
      const neighbour = group.issues[direction === "up" ? index - 1 : index + 1];
      if (neighbour) void actions.swapOrder(issue, neighbour, direction);
    },
    [view.orderBy, groups, actions]
  );

  const toggleAssignMe = useCallback(
    (issues: Item[]) => {
      if (issues.length === 0) return;
      const me = data.currentUser.id;
      const allMine = issues.every((i) => i.assignee_id === me);
      const patch = { assignee_id: allMine ? null : me };
      if (issues.length === 1) {
        const key = issueKey(data.prefix, issues[0]);
        void actions.updateIssue(issues[0].id, patch);
        toast(allMine ? `Unassigned ${key}` : `Assigned ${key} to you`);
      } else {
        void applyUpdates(
          issues.map((i) => ({ id: i.id, patch })),
          allMine ? `Unassigned ${issues.length} issues` : `Assigned ${issues.length} issues to you`
        );
      }
    },
    [actions, applyUpdates, data.currentUser.id, data.prefix]
  );

  const toggleArchive = useCallback(
    (issues: Item[]) => {
      if (issues.length === 0) return;
      const restore = issues.every((i) => i.archived_at);
      const changing = issues.filter((i) => !!i.archived_at === restore);
      const archived_at = restore ? null : new Date().toISOString();
      const subject = changing.length === 1 ? issueKey(data.prefix, changing[0]) : `${changing.length} issues`;
      void applyUpdates(
        changing.map((i) => ({ id: i.id, patch: { archived_at } })),
        `${restore ? "Restored" : "Archived"} ${subject}`
      );
      const gone = new Set(changing.map((i) => i.id));
      setSelection((previous) => ({ ...previous, ids: previous.ids.filter((id) => !gone.has(id)) }));
    },
    [applyUpdates, data.prefix]
  );

  const toggleSubscribed = useCallback(
    (issue: Item) => {
      const subscribed = !data.subscribedIds.has(issue.id);
      void actions.setSubscribed(issue.id, subscribed).then((ok) => {
        if (ok) toast(`${subscribed ? "Subscribed to" : "Unsubscribed from"} ${issueKey(data.prefix, issue)}`);
      });
    },
    [actions, data.subscribedIds, data.prefix]
  );

  /** The project, initiative or document on screen, including one opened from the inbox. */
  const openPage = useMemo(
    () => (!openIssue && planningName && shownPage && "id" in shownPage ? { kind: shownPage.kind, id: shownPage.id, name: planningName } : null),
    [openIssue, planningName, shownPage]
  );
  const pageSubscribed =
    !!openPage && pageSubscribers(data.planningSubscriptions, openPage.kind, openPage.id).includes(data.currentUser.id);
  const togglePageSubscribed = useCallback(() => {
    if (!openPage) return;
    void actions.setPageSubscribed(openPage.kind, openPage.id, !pageSubscribed).then((ok) => {
      if (ok) toast(`${pageSubscribed ? "Unsubscribed from" : "Subscribed to"} ${openPage.name}`);
    });
  }, [actions, openPage, pageSubscribed]);

  const toggleFavorite = useCallback(
    (issue: Item) => {
      const favorite = !data.favoriteIds.includes(issue.id);
      void actions.toggleFavorite(issue.id).then((ok) => {
        if (ok) toast(`${favorite ? "Added" : "Removed"} ${issueKey(data.prefix, issue)} ${favorite ? "to" : "from"} favourites`);
      });
    },
    [actions, data.favoriteIds, data.prefix]
  );

  /** Where a keyboard-opened picker for `targets` should appear. */
  const anchorFor = useCallback(
    (kind: PropertyKind) => {
      const first = targets[0];
      if (!first) return null;
      if (inList && selectionActive) {
        return visibleElement(`[data-bulk-prop="${kind}"]`) ?? visibleElement("[data-bulk-prop]");
      }
      if (openIssue) return visibleElement(`[data-detail-prop="${kind}"]`) ?? visibleElement("main textarea");
      return (
        visibleElement(`[data-issue-id="${first.id}"] [data-prop="${kind}"]`) ??
        visibleElement(`[data-issue-id="${first.id}"]`)
      );
    },
    [targets, inList, openIssue, selectionActive]
  );

  const pickFor = useCallback(
    (kind: PropertyKind) => {
      const anchor = anchorFor(kind);
      if (anchor) openProperty(kind, targets, anchor);
    },
    [anchorFor, targets, openProperty]
  );

  const pickRelationFor = useCallback(
    (kind: RelationKind | null) => {
      const anchor = anchorFor("status");
      if (!anchor) return;
      if (kind) pickRelatedIssue(kind, targets, anchor);
      else pickRelation(targets, anchor);
    },
    [anchorFor, targets, pickRelatedIssue, pickRelation]
  );

  const requestDelete = useCallback(
    (issues: Item[]) => {
      if (issues.length === 0) return;
      if (!data.isAdmin) {
        toast.error("Only workspace admins can delete issues");
        return;
      }
      setDeleteTargets(issues);
    },
    [data.isAdmin]
  );

  const confirmDelete = useCallback(async () => {
    if (!deleteTargets) return;
    const deleted = await actions.deleteIssues(deleteTargets.map((i) => i.id));
    if (deleted.length === 0) return;
    const gone = new Set(deleted);
    const first = deleteTargets.find((i) => gone.has(i.id));
    toast(deleted.length === 1 && first ? `${issueKey(data.prefix, first)} deleted` : `${deleted.length} issues deleted`);
    setSelection((previous) => ({ ...previous, ids: previous.ids.filter((id) => !gone.has(id)) }));
    if (focusedId && gone.has(focusedId)) setFocusedId(null);
    if (openIssue && gone.has(openIssue.id)) closeIssue();
    setDeleteTargets(null);
  }, [deleteTargets, actions, data.prefix, focusedId, openIssue, closeIssue]);

  const copyText = useCallback(async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`Copied ${label}`);
    } catch {
      toast.error("Couldn't copy to clipboard");
    }
  }, []);

  const focusSearch = useCallback(() => {
    goList();
    window.setTimeout(focusIssueSearch, 50);
  }, [goList]);

  const logout = useCallback(async () => {
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }, [router]);

  // ---- Views ----------------------------------------------------------------
  const goScope = useCallback(
    (scope: ViewScope) => {
      goList();
      setOpenSaved(null);
      setBaseView((v) => ({ ...v, scope, tab: v.tab === "archived" ? "active" : v.tab }));
    },
    [goList, setOpenSaved, setBaseView]
  );

  const goArchive = useCallback(() => {
    goList();
    clearSelection();
    setOpenSaved(null);
    setBaseView((v) => ({ ...v, scope: "all", tab: "archived" }));
  }, [goList, clearSelection, setOpenSaved, setBaseView]);

  const toggleLayout = useCallback(() => {
    if (!inList) goList();
    setView((v) => ({ ...v, layout: v.layout === "board" ? "list" : "board" }));
  }, [inList, goList, setView]);

  /** Escape goes up a level: an open project to all projects, a document to where it's kept. */
  const goUp = useCallback(() => {
    if (!shownPage || !("id" in shownPage)) return;
    if (shownPage.kind === "project") goPlanning({ kind: "projects" });
    else if (shownPage.kind === "initiative") goPlanning({ kind: "initiatives" });
    else if (openDocument?.project_id) goPlanning({ kind: "project", id: openDocument.project_id });
    else if (openDocument?.initiative_id) goPlanning({ kind: "initiative", id: openDocument.initiative_id });
    else goPlanning({ kind: "documents" });
  }, [shownPage, openDocument, goPlanning]);

  /** Shows a project's issues in the main list, grouped by status. */
  const openProjectView = useCallback(
    (projectId: string) => {
      goList();
      setQuery("");
      clearSelection();
      setOpenSaved(null);
      setBaseView((v) => ({
        ...v,
        scope: "all",
        tab: "all",
        groupBy: "status",
        showSubIssues: true,
        filters: { ...EMPTY_FILTERS, project: [projectId] },
      }));
    },
    [goList, clearSelection, setOpenSaved, setBaseView]
  );

  const nav: PlanningNav = useMemo(
    () => ({
      openIssue: (issue) => showIssue(issue),
      openProjects: () => goPlanning({ kind: "projects" }),
      openProject: (id) => goPlanning({ kind: "project", id }),
      openInitiatives: () => goPlanning({ kind: "initiatives" }),
      openInitiative: (id) => goPlanning({ kind: "initiative", id }),
      openDocuments: () => goPlanning({ kind: "documents" }),
      openDocument: (id, created) => {
        setNewDocumentId(created ? id : null);
        goPlanning({ kind: "document", id });
      },
      openSidebar: () => setSidebarOpen(true),
    }),
    [showIssue, goPlanning]
  );

  const createDocumentHere = useCallback(async () => {
    const created = await actions.createDocument({
      project_id: openProject?.id ?? null,
      initiative_id: openInitiative?.id ?? null,
    });
    if (created) nav.openDocument(created.id, true);
  }, [actions, openProject, openInitiative, nav]);

  const applyTemplate = useCallback(
    async (use: UseTemplate) => {
      if (use.kind === "issue") {
        openCreate({ templateId: use.template.id });
        return;
      }
      if (use.kind === "document") {
        const created = await actions.createDocument(
          { project_id: openProject?.id ?? null, initiative_id: openInitiative?.id ?? null },
          { title: use.template.title, content: use.template.content }
        );
        if (created) nav.openDocument(created.id, true);
        return;
      }
      setPlanningDraft({ kind: "project", initiativeId: openInitiative?.id, templateId: use.template.id });
    },
    [actions, openProject, openInitiative, openCreate, nav]
  );

  const openSavedView = useCallback(
    (saved: SavedView) => {
      goList();
      setQuery("");
      clearSelection();
      setOpenSaved({ id: saved.id, view: saved.view });
    },
    [goList, clearSelection, setOpenSaved]
  );

  const saveViewAs = useCallback(
    (name: string) => {
      const id = newId();
      setSavedViews((list) => [...list, { id, name, view: { ...view, collapsed: [] } }]);
      setOpenSaved({ id, view });
      toast(`Saved view “${name}”`);
    },
    [view, setSavedViews, setOpenSaved]
  );

  const updateSavedView = useCallback(
    (saved: SavedView) => {
      setSavedViews((list) => list.map((v) => (v.id === saved.id ? { ...v, view: { ...view, collapsed: [] } } : v)));
      setOpenSaved({ id: saved.id, view });
      toast(`Updated “${saved.name}”`);
    },
    [view, setSavedViews, setOpenSaved]
  );

  const renameSavedView = useCallback(
    (saved: SavedView, name: string) => setSavedViews((list) => list.map((v) => (v.id === saved.id ? { ...v, name } : v))),
    [setSavedViews]
  );

  const deleteSavedView = useCallback(
    (saved: SavedView) => {
      const index = savedViews.findIndex((v) => v.id === saved.id);
      const wasOpen = openSaved?.id === saved.id ? openSaved : null;
      setSavedViews((list) => list.filter((v) => v.id !== saved.id));
      if (wasOpen) setOpenSaved(null);
      toast(`Deleted view “${saved.name}”`, {
        action: {
          label: "Undo",
          onClick: () => {
            setSavedViews((list) => {
              const next = list.filter((v) => v.id !== saved.id);
              next.splice(Math.max(index, 0), 0, saved);
              return next;
            });
            if (wasOpen) setOpenSaved(wasOpen);
          },
        },
      });
    },
    [savedViews, openSaved, setSavedViews, setOpenSaved]
  );

  const resetSavedView = useCallback(() => {
    if (loadedView) setOpenSaved({ id: loadedView.id, view: { ...loadedView.view, collapsed: view.collapsed } });
  }, [loadedView, view.collapsed, setOpenSaved]);

  const suggestedViewName = useMemo(() => {
    const names: string[] = [];
    const { filters } = view;
    for (const id of filters.label) names.push(id === NONE ? "No label" : data.categoryById.get(id)?.name ?? "");
    for (const status of filters.status) names.push(status);
    for (const value of filters.priority) names.push(priorityLabel(value));
    for (const id of filters.assignee) names.push(id === NONE ? "Unassigned" : data.personLabel(id));
    for (const id of filters.component) names.push(id === NONE ? "No component" : data.componentById.get(id)?.name ?? "");
    for (const id of filters.project) names.push(id === NONE ? "No project" : data.projectById.get(id)?.name ?? "");
    for (const id of filters.owner) names.push(id === NONE ? "No owner" : data.companyById.get(id)?.name ?? "");
    for (const bucket of filters.due) names.push(DUE_FILTERS.find((f) => f.value === bucket)?.label ?? "");
    const parts = names.filter(Boolean).slice(0, 3);
    if (parts.length) return parts.join(" · ");
    return `${view.scope === "mine" ? "My issues" : "Issues"}${board ? " board" : ""}`;
  }, [view, data, board]);

  // ---- Hotkeys ------------------------------------------------------------
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const modKey = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (modKey && key === "k") {
        event.preventDefault();
        setPaletteState((s) => ({ open: !s.open, page: null }));
        return;
      }
      if (event.defaultPrevented || isTyping(event.target) || overlayOpen()) return;

      if (modKey) {
        if (event.shiftKey && (event.code === "Period" || key === ">") && target) {
          event.preventDefault();
          void copyText(branchName(data.prefix, target), "branch name");
        } else if (key === "." && target) {
          event.preventDefault();
          void copyText(issueKey(data.prefix, target), issueKey(data.prefix, target));
        } else if (key === "b") {
          event.preventDefault();
          toggleLayout();
        } else if (key === "a" && inList) {
          event.preventDefault();
          selectAll();
        } else if ((key === "backspace" || key === "delete") && targets.length > 0) {
          event.preventDefault();
          requestDelete(targets);
        }
        return;
      }

      const now = Date.now();
      const pending = chord.current && now - chord.current.at < 1000 ? chord.current.key : null;
      chord.current = null;
      if (pending === "g" && ["m", "i", "n", "p", "t", "d"].includes(key)) {
        event.preventDefault();
        if (key === "n") goInbox();
        else if (key === "p") nav.openProjects();
        else if (key === "t") nav.openInitiatives();
        else if (key === "d") nav.openDocuments();
        else goScope(key === "m" ? "mine" : "all");
        return;
      }
      if (pending === "m" && RELATION_HOTKEYS[key] && targets.length > 0) {
        event.preventDefault();
        pickRelationFor(RELATION_HOTKEYS[key]);
        return;
      }

      if (event.altKey) {
        if (inList && focused && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
          event.preventDefault();
          reorder(focused, event.key === "ArrowUp" ? "up" : "down");
        }
        return;
      }

      if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      if (event.shiftKey && inList && ["j", "k", "arrowdown", "arrowup"].includes(key)) {
        event.preventDefault();
        extendSelection(key === "j" || key === "arrowdown" ? 1 : -1);
        return;
      }

      if (event.shiftKey && key === "s") {
        if (target) {
          event.preventDefault();
          toggleSubscribed(target);
        } else if (openPage) {
          event.preventDefault();
          togglePageSubscribed();
        }
        return;
      }

      if (event.shiftKey && key === "p") {
        if (targets.length > 0) {
          event.preventDefault();
          pickFor("project");
        }
        return;
      }

      switch (key) {
        case "g":
        case "m":
          chord.current = { key, at: now };
          return;
        case "c":
          event.preventDefault();
          openCreate();
          return;
        case "/":
          event.preventDefault();
          if (inList) focusIssueSearch();
          else if (!openIssue || inboxOpen) focusSearch();
          return;
        case "j":
        case "arrowdown":
          if (planningPage || settingsTab) return;
          event.preventDefault();
          if (openIssue || inboxOpen) stepIssue(1);
          else moveVertical(1);
          return;
        case "k":
        case "arrowup":
          if (planningPage || settingsTab) return;
          event.preventDefault();
          if (openIssue || inboxOpen) stepIssue(-1);
          else moveVertical(-1);
          return;
        case "arrowleft":
        case "arrowright":
          if (board && inList) {
            event.preventDefault();
            moveFocusBoard(key === "arrowleft" ? -1 : 1, 0);
          }
          return;
        case "x":
          if (inList && focused) {
            event.preventDefault();
            toggleSelect(focused.id);
          }
          return;
        case "u":
          if (inboxEntry) {
            event.preventDefault();
            toggleInboxRead(inboxEntry);
          }
          return;
        case "backspace":
        case "delete":
          if (inboxEntry) {
            event.preventDefault();
            deleteInboxEntry(inboxEntry);
          }
          return;
        case "enter":
        case "o":
          if (key === "enter" && (event.target as HTMLElement).closest?.("button, a")) return;
          if (inList && focused) {
            event.preventDefault();
            showIssue(focused);
          }
          return;
        case "escape":
          if (openIssue || inboxPage) {
            event.preventDefault();
            closeIssue();
          } else if (planningPage) {
            event.preventDefault();
            goUp();
          } else if (settingsTab) {
            event.preventDefault();
            goList();
          } else if (selectionActive) {
            clearSelection();
          } else if (query) {
            setQuery("");
          } else {
            setFocusedId(null);
          }
          return;
        case "i":
          if (targets.length > 0) {
            event.preventDefault();
            toggleAssignMe(targets);
          }
          return;
        case "d":
          if (event.shiftKey && targets.length > 0) {
            event.preventDefault();
            pickFor("due");
          }
          return;
      }

      const property = HOTKEY_PROPS[key];
      if (property && targets.length > 0) {
        event.preventDefault();
        pickFor(property);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    target,
    targets,
    focused,
    openIssue,
    inList,
    inboxOpen,
    planningPage,
    settingsTab,
    goList,
    goUp,
    nav,
    inboxEntry,
    inboxPage,
    query,
    board,
    selectionActive,
    data.prefix,
    openCreate,
    moveVertical,
    moveFocusBoard,
    stepIssue,
    showIssue,
    closeIssue,
    reorder,
    toggleAssignMe,
    toggleSelect,
    extendSelection,
    selectAll,
    clearSelection,
    requestDelete,
    toggleLayout,
    goScope,
    goInbox,
    focusSearch,
    pickFor,
    pickRelationFor,
    toggleSubscribed,
    openPage,
    togglePageSubscribed,
    toggleInboxRead,
    deleteInboxEntry,
    copyText,
  ]);

  // ---- Command menu -----------------------------------------------------
  const commands: Command[] = useMemo(() => {
    const list: Command[] = [];
    if (openPage && targets.length === 0) {
      list.push({
        id: "subscribe-page",
        group: openPage.name,
        label: `${pageSubscribed ? "Unsubscribe from" : "Subscribe to"} ${openPage.kind}`,
        shortcut: ["Shift", "S"],
        keywords: "notifications notify follow watch",
        icon: pageSubscribed ? <BellOff className="size-3.5" /> : <Bell className="size-3.5" />,
        run: togglePageSubscribed,
      });
    }
    if (targets.length > 0) {
      const single = targets.length === 1 ? targets[0] : null;
      const group = single ? issueKey(data.prefix, single) : `${targets.length} selected issues`;
      const allMine = targets.every((i) => i.assignee_id === data.currentUser.id);
      list.push(
        {
          id: "status",
          group,
          label: "Change status…",
          page: "status",
          shortcut: ["S"],
          icon: <StatusIcon name={single?.status ?? "In progress"} />,
        },
        {
          id: "priority",
          group,
          label: "Set priority…",
          page: "priority",
          shortcut: ["P"],
          icon: <PriorityIcon value={single?.priority ?? 2} />,
        },
        { id: "assignee", group, label: "Assign to…", page: "assignee", shortcut: ["A"], icon: <UserRound className="size-3.5" /> },
        {
          id: "assign-me",
          group,
          label: allMine ? "Unassign from me" : "Assign to me",
          shortcut: ["I"],
          icon: <UserRound className="size-3.5" />,
          run: () => toggleAssignMe(targets),
        },
        { id: "label", group, label: "Change label…", page: "label", shortcut: ["L"], icon: <Tag className="size-3.5" /> },
        { id: "component", group, label: "Set component…", page: "component", icon: <Boxes className="size-3.5" /> },
        { id: "project", group, label: "Add to project…", page: "project", shortcut: ["Shift", "P"], keywords: "move", icon: <ProjectIcon /> },
        { id: "owner", group, label: "Set owner company…", page: "owner", icon: <Building2 className="size-3.5" /> },
        {
          id: "due",
          group,
          label: "Set due date…",
          page: "due",
          shortcut: ["Shift", "D"],
          keywords: "deadline",
          icon: <CalendarDays className="size-3.5" />,
        },
        { id: "parent", group, label: "Set parent issue…", page: "parent", keywords: "sub-issue", icon: <ListTree className="size-3.5" /> }
      );
      const withParent = targets.filter((i) => i.parent_id);
      if (withParent.length > 0) {
        list.push({
          id: "remove-parent",
          group,
          label: "Remove parent",
          icon: <ListTree className="size-3.5" />,
          run: () =>
            void applyUpdates(
              withParent.map((i) => ({ id: i.id, patch: { parent_id: null } })),
              withParent.length > 1 ? `Removed parent from ${withParent.length} issues` : undefined
            ),
        });
      }
      const relationOptions = relationIssueOptions(data, targets);
      for (const { kind, action } of RELATION_KINDS) {
        if (kind === "duplicated_by" && !single) continue;
        const hotkey = Object.keys(RELATION_HOTKEYS).find((k) => RELATION_HOTKEYS[k] === kind);
        list.push({
          id: `relation-${kind}`,
          group,
          label: action,
          keywords: RELATION_KEYWORDS[kind],
          shortcut: hotkey ? ["M", hotkey.toUpperCase()] : undefined,
          icon: <RelationIcon kind={kind} />,
          choices: { placeholder: action, options: relationOptions, onSelect: (otherId) => void addRelation(kind, targets, otherId) },
        });
      }
      const allArchived = targets.every((i) => i.archived_at);
      list.push({
        id: "archive",
        group,
        label: allArchived ? (single ? "Restore issue" : `Restore ${targets.length} issues`) : single ? "Archive issue" : `Archive ${targets.length} issues`,
        keywords: "archive restore unarchive hide",
        icon: allArchived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />,
        run: () => toggleArchive(targets),
      });
      if (single) {
        const key = issueKey(data.prefix, single);
        const subscribed = data.subscribedIds.has(single.id);
        const favorite = data.favoriteIds.includes(single.id);
        list.push(
          {
            id: "subscribe",
            group,
            label: subscribed ? "Unsubscribe from issue" : "Subscribe to issue",
            shortcut: ["Shift", "S"],
            keywords: "notifications notify follow watch",
            icon: subscribed ? <BellOff className="size-3.5" /> : <Bell className="size-3.5" />,
            run: () => toggleSubscribed(single),
          },
          {
            id: "favorite",
            group,
            label: favorite ? "Remove from favourites" : "Add to favourites",
            keywords: "favorite star pin",
            icon: <Star className="size-3.5" />,
            run: () => toggleFavorite(single),
          }
        );
        list.push(
          { id: "add-sub-issue", group, label: "Add sub-issue", icon: <Plus className="size-3.5" />, run: () => createSubIssue(single) },
          { id: "copy-id", group, label: "Copy issue ID", shortcut: [mod, "."], icon: <Copy className="size-3.5" />, run: () => copyText(key, key) },
          {
            id: "copy-link",
            group,
            label: "Copy issue link",
            icon: <Link2 className="size-3.5" />,
            run: () => copyText(`${window.location.origin}${pathname}?issue=${single.item_number}`, "link"),
          },
          {
            id: "copy-branch",
            group,
            label: "Copy git branch name",
            shortcut: [mod, "Shift", "."],
            keywords: "git",
            icon: <GitBranch className="size-3.5" />,
            run: () => copyText(branchName(data.prefix, single), "branch name"),
          }
        );
        if (!openIssue) {
          list.push({ id: "open", group, label: "Open issue", shortcut: ["Enter"], icon: <CircleDot className="size-3.5" />, run: () => showIssue(single) });
        }
      } else {
        list.push({ id: "clear-selection", group, label: "Clear selection", shortcut: ["Esc"], icon: <X className="size-3.5" />, run: clearSelection });
      }
      if (data.isAdmin) {
        list.push({
          id: "delete",
          group,
          label: single ? "Delete issue…" : `Delete ${targets.length} issues…`,
          shortcut: [mod, "⌫"],
          icon: <Trash2 className="size-3.5" />,
          run: () => requestDelete(targets),
        });
      }
    }

    list.push(
      { id: "create", group: "Issues", label: "Create new issue", shortcut: ["C"], icon: <SquarePen className="size-3.5" />, run: () => openCreate() },
      { id: "search", group: "Issues", label: "Search issues", shortcut: ["/"], icon: <Search className="size-3.5" />, run: focusSearch }
    );
    for (const template of data.templates) {
      list.push({
        id: `template-${template.id}`,
        group: "Issues",
        label: `Create issue from template: ${template.name}`,
        keywords: "template new",
        icon: <LayoutTemplate className="size-3.5" />,
        run: () => openCreate({ templateId: template.id }),
      });
    }
    for (const template of data.documentTemplates) {
      list.push({
        id: `document-template-${template.id}`,
        group: "Planning",
        label: `Create document from template: ${template.name}`,
        keywords: "template new doc spec",
        icon: <DocumentIcon />,
        run: () => void applyTemplate({ kind: "document", template }),
      });
    }
    for (const template of data.projectTemplates) {
      list.push({
        id: `project-template-${template.id}`,
        group: "Planning",
        label: `Create project from template: ${template.name}`,
        keywords: "template new launch",
        icon: <ProjectIcon />,
        run: () => setPlanningDraft({ kind: "project", templateId: template.id }),
      });
    }
    if (inList && visible.length > 0) {
      list.push({ id: "select-all", group: "Issues", label: "Select all issues", shortcut: [mod, "A"], icon: <SquareCheck className="size-3.5" />, run: selectAll });
    }

    list.push(
      { id: "create-project", group: "Planning", label: "Create project", icon: <ProjectIcon />, run: () => setPlanningDraft({ kind: "project", initiativeId: openInitiative?.id }) },
      { id: "create-initiative", group: "Planning", label: "Create initiative", keywords: "goal", icon: <InitiativeIcon />, run: () => setPlanningDraft({ kind: "initiative" }) },
      { id: "create-document", group: "Planning", label: "Create document", keywords: "doc spec plan note", icon: <DocumentIcon />, run: () => void createDocumentHere() },
      { id: "go-projects", group: "Planning", label: "Go to Projects", shortcut: ["G", "P"], icon: <ProjectIcon />, run: nav.openProjects },
      { id: "go-initiatives", group: "Planning", label: "Go to Initiatives", shortcut: ["G", "T"], icon: <InitiativeIcon />, run: nav.openInitiatives },
      { id: "go-documents", group: "Planning", label: "Go to Documents", shortcut: ["G", "D"], icon: <DocumentIcon />, run: nav.openDocuments }
    );
    for (const project of data.projects) {
      list.push({ id: `project-${project.id}`, group: "Planning", label: `Open project: ${project.name}`, icon: <ProjectIcon />, run: () => nav.openProject(project.id) });
    }
    for (const initiative of data.initiatives) {
      list.push({ id: `initiative-${initiative.id}`, group: "Planning", label: `Open initiative: ${initiative.name}`, icon: <InitiativeIcon />, run: () => nav.openInitiative(initiative.id) });
    }
    for (const doc of data.documents) {
      list.push({ id: `document-${doc.id}`, group: "Planning", label: `Open document: ${doc.title}`, icon: <DocumentIcon />, run: () => nav.openDocument(doc.id) });
    }

    list.push(
      { id: "go-inbox", group: "Navigation", label: "Go to Inbox", shortcut: ["G", "N"], keywords: "notifications", icon: <Inbox className="size-3.5" />, run: goInbox },
      { id: "go-mine", group: "Navigation", label: "Go to My issues", shortcut: ["G", "M"], icon: <UserRound className="size-3.5" />, run: () => goScope("mine") },
      { id: "go-all", group: "Navigation", label: "Go to All issues", shortcut: ["G", "I"], icon: <CircleDot className="size-3.5" />, run: () => goScope("all") },
      { id: "go-archive", group: "Navigation", label: "Go to Archive", keywords: "archived", icon: <Archive className="size-3.5" />, run: goArchive }
    );
    for (const saved of savedViews) {
      list.push({ id: `view-${saved.id}`, group: "Navigation", label: `Open view: ${saved.name}`, icon: <Layers className="size-3.5" />, run: () => openSavedView(saved) });
    }

    list.push(
      {
        id: "layout",
        group: "View",
        label: board ? "Switch to list layout" : "Switch to board layout",
        shortcut: [mod, "B"],
        icon: board ? <Rows3 className="size-3.5" /> : <Columns3 className="size-3.5" />,
        run: toggleLayout,
      },
      { id: "save-view", group: "View", label: "Save current view as…", icon: <Save className="size-3.5" />, run: () => setViewDialog({ mode: "create" }) }
    );
    if (loadedView && edited) {
      list.push(
        { id: "update-view", group: "View", label: `Save changes to “${loadedView.name}”`, icon: <Save className="size-3.5" />, run: () => updateSavedView(loadedView) },
        { id: "reset-view", group: "View", label: `Reset “${loadedView.name}”`, icon: <RotateCcw className="size-3.5" />, run: resetSavedView }
      );
    }
    list.push(
      { id: "tab-active", group: "View", label: "Show active issues", icon: <Rows3 className="size-3.5" />, run: () => setView((v) => ({ ...v, tab: "active" })) },
      { id: "tab-all", group: "View", label: "Show all issues", icon: <Rows3 className="size-3.5" />, run: () => setView((v) => ({ ...v, tab: "all" })) },
      { id: "tab-done", group: "View", label: "Show done issues", icon: <Rows3 className="size-3.5" />, run: () => setView((v) => ({ ...v, tab: "done" })) },
      ...(["status", "priority", "assignee", "label", "project", "none"] as const)
        .filter((groupBy) => !(board && groupBy === "none"))
        .map((groupBy) => ({
          id: `group-${groupBy}`,
          group: "View",
          label: groupBy === "none" ? "Remove grouping" : `${board ? "Columns" : "Group"} by ${groupBy}`,
          icon: <LayoutGrid className="size-3.5" />,
          run: () => setView((v) => ({ ...v, groupBy })),
        })),
      ...(["manual", "priority", "due", "updated", "created"] as const).map((orderBy) => ({
        id: `order-${orderBy}`,
        group: "View",
        label: `Order by ${orderBy === "updated" ? "last updated" : orderBy === "due" ? "due date" : orderBy}`,
        icon: <Rows3 className="size-3.5" />,
        run: () => setView((v) => ({ ...v, orderBy })),
      })),
      {
        id: "toggle-sub-issues",
        group: "View",
        label: view.showSubIssues ? "Hide sub-issues" : "Show sub-issues",
        icon: <ListTree className="size-3.5" />,
        run: () => setView((v) => ({ ...v, showSubIssues: !v.showSubIssues })),
      },
      { id: "clear-filters", group: "View", label: "Clear filters", icon: <ListFilter className="size-3.5" />, run: () => setView((v) => ({ ...v, filters: EMPTY_FILTERS })) }
    );

    for (const ws of data.workspaces) {
      if (ws.id === data.workspace.id) continue;
      list.push({ id: `ws-${ws.id}`, group: "Workspace", label: `Switch to ${ws.name}`, icon: <LayoutGrid className="size-3.5" />, run: () => router.push(`/workspaces/${ws.id}`) });
    }
    list.push(
      { id: "members", group: "Workspace", label: data.isAdmin ? "Manage members" : "Members", keywords: "team people", icon: <Users className="size-3.5" />, run: () => setSettings("members") },
      { id: "templates", group: "Workspace", label: "Manage templates", keywords: "issue document project", icon: <LayoutTemplate className="size-3.5" />, run: () => setSettings("templates") }
    );
    if (data.isAdmin) {
      list.push(
        { id: "labels", group: "Workspace", label: "Manage labels", icon: <Tag className="size-3.5" />, run: () => setSettings("labels") },
        { id: "statuses", group: "Workspace", label: "Manage statuses", icon: <Workflow className="size-3.5" />, run: () => setSettings("statuses") },
        { id: "components", group: "Workspace", label: "Manage components", icon: <Boxes className="size-3.5" />, run: () => setSettings("components") },
        { id: "companies", group: "Workspace", label: "Manage companies", icon: <Building2 className="size-3.5" />, run: () => setSettings("companies") },
        { id: "github", group: "Workspace", label: "Connect GitHub", icon: <GitPullRequest className="size-3.5" />, run: () => setSettings("github") },
        { id: "invite", group: "Workspace", label: "Invite people", icon: <UserPlus className="size-3.5" />, run: () => setSettings("invite") }
      );
    }
    list.push(
      { id: "all-workspaces", group: "Workspace", label: "All workspaces", icon: <LayoutGrid className="size-3.5" />, run: () => router.push("/workspaces?all") },
      { id: "shortcuts", group: "Help", label: "Keyboard shortcuts", shortcut: ["?"], icon: <Keyboard className="size-3.5" />, run: () => setShortcutsOpen(true) },
      { id: "settings-general", group: "Account", label: "General settings", keywords: "personal theme appearance light dark system", icon: <Palette className="size-3.5" />, run: () => goSettings("general") },
      { id: "settings-notifications", group: "Account", label: "Notification settings", keywords: "preferences inbox mute personal", icon: <Bell className="size-3.5" />, run: () => goSettings("notifications") },
      { id: "settings-api", group: "Account", label: "API tokens & agents", keywords: "settings mcp cli command line token key connect", icon: <Bot className="size-3.5" />, run: () => goSettings("api") },
      { id: "logout", group: "Account", label: "Log out", icon: <LogOut className="size-3.5" />, run: () => void logout() }
    );
    return list;
  }, [
    targets,
    openIssue,
    inList,
    visible.length,
    data,
    mod,
    pathname,
    router,
    board,
    savedViews,
    loadedView,
    edited,
    openCreate,
    createSubIssue,
    applyUpdates,
    view.showSubIssues,
    setView,
    showIssue,
    toggleAssignMe,
    copyText,
    logout,
    focusSearch,
    clearSelection,
    selectAll,
    requestDelete,
    goScope,
    goInbox,
    goSettings,
    goArchive,
    openSavedView,
    toggleLayout,
    updateSavedView,
    resetSavedView,
    addRelation,
    toggleArchive,
    openPage,
    pageSubscribed,
    togglePageSubscribed,
    toggleSubscribed,
    toggleFavorite,
    nav,
    openInitiative,
    createDocumentHere,
    applyTemplate,
  ]);

  const toggleGroup = useCallback(
    (groupId: string) =>
      setView((v) => ({
        ...v,
        collapsed: v.collapsed.includes(groupId) ? v.collapsed.filter((id) => id !== groupId) : [...v.collapsed, groupId],
      })),
    [setView]
  );

  const archive = view.tab === "archived";
  const title = archive && !loadedView ? "Archive" : view.scope === "mine" ? "My issues" : "Issues";
  const narrowed = !!query || activeFilterCount(view.filters) > 0;
  const showEmpty = issueCount === 0 && (!board || narrowed || groups.length === 0);
  const sidebarPlanning = planningPage
    ? ({ project: "projects", initiative: "initiatives", document: "documents" } as const)[planningPage.kind as "project"] ??
      (planningPage.kind as "projects" | "initiatives" | "documents")
    : null;
  const sidebarPage: SidebarPage | null = inboxOpen ? "inbox" : settingsTab ? "settings" : sidebarPlanning ? sidebarPlanning : loadedView ? null : archive ? "archive" : view.scope;

  const issueView = (issue: Item, inInbox: boolean) => (
    <IssueView
      key={issue.id}
      issue={issue}
      position={!inInbox && openIndex !== -1 ? { index: openIndex, total: visible.length } : null}
      onClose={closeIssue}
      onStep={stepIssue}
      onDelete={() => requestDelete([issue])}
      onOpenIssue={(other) => showIssue(other)}
      onOpenProject={nav.openProject}
      onOpenInitiative={nav.openInitiative}
      onCreateSubIssue={() => createSubIssue(issue)}
      onToggleArchive={() => toggleArchive([issue])}
      closeLabel={inInbox ? "Back to inbox" : planningName ? `Back to ${planningName}` : undefined}
      backTo={inInbox ? undefined : planningName ?? undefined}
    />
  );

  const notFound = (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <p className="text-[14px] font-medium text-fg-strong">Issue not found</p>
      <p className="text-fg-muted">It may have been deleted, or the link is wrong.</p>
      <button type="button" className={headerButtonClass} onClick={closeIssue}>
        {inboxOpen ? "Back to inbox" : planningName ? `Back to ${planningName}` : "Back to issues"}
      </button>
    </div>
  );

  const planningView = () => {
    if (!shownPage) return null;
    switch (shownPage.kind) {
      case "projects":
        return <ProjectsPage nav={nav} onCreate={() => setPlanningDraft({ kind: "project" })} />;
      case "initiatives":
        return <InitiativesPage nav={nav} onCreate={() => setPlanningDraft({ kind: "initiative" })} />;
      case "documents":
        return <DocumentsPage nav={nav} />;
      case "project":
        if (openProject) {
          return (
            <ProjectPage
              key={openProject.id}
              project={openProject}
              nav={nav}
              onCreateIssue={() => openCreate()}
              onOpenAsView={() => openProjectView(openProject.id)}
            />
          );
        }
        break;
      case "initiative":
        if (openInitiative) {
          return (
            <InitiativePage
              key={openInitiative.id}
              initiative={openInitiative}
              nav={nav}
              onCreateProject={() => setPlanningDraft({ kind: "project", initiativeId: openInitiative.id })}
            />
          );
        }
        break;
      case "document":
        if (openDocument) {
          return <DocumentPage key={openDocument.id} document={openDocument} isNew={newDocumentId === openDocument.id} nav={nav} />;
        }
    }
    const noun = shownPage.kind;
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <p className="text-[14px] font-medium text-fg-strong">{noun[0].toUpperCase() + noun.slice(1)} not found</p>
        <p className="text-fg-muted">It may have been deleted, or the link is wrong.</p>
        <button type="button" className={headerButtonClass} onClick={goUp}>
          Back to {noun}s
        </button>
      </div>
    );
  };

  return (
    <div className="flex h-dvh overflow-hidden bg-app text-[13px] text-fg">
      <TrackerSidebar
        active={sidebarPage}
        onScope={goScope}
        onInbox={goInbox}
        onArchive={goArchive}
        onProjects={nav.openProjects}
        onInitiatives={nav.openInitiatives}
        onDocuments={nav.openDocuments}
        onOpenIssue={showIssueInList}
        savedViews={savedViews}
        activeViewId={loadedView?.id ?? null}
        onOpenView={openSavedView}
        onNewView={() => setViewDialog({ mode: "create" })}
        onRenameView={(saved) => setViewDialog({ mode: "rename", view: saved })}
        onUpdateView={updateSavedView}
        onDeleteView={deleteSavedView}
        counts={counts}
        onCreate={() => openCreate()}
        onSearch={() => setPaletteState({ open: true, page: null })}
        onShortcuts={() => setShortcutsOpen(true)}
        onSettings={setSettings}
        onUserSettings={() => goSettings()}
        mobileOpen={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden border-line bg-panel md:my-2 md:mr-2 md:rounded-lg md:border">
        {inboxOpen && (
          <div className="flex min-h-0 flex-1">
            <InboxView
              entries={inboxEntries}
              filter={inboxFilter}
              onFilterChange={setInboxFilter}
              selectedKey={openInboxKey}
              onOpen={(entry) => openInboxEntry(entry, openInboxKey ? "replace" : "push")}
              onOpenSidebar={() => setSidebarOpen(true)}
              className={cn("w-full shrink-0 border-line lg:w-[380px] lg:border-r", (issueParam || inboxPage) && "hidden lg:flex")}
            />
            <div className={cn("min-w-0 flex-1 flex-col", issueParam || inboxPage ? "flex" : "hidden lg:flex")}>
              {openIssue ? (
                issueView(openIssue, true)
              ) : issueParam ? (
                notFound
              ) : inboxPage ? (
                <>
                  {/* The list is hidden here on narrow screens. */}
                  <button
                    type="button"
                    onClick={closeIssue}
                    className="flex h-9 shrink-0 items-center border-b border-line px-4 text-left text-[13px] text-fg-muted hover:text-fg lg:hidden"
                  >
                    ‹ Back to inbox
                  </button>
                  {planningView()}
                </>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
                  <Inbox className="size-8 text-fg-subtle" strokeWidth={1.5} />
                  <p className="text-fg-muted">
                    {data.unreadCount > 0 ? `${data.unreadCount} unread` : "You're all caught up"}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {!inboxOpen && issueParam && (openIssue ? issueView(openIssue, false) : notFound)}

        {planningPage && !issueParam && planningView()}

        {settingsTab && <SettingsPage tab={settingsTab} onTab={goSettings} onOpenSidebar={() => setSidebarOpen(true)} />}

        <div className={!inList ? "hidden" : "relative flex min-h-0 flex-1 flex-col"}>
          <ViewHeader
            title={title}
            view={view}
            setView={setView}
            query={query}
            setQuery={setQuery}
            issueCount={issueCount}
            onOpenSidebar={() => setSidebarOpen(true)}
            savedView={loadedView}
            edited={edited}
            onSaveView={() => setViewDialog({ mode: "create" })}
            onUpdateSavedView={() => loadedView && updateSavedView(loadedView)}
            onResetSavedView={resetSavedView}
          />
          {showEmpty ? (
            <EmptyState
              archive={archive && !narrowed}
              filtered={narrowed || view.scope === "mine" || view.tab !== "all"}
              onCreate={() => openCreate()}
              onReset={() => {
                setQuery("");
                setView((v) => ({ ...v, filters: EMPTY_FILTERS, tab: "all", scope: "all" }));
              }}
            />
          ) : board ? (
            <IssueBoard
              groups={groups}
              view={view}
              interaction={interaction}
              scrollTarget={inList ? scrollTarget : null}
              onToggleGroup={toggleGroup}
              onCreateInGroup={createInGroup}
            />
          ) : (
            <IssueList
              groups={groups}
              view={view}
              interaction={interaction}
              scrollTarget={inList ? scrollTarget : null}
              onToggleGroup={toggleGroup}
              onCreateInGroup={createInGroup}
            />
          )}
          {selectionActive && (
            <BulkBar
              count={selectedIssues.length}
              canDelete={data.isAdmin}
              onClear={clearSelection}
              onPick={(kind, anchor) => openProperty(kind, selectedIssues, anchor)}
              onDelete={() => requestDelete(selectedIssues)}
            />
          )}
        </div>
      </div>

      <CreateIssueDialog
        open={createState.open}
        onOpenChange={(open) => setCreateState((s) => ({ ...s, open }))}
        preset={createState.preset}
        onCreated={(issue) => focusIssue(issue.id)}
        onView={(issue) => showIssue(issue)}
      />
      <CreatePlanningDialog
        draft={planningDraft}
        onClose={() => setPlanningDraft(null)}
        onCreated={(kind, id) => goPlanning({ kind, id })}
      />
      <CommandMenu
        open={paletteState.open}
        onOpenChange={(open) => setPaletteState((s) => ({ ...s, open }))}
        commands={commands}
        contextIssues={targets}
        initialPage={paletteState.page}
        onOpenIssue={(issue) => showIssue(issue)}
      />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <DeleteIssuesDialog
        open={!!deleteTargets}
        onOpenChange={(open) => !open && setDeleteTargets(null)}
        label={deleteTargets?.length === 1 ? issueKey(data.prefix, deleteTargets[0]) : ""}
        count={deleteTargets?.length ?? 0}
        onConfirm={confirmDelete}
      />
      <SaveViewDialog
        open={!!viewDialog}
        onOpenChange={(open) => !open && setViewDialog(null)}
        title={viewDialog?.mode === "rename" ? "Rename view" : "Save view"}
        initialName={viewDialog?.mode === "rename" ? viewDialog.view.name : suggestedViewName}
        submitLabel={viewDialog?.mode === "rename" ? "Rename" : "Save view"}
        onSubmit={(name) => {
          if (viewDialog?.mode === "rename") renameSavedView(viewDialog.view, name);
          else saveViewAs(name);
        }}
      />

      <ManageCategoriesDialog
        open={settings === "labels"}
        onOpenChange={(open) => !open && setSettings(null)}
        workspaceId={data.workspace.id}
        categories={data.categories}
        onChanged={actions.refetchCategories}
      />
      <ManageComponentsDialog
        open={settings === "components"}
        onOpenChange={(open) => !open && setSettings(null)}
        workspaceId={data.workspace.id}
        components={data.components}
        onChanged={actions.refetchComponents}
      />
      <ManageCompaniesDialog
        open={settings === "companies"}
        onOpenChange={(open) => !open && setSettings(null)}
        workspaceId={data.workspace.id}
        companies={data.companies}
        onChanged={() => {
          void actions.refetchCompanies();
          void actions.refetchCompanyDomains();
          void actions.refetchItems();
        }}
      />
      <ManageStatusesDialog
        open={settings === "statuses"}
        onOpenChange={(open) => !open && setSettings(null)}
        workspaceId={data.workspace.id}
        statuses={data.statuses}
        onChanged={actions.refetchStatuses}
      />
      <MembersDialog
        open={settings === "members" || settings === "invite"}
        inviting={settings === "invite"}
        onOpenChange={(open) => !open && setSettings(null)}
      />
      <GithubSettingsDialog open={settings === "github"} onOpenChange={(open) => !open && setSettings(null)} />
      <TemplatesDialog
        open={settings === "templates"}
        onOpenChange={(open) => !open && setSettings(null)}
        onUseTemplate={(use) => void applyTemplate(use)}
      />
    </div>
  );
}

function EmptyState({
  archive,
  filtered,
  onCreate,
  onReset,
}: {
  archive: boolean;
  filtered: boolean;
  onCreate: () => void;
  onReset: () => void;
}) {
  if (archive) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <div className="flex size-12 items-center justify-center rounded-xl border border-line-strong bg-fg-strong/[0.02]">
          <Archive className="size-5 text-fg-subtle" />
        </div>
        <p className="text-[14px] font-medium text-fg-strong">No archived issues</p>
        <p className="max-w-sm text-fg-muted">
          Archive issues you want out of the way without deleting them. Use the ··· menu on an issue or the command menu.
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <div className="flex size-12 items-center justify-center rounded-xl border border-line-strong bg-fg-strong/[0.02]">
        <CircleDot className="size-5 text-fg-subtle" />
      </div>
      <p className="text-[14px] font-medium text-fg-strong">{filtered ? "No matching issues" : "No issues yet"}</p>
      <p className="max-w-sm text-fg-muted">
        {filtered ? "Try a different view or clear your filters." : "Create the first issue to start tracking work."}
      </p>
      <div className="flex gap-2">
        {filtered && (
          <button type="button" className={headerButtonClass} onClick={onReset}>
            Show all issues
          </button>
        )}
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex h-7 items-center gap-1.5 rounded-md bg-brand px-2.5 text-[12.5px] font-medium text-white hover:bg-brand-hover"
        >
          <SquarePen className="size-3.5" /> New issue
        </button>
      </div>
    </div>
  );
}
