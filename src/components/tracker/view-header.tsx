"use client";

import { useState, type ReactNode } from "react";
import { Popover } from "@base-ui/react/popover";
import { CalendarDays, ChevronLeft, Columns3, ListFilter, Menu, Rows3, Save, Search, SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DEFAULT_VIEW,
  DUE_FILTERS,
  EMPTY_FILTERS,
  NONE,
  activeFilterCount,
  type DisplayProp,
  type GroupBy,
  type OrderBy,
  type SavedView,
  type ViewFilters,
  type ViewState,
  type ViewTab,
} from "@/lib/tracker";
import { Kbd, PriorityIcon, StatusIcon } from "./icons";
import { PickerPanel, type PickerOption } from "./picker";
import { ProjectIcon } from "./planning-icons";
import { propertyOptions } from "./properties";
import { useTracker, type TrackerData } from "./tracker-provider";
import { useModKey } from "./use-mod-key";

type FilterKey = keyof ViewFilters;

const FILTER_KINDS: { key: FilterKey; label: string; options: (data: TrackerData) => PickerOption[] }[] = [
  { key: "status", label: "Status", options: (data) => propertyOptions("status", data) },
  { key: "priority", label: "Priority", options: (data) => propertyOptions("priority", data) },
  { key: "assignee", label: "Assignee", options: (data) => propertyOptions("assignee", data) },
  { key: "label", label: "Label", options: (data) => propertyOptions("label", data) },
  { key: "component", label: "Component", options: (data) => propertyOptions("component", data) },
  { key: "project", label: "Project", options: (data) => propertyOptions("project", data) },
  { key: "owner", label: "Owner", options: (data) => propertyOptions("owner", data) },
  {
    key: "due",
    label: "Due date",
    options: () =>
      DUE_FILTERS.map((f) => ({ value: f.value, label: f.label, icon: <CalendarDays className="size-3.5 text-fg-muted" /> })),
  },
];

const TABS: { value: ViewTab; label: string }[] = [
  { value: "all", label: "All issues" },
  { value: "active", label: "Active" },
  { value: "done", label: "Done" },
];

const popupClass =
  "rounded-lg border border-line-strong bg-overlay text-[13px] text-fg shadow-[0_12px_40px_rgba(0,0,0,0.5)] outline-none origin-(--transform-origin) data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95";

export const headerButtonClass =
  "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-line-strong px-2 text-[12.5px] font-medium text-fg-muted outline-none hover:bg-fg-strong/[0.04] hover:text-fg focus-visible:ring-1 focus-visible:ring-brand data-popup-open:bg-fg-strong/[0.06] data-popup-open:text-fg";

function filterValues(filters: ViewFilters, key: FilterKey): string[] {
  return key === "priority" ? filters.priority.map(String) : (filters[key] as string[]);
}

function toggleFilter(filters: ViewFilters, key: FilterKey, value: string): ViewFilters {
  if (key === "priority") {
    const number = Number(value);
    const list = filters.priority.includes(number)
      ? filters.priority.filter((v) => v !== number)
      : [...filters.priority, number];
    return { ...filters, priority: list };
  }
  const current = filters[key] as string[];
  const list = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  return { ...filters, [key]: list };
}

/** Focuses whichever issue search input is currently visible. */
export function focusIssueSearch() {
  const inputs = Array.from(document.querySelectorAll<HTMLInputElement>("[data-issue-search]"));
  const input = inputs.find((el) => el.offsetParent !== null);
  input?.focus();
  input?.select();
}

interface ViewHeaderProps {
  title: string;
  view: ViewState;
  setView: (update: (view: ViewState) => ViewState) => void;
  query: string;
  setQuery: (query: string) => void;
  issueCount: number;
  onOpenSidebar: () => void;
  /** Saved view the current state was loaded from. */
  savedView: SavedView | null;
  edited: boolean;
  onSaveView: () => void;
  onUpdateSavedView: () => void;
  onResetSavedView: () => void;
}

export function ViewHeader({
  title,
  view,
  setView,
  query,
  setQuery,
  issueCount,
  onOpenSidebar,
  savedView,
  edited,
  onSaveView,
  onUpdateSavedView,
  onResetSavedView,
}: ViewHeaderProps) {
  const [mobileSearch, setMobileSearch] = useState(false);
  const filterCount = activeFilterCount(view.filters);

  const searchInput = (className?: string) => (
    <label
      className={cn(
        "flex h-7 items-center gap-1.5 rounded-md border border-line-strong px-2 text-fg-muted focus-within:border-brand/60 focus-within:text-fg",
        className
      )}
    >
      <Search className="size-3.5 shrink-0" />
      <input
        data-issue-search
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setQuery("");
            event.currentTarget.blur();
          }
          if (event.key === "Enter" || event.key === "ArrowDown") event.currentTarget.blur();
        }}
        placeholder="Search issues"
        className="h-full min-w-0 flex-1 bg-transparent text-[12.5px] text-fg-strong outline-none placeholder:text-fg-subtle"
      />
      {query ? (
        <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="text-fg-subtle hover:text-fg">
          <X className="size-3.5" />
        </button>
      ) : (
        <Kbd className="h-4 min-w-4 text-[10px]">/</Kbd>
      )}
    </label>
  );

  return (
    <div className="shrink-0 border-b border-line">
      <div className="flex h-11 items-center gap-2 px-2 sm:px-4">
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label="Open sidebar"
          className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg md:hidden"
        >
          <Menu className="size-4" />
        </button>
        <h1 className="hidden max-w-56 shrink-0 truncate text-[13px] font-medium text-fg-strong sm:block">
          {savedView?.name ?? title}
        </h1>
        {savedView && edited && (
          <div className="hidden shrink-0 items-center gap-1 sm:flex">
            <span className="rounded bg-fg-strong/[0.06] px-1.5 py-0.5 text-[11px] text-fg-muted">Edited</span>
            <button
              type="button"
              onClick={onUpdateSavedView}
              className="h-6 rounded-md bg-brand px-2 text-[12px] font-medium text-white hover:bg-brand-hover"
            >
              Save
            </button>
            <button
              type="button"
              onClick={onResetSavedView}
              className="h-6 rounded-md px-2 text-[12px] text-fg-subtle hover:bg-fg-strong/[0.04] hover:text-fg"
            >
              Reset
            </button>
          </div>
        )}
        <nav className="flex min-w-0 items-center gap-1 sm:ml-2" aria-label="Views">
          {/* The archive is opened from the sidebar, so its tab only shows while it's open. */}
          {(view.tab === "archived" ? [...TABS, { value: "archived" as const, label: "Archived" }] : TABS).map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setView((v) => ({ ...v, tab: tab.value }))}
              className={cn(
                "h-7 shrink-0 rounded-md border px-2.5 text-[12.5px] font-medium",
                view.tab === tab.value
                  ? "border-line-strong bg-fg-strong/[0.06] text-fg-strong"
                  : "border-transparent text-fg-muted hover:bg-fg-strong/[0.04] hover:text-fg"
              )}
            >
              {tab.value === "all" ? (
                <>
                  <span className="sm:hidden">All</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </>
              ) : (
                tab.label
              )}
            </button>
          ))}
        </nav>
        <span className="hidden text-[12px] text-fg-subtle tabular-nums lg:inline">{issueCount}</span>
        <div className="flex-1" />
        {searchInput("hidden w-52 md:flex")}
        <button
          type="button"
          aria-label="Search"
          onClick={() => setMobileSearch((open) => !open)}
          className={cn(headerButtonClass, "w-7 justify-center px-0 md:hidden")}
        >
          <Search className="size-3.5" />
        </button>
        <FilterMenu view={view} setView={setView} filterCount={filterCount} />
        <DisplayMenu view={view} setView={setView} />
      </div>
      {mobileSearch && <div className="px-2 pb-2 md:hidden">{searchInput("w-full")}</div>}
      {filterCount > 0 && <FilterBar view={view} setView={setView} onSaveView={savedView ? null : onSaveView} />}
    </div>
  );
}

function FilterMenu({
  view,
  setView,
  filterCount,
}: {
  view: ViewState;
  setView: ViewHeaderProps["setView"];
  filterCount: number;
}) {
  const data = useTracker();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<FilterKey | null>(null);

  const rootOptions: PickerOption[] = FILTER_KINDS.map((f) => ({
    value: f.key,
    label: f.label,
    icon: <FilterKindIcon kind={f.key} />,
  }));

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setStep(null);
      }}
    >
      <Popover.Trigger className={cn(headerButtonClass, filterCount > 0 && "text-fg")} aria-label="Filter">
        <ListFilter className="size-3.5" />
        <span className="hidden sm:inline">Filter</span>
        {filterCount > 0 && (
          <span className="rounded bg-brand/25 px-1 text-[11px] text-fg-strong tabular-nums">{filterCount}</span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={8} className="z-[60]">
          <Popover.Popup data-tracker-overlay className={cn(popupClass, "w-[260px] overflow-hidden")}>
            {step === null ? (
              <PickerPanel
                key="root"
                placeholder="Filter by…"
                options={rootOptions}
                selected={[]}
                onSelect={(value) => setStep(value as FilterKey)}
              />
            ) : (
              <div>
                <button
                  type="button"
                  onClick={() => setStep(null)}
                  className="flex h-8 w-full items-center gap-1 border-b border-line-strong px-2 text-[12px] text-fg-muted hover:text-fg"
                >
                  <ChevronLeft className="size-3.5" />
                  {FILTER_KINDS.find((f) => f.key === step)?.label}
                </button>
                <PickerPanel
                  key={step}
                  multiple
                  placeholder="Search…"
                  options={FILTER_KINDS.find((f) => f.key === step)!.options(data)}
                  selected={filterValues(view.filters, step)}
                  onSelect={(value) => setView((v) => ({ ...v, filters: toggleFilter(v.filters, step, value) }))}
                />
              </div>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function FilterKindIcon({ kind }: { kind: FilterKey }) {
  switch (kind) {
    case "status":
      return <StatusIcon name="In progress" />;
    case "priority":
      return <PriorityIcon value={2} />;
    case "due":
      return <CalendarDays className="size-3.5 text-fg-muted" />;
    case "project":
      return <ProjectIcon className="text-fg-muted" />;
    default:
      return <span className="size-1.5 rounded-full bg-fg-subtle" />;
  }
}

function FilterBar({
  view,
  setView,
  onSaveView,
}: {
  view: ViewState;
  setView: ViewHeaderProps["setView"];
  onSaveView: (() => void) | null;
}) {
  const data = useTracker();
  const active = FILTER_KINDS.filter((f) => filterValues(view.filters, f.key).length > 0);

  return (
    <div className="flex flex-wrap items-center gap-1.5 px-2 pb-2 sm:px-4">
      {active.map((filter) => {
        const options = filter.options(data);
        const values = filterValues(view.filters, filter.key);
        const names = values.map((v) => options.find((o) => o.value === v)?.label ?? (v === NONE ? "None" : v));
        const summary = names.length <= 2 ? names.join(", ") : `${names.length} ${filter.label.toLowerCase()}s`;
        return (
          <div key={filter.key} className="flex h-6 items-center overflow-hidden rounded-md border border-line-strong text-[12px]">
            <span className="px-2 text-fg-muted">{filter.label}</span>
            <span className="border-l border-line-strong px-2 text-fg-subtle">{values.length > 1 ? "is any of" : "is"}</span>
            <Popover.Root>
              <Popover.Trigger className="h-full max-w-48 truncate border-l border-line-strong px-2 text-fg hover:bg-fg-strong/[0.05]">
                {summary}
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Positioner side="bottom" align="start" sideOffset={4} collisionPadding={8} className="z-[60]">
                  <Popover.Popup data-tracker-overlay className={cn(popupClass, "w-[240px] overflow-hidden")}>
                    <PickerPanel
                      multiple
                      placeholder="Search…"
                      options={options}
                      selected={values}
                      onSelect={(value) => setView((v) => ({ ...v, filters: toggleFilter(v.filters, filter.key, value) }))}
                    />
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
            <button
              type="button"
              aria-label={`Remove ${filter.label} filter`}
              onClick={() => setView((v) => ({ ...v, filters: { ...v.filters, [filter.key]: [] } }))}
              className="flex h-full items-center border-l border-line-strong px-1.5 text-fg-subtle hover:bg-fg-strong/[0.05] hover:text-fg"
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => setView((v) => ({ ...v, filters: EMPTY_FILTERS }))}
        className="h-6 rounded-md px-2 text-[12px] text-fg-subtle hover:bg-fg-strong/[0.04] hover:text-fg"
      >
        Clear
      </button>
      {onSaveView && (
        <button
          type="button"
          onClick={onSaveView}
          className="ml-auto inline-flex h-6 items-center gap-1 rounded-md border border-line-strong px-2 text-[12px] text-fg-muted hover:bg-fg-strong/[0.04] hover:text-fg"
        >
          <Save className="size-3" /> Save view
        </button>
      )}
    </div>
  );
}

const GROUP_OPTIONS: { value: GroupBy; label: string }[] = [
  { value: "status", label: "Status" },
  { value: "priority", label: "Priority" },
  { value: "assignee", label: "Assignee" },
  { value: "label", label: "Label" },
  { value: "project", label: "Project" },
  { value: "none", label: "No grouping" },
];

const ORDER_OPTIONS: { value: OrderBy; label: string }[] = [
  { value: "manual", label: "Manual" },
  { value: "priority", label: "Priority" },
  { value: "due", label: "Due date" },
  { value: "updated", label: "Last updated" },
  { value: "created", label: "Created" },
];

const DISPLAY_PROPS: { value: DisplayProp; label: string }[] = [
  { value: "id", label: "ID" },
  { value: "priority", label: "Priority" },
  { value: "label", label: "Label" },
  { value: "component", label: "Component" },
  { value: "project", label: "Project" },
  { value: "owner", label: "Owner" },
  { value: "due", label: "Due date" },
  { value: "subIssues", label: "Sub-issues" },
  { value: "relations", label: "Relations" },
  { value: "pullRequests", label: "Pull requests" },
  { value: "created", label: "Created" },
  { value: "updated", label: "Updated" },
  { value: "assignee", label: "Assignee" },
];

function DisplayRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex h-9 items-center justify-between gap-3 px-3">
      <span className="text-fg-muted">{label}</span>
      {children}
    </div>
  );
}

function MiniSelect<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
      className="h-7 w-36 rounded-md border border-line-strong bg-panel px-2 text-[12.5px] text-fg outline-none focus:border-brand/60"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={onChange}
      className={cn("relative h-4 w-7 rounded-full transition-colors", checked ? "bg-brand" : "bg-line-strong")}
    >
      <span
        className={cn(
          "absolute top-0.5 left-0.5 size-3 rounded-full bg-white transition-transform",
          checked && "translate-x-3"
        )}
      />
    </button>
  );
}

function LayoutButton({
  active,
  label,
  icon,
  onClick,
}: {
  active: boolean;
  label: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex h-12 flex-col items-center justify-center gap-1 rounded-md border text-[12px]",
        active
          ? "border-line-strong bg-fg-strong/[0.07] text-fg-strong"
          : "border-transparent text-fg-subtle hover:bg-fg-strong/[0.04] hover:text-fg-muted"
      )}
    >
      {icon}
      {label}
    </button>
  );
}

function DisplayMenu({ view, setView }: { view: ViewState; setView: ViewHeaderProps["setView"] }) {
  const board = view.layout === "board";
  const mod = useModKey();
  return (
    <Popover.Root>
      <Popover.Trigger className={headerButtonClass} aria-label="Display options">
        <SlidersHorizontal className="size-3.5" />
        <span className="hidden sm:inline">Display</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={8} className="z-[60]">
          <Popover.Popup data-tracker-overlay className={cn(popupClass, "w-[300px] py-1.5")}>
            <div className="grid grid-cols-2 gap-1 px-1.5 pb-1.5">
              <LayoutButton
                active={!board}
                label="List"
                icon={<Rows3 className="size-4" />}
                onClick={() => setView((v) => ({ ...v, layout: "list" }))}
              />
              <LayoutButton
                active={board}
                label="Board"
                icon={<Columns3 className="size-4" />}
                onClick={() => setView((v) => ({ ...v, layout: "board" }))}
              />
            </div>
            <p className="flex items-center justify-end gap-1 px-3 pb-1 text-[11px] text-fg-subtle">
              Toggle <Kbd className="h-4 min-w-4 text-[10px]">{mod}</Kbd>
              <Kbd className="h-4 min-w-4 text-[10px]">B</Kbd>
            </p>
            <div className="mx-3 my-1 h-px bg-line-strong" />
            <DisplayRow label={board ? "Columns" : "Grouping"}>
              <MiniSelect
                label="Grouping"
                value={board && view.groupBy === "none" ? "status" : view.groupBy}
                options={board ? GROUP_OPTIONS.filter((o) => o.value !== "none") : GROUP_OPTIONS}
                onChange={(groupBy) => setView((v) => ({ ...v, groupBy }))}
              />
            </DisplayRow>
            <DisplayRow label="Ordering">
              <MiniSelect label="Ordering" value={view.orderBy} options={ORDER_OPTIONS} onChange={(orderBy) => setView((v) => ({ ...v, orderBy }))} />
            </DisplayRow>
            <DisplayRow label="Show sub-issues">
              <Switch
                label="Show sub-issues"
                checked={view.showSubIssues}
                onChange={() => setView((v) => ({ ...v, showSubIssues: !v.showSubIssues }))}
              />
            </DisplayRow>
            {!board && (
              <DisplayRow label="Show empty groups">
                <Switch
                  label="Show empty groups"
                  checked={view.showEmptyGroups}
                  onChange={() => setView((v) => ({ ...v, showEmptyGroups: !v.showEmptyGroups }))}
                />
              </DisplayRow>
            )}
            <div className="mx-3 my-1.5 h-px bg-line-strong" />
            <p className="px-3 pt-1 pb-2 text-[12px] text-fg-subtle">Display properties</p>
            <div className="flex flex-wrap gap-1.5 px-3 pb-2">
              {DISPLAY_PROPS.map((prop) => (
                <button
                  key={prop.value}
                  type="button"
                  aria-pressed={view.display[prop.value]}
                  onClick={() =>
                    setView((v) => ({ ...v, display: { ...v.display, [prop.value]: !v.display[prop.value] } }))
                  }
                  className={cn(
                    "h-6 rounded-md border px-2 text-[12px]",
                    view.display[prop.value]
                      ? "border-line-strong bg-fg-strong/[0.08] text-fg-strong"
                      : "border-line text-fg-subtle hover:text-fg-muted"
                  )}
                >
                  {prop.label}
                </button>
              ))}
            </div>
            <div className="mx-3 my-1.5 h-px bg-line-strong" />
            <div className="flex justify-end px-3 pb-1">
              <button
                type="button"
                onClick={() =>
                  setView((v) => ({
                    ...DEFAULT_VIEW,
                    tab: v.tab,
                    scope: v.scope,
                    layout: v.layout,
                    filters: v.filters,
                  }))
                }
                className="h-6 rounded-md px-2 text-[12px] text-fg-subtle hover:bg-fg-strong/[0.05] hover:text-fg"
              >
                Reset to default
              </button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
