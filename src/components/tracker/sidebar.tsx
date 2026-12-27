"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  Boxes,
  Building2,
  Check,
  ChevronDown,
  CircleDot,
  Columns3,
  GitPullRequest,
  Inbox,
  Keyboard,
  LayoutGrid,
  LayoutTemplate,
  LogOut,
  MoreHorizontal,
  Pencil,
  Plus,
  Rows3,
  Save,
  Search,
  Settings,
  SquarePen,
  Tag,
  Trash2,
  UserPlus,
  Users,
  UserRound,
  Workflow,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { Item } from "@/lib/types";
import { issueKey, personName, workspacePrefix, type SavedView, type ViewScope } from "@/lib/tracker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, Kbd, StatusIcon } from "./icons";
import { DocumentIcon, InitiativeIcon, ProjectIcon } from "./planning-icons";
import { useTracker, useTrackerActions } from "./tracker-provider";

export type SettingsDialog =
  | "labels"
  | "components"
  | "companies"
  | "statuses"
  | "invite"
  | "members"
  | "templates"
  | "github";

/** Sidebar entry for the page that's showing; null while a saved view is open. */
export type SidebarPage = ViewScope | "inbox" | "archive" | "projects" | "initiatives" | "documents" | "settings";

interface SidebarProps {
  active: SidebarPage | null;
  onScope: (scope: ViewScope) => void;
  onInbox: () => void;
  onArchive: () => void;
  onProjects: () => void;
  onInitiatives: () => void;
  onDocuments: () => void;
  onOpenIssue: (issue: Item) => void;
  savedViews: SavedView[];
  activeViewId: string | null;
  onOpenView: (view: SavedView) => void;
  onNewView: () => void;
  onRenameView: (view: SavedView) => void;
  onUpdateView: (view: SavedView) => void;
  onDeleteView: (view: SavedView) => void;
  counts: { mine: number; all: number };
  onCreate: () => void;
  onSearch: () => void;
  onShortcuts: () => void;
  onSettings: (dialog: SettingsDialog) => void;
  /** Opens your own settings. */
  onUserSettings: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function NavItem({
  icon,
  label,
  active,
  count,
  highlightCount,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  active?: boolean;
  count?: number;
  /** Shows the count as a badge, e.g. unread notifications. */
  highlightCount?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-7 w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] font-medium",
        active ? "bg-fg-strong/[0.07] text-fg-strong" : "text-fg-muted hover:bg-fg-strong/[0.04] hover:text-fg"
      )}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && count > 0 && (
        <span
          className={cn(
            "text-[12px] tabular-nums",
            highlightCount ? "rounded-full bg-brand px-1.5 text-[11px] leading-4 font-semibold text-white" : "text-fg-subtle"
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}

function FavoriteItem({ issue, onOpen }: { issue: Item; onOpen: () => void }) {
  const data = useTracker();
  const { toggleFavorite } = useTrackerActions();
  const key = issueKey(data.prefix, issue);
  return (
    <div className="group/fav relative">
      <button
        type="button"
        onClick={onOpen}
        title={`${key} ${issue.title}`}
        className="flex h-7 w-full items-center gap-2.5 rounded-md pr-7 pl-2 text-left text-[13px] font-medium text-fg-muted hover:bg-fg-strong/[0.04] hover:text-fg"
      >
        <StatusIcon name={issue.status} size={13} />
        <span className="min-w-0 flex-1 truncate">{issue.title}</span>
      </button>
      <button
        type="button"
        aria-label={`Remove ${key} from favourites`}
        title="Remove from favourites"
        onClick={() => void toggleFavorite(issue.id)}
        className="absolute top-1 right-1 flex size-5 items-center justify-center rounded text-fg-subtle opacity-0 group-hover/fav:opacity-100 hover:bg-fg-strong/[0.08] hover:text-fg focus-visible:opacity-100 max-md:opacity-100"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

function SavedViewItem({
  view,
  active,
  onOpen,
  onRename,
  onUpdate,
  onDelete,
}: {
  view: SavedView;
  active: boolean;
  onOpen: () => void;
  onRename: () => void;
  onUpdate: () => void;
  onDelete: () => void;
}) {
  const Icon = view.view.layout === "board" ? Columns3 : Rows3;
  return (
    <div className="group/view relative">
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "flex h-7 w-full items-center gap-2.5 rounded-md pr-8 pl-2 text-left text-[13px] font-medium",
          active ? "bg-fg-strong/[0.07] text-fg-strong" : "text-fg-muted hover:bg-fg-strong/[0.04] hover:text-fg"
        )}
      >
        <Icon className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{view.name}</span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`${view.name} options`}
          className="absolute top-1 right-1 flex size-5 items-center justify-center rounded text-fg-subtle opacity-0 group-hover/view:opacity-100 hover:bg-fg-strong/[0.08] hover:text-fg focus-visible:opacity-100 data-popup-open:opacity-100 max-md:opacity-100"
        >
          <MoreHorizontal className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52 bg-overlay ring-line-strong">
          <DropdownMenuItem onClick={onRename} className="gap-2 text-[13px]">
            <Pencil className="size-3.5" /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onUpdate} className="gap-2 text-[13px]">
            <Save className="size-3.5" /> Update to current view
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={onDelete} className="gap-2 text-[13px]">
            <Trash2 className="size-3.5" /> Delete view
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function WorkspaceBadge({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-[5px] bg-gradient-to-br from-[#5e6ad2] to-[#8b5cf6] font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.45 }}
      aria-hidden
    >
      {workspacePrefix(name).slice(0, 2)}
    </span>
  );
}

export function TrackerSidebar({
  active,
  onScope,
  onInbox,
  onArchive,
  onProjects,
  onInitiatives,
  onDocuments,
  onOpenIssue,
  savedViews,
  activeViewId,
  onOpenView,
  onNewView,
  onRenameView,
  onUpdateView,
  onDeleteView,
  counts,
  onCreate,
  onSearch,
  onShortcuts,
  onSettings,
  onUserSettings,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const data = useTracker();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const me = data.profilesById.get(data.currentUser.id);
  const myName = me ? personName(me) : data.currentUser.email?.split("@")[0] ?? "You";
  const favorites = data.favoriteIds.map((id) => data.itemById.get(id)).filter((issue): issue is Item => !!issue);

  const logout = async () => {
    setLoggingOut(true);
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  };

  const go = (action: () => void) => () => {
    action();
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={onCloseMobile} aria-hidden />}
      <aside
        className={cn(
          "flex w-[244px] shrink-0 flex-col bg-app px-3 pt-2.5 pb-3 text-[13px]",
          "fixed inset-y-0 left-0 z-50 transition-transform duration-200 md:static md:translate-x-0",
          mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        )}
      >
        <div className="flex items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 text-left hover:bg-fg-strong/[0.04] data-popup-open:bg-fg-strong/[0.06]">
              <WorkspaceBadge name={data.workspace.name} />
              <span className="min-w-0 truncate font-semibold text-fg-strong">{data.workspace.name}</span>
              <ChevronDown className="size-3 shrink-0 text-fg-subtle" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-60 bg-overlay ring-line-strong">
              <div className="truncate px-2 pt-1.5 pb-1 text-[11.5px] text-fg-subtle">{data.currentUser.email}</div>
              {data.workspaces.map((ws) => (
                <DropdownMenuItem
                  key={ws.id}
                  onClick={() => ws.id !== data.workspace.id && router.push(`/workspaces/${ws.id}`)}
                  className="gap-2 text-[13px]"
                >
                  <WorkspaceBadge name={ws.name} size={18} />
                  <span className="min-w-0 flex-1 truncate">{ws.name}</span>
                  {ws.id === data.workspace.id && <Check className="size-3.5 text-fg-muted" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onClick={() => router.push("/workspaces?all")} className="gap-2 text-[13px]">
                <LayoutGrid className="size-3.5" />
                All workspaces
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={logout} disabled={loggingOut} className="gap-2 text-[13px]">
                <LogOut className="size-3.5" />
                {loggingOut ? "Logging out…" : "Log out"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            type="button"
            onClick={go(onSearch)}
            aria-label="Search and commands"
            className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
          >
            <Search className="size-4" />
          </button>
          <button
            type="button"
            onClick={go(onCreate)}
            aria-label="New issue"
            title="New issue (C)"
            className="flex size-7 items-center justify-center rounded-md border border-line-strong bg-fg-strong/[0.03] text-fg hover:bg-fg-strong/[0.07]"
          >
            <SquarePen className="size-3.5" />
          </button>
        </div>

        <div className="-mx-3 mt-3 min-h-0 flex-1 overflow-y-auto px-3 pb-2">
          <nav className="space-y-px">
            <NavItem
              icon={<Inbox className="size-3.5" />}
              label="Inbox"
              active={active === "inbox"}
              count={data.unreadCount}
              highlightCount
              onClick={go(onInbox)}
            />
            <NavItem
              icon={<UserRound className="size-3.5" />}
              label="My issues"
              active={active === "mine"}
              count={counts.mine}
              onClick={go(() => onScope("mine"))}
            />
          </nav>

          {favorites.length > 0 && (
            <>
              <p className="mt-5 mb-1 px-2 text-[12px] font-medium text-fg-subtle">Favourites</p>
              <nav className="space-y-px">
                {favorites.map((issue) => (
                  <FavoriteItem key={issue.id} issue={issue} onOpen={go(() => onOpenIssue(issue))} />
                ))}
              </nav>
            </>
          )}

          <p className="mt-5 mb-1 flex items-center gap-2 px-2 text-[12px] font-medium text-fg-subtle">
            <WorkspaceBadge name={data.workspace.name} size={14} />
            <span className="truncate">{data.workspace.name}</span>
          </p>
          <nav className="space-y-px">
            <NavItem
              icon={<CircleDot className="size-3.5" />}
              label="Issues"
              active={active === "all"}
              count={counts.all}
              onClick={go(() => onScope("all"))}
            />
            <NavItem icon={<InitiativeIcon />} label="Initiatives" active={active === "initiatives"} onClick={go(onInitiatives)} />
            <NavItem icon={<ProjectIcon />} label="Projects" active={active === "projects"} onClick={go(onProjects)} />
            <NavItem icon={<DocumentIcon />} label="Documents" active={active === "documents"} onClick={go(onDocuments)} />
            <NavItem icon={<Archive className="size-3.5" />} label="Archive" active={active === "archive"} onClick={go(onArchive)} />
            <NavItem
              icon={<LayoutTemplate className="size-3.5" />}
              label="Templates"
              onClick={go(() => onSettings("templates"))}
            />
            <NavItem icon={<Users className="size-3.5" />} label="Members" onClick={go(() => onSettings("members"))} />
          </nav>

          <div className="group/views mt-5 mb-1 flex items-center pr-1 pl-2">
            <p className="flex-1 text-[12px] font-medium text-fg-subtle">Views</p>
            <button
              type="button"
              onClick={go(onNewView)}
              aria-label="Save current view"
              title="Save current view"
              className="flex size-5 items-center justify-center rounded text-fg-subtle opacity-0 transition-opacity group-hover/views:opacity-100 hover:bg-fg-strong/[0.06] hover:text-fg focus-visible:opacity-100 max-md:opacity-100"
            >
              <Plus className="size-3.5" />
            </button>
          </div>
          <nav className="space-y-px">
            {savedViews.length === 0 && (
              <button
                type="button"
                onClick={go(onNewView)}
                className="flex h-7 w-full items-center gap-2.5 rounded-md px-2 text-left text-[12.5px] text-fg-subtle hover:bg-fg-strong/[0.04] hover:text-fg-muted"
              >
                <Plus className="size-3.5" /> Save current view
              </button>
            )}
            {savedViews.map((saved) => (
              <SavedViewItem
                key={saved.id}
                view={saved}
                active={saved.id === activeViewId}
                onOpen={go(() => onOpenView(saved))}
                onRename={() => onRenameView(saved)}
                onUpdate={() => onUpdateView(saved)}
                onDelete={() => onDeleteView(saved)}
              />
            ))}
          </nav>

          {data.isAdmin && (
            <>
              <p className="mt-5 mb-1 px-2 text-[12px] font-medium text-fg-subtle">Workspace settings</p>
              <nav className="space-y-px">
                <NavItem icon={<Tag className="size-3.5" />} label="Labels" onClick={go(() => onSettings("labels"))} />
                <NavItem icon={<Workflow className="size-3.5" />} label="Statuses" onClick={go(() => onSettings("statuses"))} />
                <NavItem icon={<Boxes className="size-3.5" />} label="Components" onClick={go(() => onSettings("components"))} />
                <NavItem icon={<Building2 className="size-3.5" />} label="Companies" onClick={go(() => onSettings("companies"))} />
                <NavItem icon={<GitPullRequest className="size-3.5" />} label="GitHub" onClick={go(() => onSettings("github"))} />
                <NavItem icon={<UserPlus className="size-3.5" />} label="Invite people" onClick={go(() => onSettings("invite"))} />
              </nav>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={go(onShortcuts)}
          className="flex h-7 w-full items-center gap-2.5 rounded-md px-2 text-left text-[12.5px] text-fg-subtle hover:bg-fg-strong/[0.04] hover:text-fg-muted"
        >
          <Keyboard className="size-3.5" />
          <span className="flex-1">Keyboard shortcuts</span>
          <Kbd>?</Kbd>
        </button>
        <button
          type="button"
          onClick={go(onUserSettings)}
          title="Your settings"
          aria-label={`${myName}, your settings`}
          aria-current={active === "settings" ? "page" : undefined}
          className={cn(
            "group/me mt-1 flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[12.5px]",
            active === "settings" ? "bg-fg-strong/[0.07] text-fg-strong" : "text-fg-muted hover:bg-fg-strong/[0.04] hover:text-fg"
          )}
        >
          <Avatar name={myName} seed={data.currentUser.id} size={18} />
          <span className="min-w-0 flex-1 truncate">{myName}</span>
          <Settings className="size-3.5 shrink-0 text-fg-subtle group-hover/me:text-fg-muted" />
        </button>
      </aside>
    </>
  );
}
