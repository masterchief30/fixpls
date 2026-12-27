"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Layers } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Item } from "@/lib/types";
import { issueKey } from "@/lib/tracker";
import { Kbd, StatusIcon } from "./icons";
import { pickerRows, type PickerOption } from "./picker";
import {
  PROPERTY_PLACEHOLDER,
  bulkMessage,
  commonValue,
  pickerSettings,
  propertyPatch,
  useApplyUpdates,
  type PropertyKind,
} from "./properties";
import { useTracker } from "./tracker-provider";

export interface Command {
  id: string;
  label: string;
  group: string;
  icon?: ReactNode;
  shortcut?: string[];
  keywords?: string;
  /** Opens a nested page that edits this property on the context issue. */
  page?: PropertyKind;
  /** Opens a nested page listing these options; choosing one calls `onSelect`. */
  choices?: { placeholder: string; options: PickerOption[]; onSelect: (value: string) => void };
  run?: () => void;
}

interface CommandMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: Command[];
  /** Issues that property commands apply to: the selection, or the focused/open issue. */
  contextIssues: Item[];
  initialPage: PropertyKind | null;
  onOpenIssue: (issue: Item) => void;
}

interface Row {
  id: string;
  group: string;
  label: string;
  icon?: ReactNode;
  detail?: string;
  shortcut?: string[];
  selected?: boolean;
  action: () => void;
}

function matches(text: string, query: string) {
  const haystack = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

export function CommandMenu(props: CommandMenuProps) {
  return (
    <DialogPrimitive.Root open={props.open} onOpenChange={props.onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Popup
          data-tracker-overlay
          className="fixed top-[12vh] left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-[640px] -translate-x-1/2 overflow-hidden rounded-xl border border-line-strong bg-overlay text-fg shadow-[0_24px_80px_rgba(0,0,0,0.6)] outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98]"
        >
          <DialogPrimitive.Title className="sr-only">Command menu</DialogPrimitive.Title>
          {props.open && <CommandMenuBody {...props} />}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function CommandMenuBody({ onOpenChange, commands, contextIssues, initialPage, onOpenIssue }: CommandMenuProps) {
  const data = useTracker();
  const applyUpdates = useApplyUpdates();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState<PropertyKind | null>(contextIssues.length ? initialPage : null);
  const [choices, setChoices] = useState<Command["choices"] | null>(null);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  const rows: Row[] = useMemo(() => {
    if (choices) {
      return pickerRows(choices.options, query).map((o) => ({
        id: o.value,
        group: "",
        label: o.label,
        icon: o.icon,
        detail: o.detail,
        action: () => {
          close();
          choices.onSelect(o.value);
        },
      }));
    }

    if (page && contextIssues.length) {
      const current = commonValue(page, contextIssues);
      const settings = pickerSettings(page, data, contextIssues);
      return pickerRows(settings.options, query, settings.suggest).map((o) => ({
          id: o.value,
          group: "",
          label: o.label,
          icon: o.icon,
          detail: o.detail,
          selected: o.value === current,
          action: () => {
            void applyUpdates(
              contextIssues.map((issue) => ({ id: issue.id, patch: propertyPatch(page, o.value) })),
              contextIssues.length > 1 ? bulkMessage(contextIssues.length) : undefined
            );
            close();
          },
        }));
    }

    const commandRows: Row[] = commands
      .filter((c) => matches(`${c.label} ${c.keywords ?? ""} ${c.group}`, query))
      .map((c) => ({
        id: c.id,
        group: c.group,
        label: c.label,
        icon: c.icon,
        shortcut: c.shortcut,
        action: () => {
          if (c.page || c.choices) {
            if (c.page) setPage(c.page);
            else setChoices(c.choices);
            setQuery("");
            setActive(0);
            inputRef.current?.focus();
            return;
          }
          close();
          c.run?.();
        },
      }));

    if (!query.trim()) return commandRows;

    const issueRows: Row[] = data.items
      .filter((item) => matches(`${issueKey(data.prefix, item)} ${item.title}`, query))
      .slice(0, 8)
      .map((item) => ({
        id: `issue-${item.id}`,
        group: "Issues",
        label: `${issueKey(data.prefix, item)}  ${item.title}`,
        icon: <StatusIcon name={item.status} />,
        action: () => {
          close();
          onOpenIssue(item);
        },
      }));
    return [...commandRows, ...issueRows];
  }, [choices, page, contextIssues, data, query, commands, applyUpdates, close, onOpenIssue]);

  const activeIndex = Math.min(active, Math.max(rows.length - 1, 0));

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((activeIndex + 1) % Math.max(rows.length, 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((activeIndex - 1 + rows.length) % Math.max(rows.length, 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      rows[activeIndex]?.action();
    } else if (event.key === "Backspace" && !query && (page || choices)) {
      event.preventDefault();
      setPage(null);
      setChoices(null);
      setActive(0);
    }
  };

  return (
    <div>
      {contextIssues.length > 0 && (
        <div className="flex items-center gap-1.5 px-4 pt-3">
          <span className="inline-flex h-6 max-w-full items-center gap-1.5 truncate rounded-md bg-fg-strong/[0.06] px-2 text-[12px] text-fg-muted">
            {contextIssues.length > 1 ? (
              <>
                <Layers className="size-3" />
                {contextIssues.length} issues
              </>
            ) : (
              <>
                <StatusIcon name={contextIssues[0].status} size={12} />
                {issueKey(data.prefix, contextIssues[0])}
                <span className="truncate text-fg-subtle">{contextIssues[0].title}</span>
              </>
            )}
          </span>
        </div>
      )}
      <input
        ref={inputRef}
        autoFocus
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        placeholder={choices ? choices.placeholder : page ? PROPERTY_PLACEHOLDER[page] : "Type a command or search issues…"}
        aria-label="Command"
        className="h-12 w-full bg-transparent px-4 text-[15px] text-fg-strong outline-none placeholder:text-fg-subtle"
      />
      <div ref={listRef} role="listbox" className="max-h-[min(60vh,420px)] overflow-y-auto border-t border-line-strong p-1.5">
        {rows.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-fg-subtle">No results</p>}
        {rows.map((row, index) => {
          const header = row.group && row.group !== rows[index - 1]?.group ? row.group : null;
          return (
            <div key={row.id}>
              {header && <p className="px-2.5 pt-2.5 pb-1 text-[11.5px] font-medium text-fg-subtle">{header}</p>}
              <div
                role="option"
                aria-selected={index === activeIndex}
                data-index={index}
                onMouseMove={() => index !== activeIndex && setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={row.action}
                className={cn(
                  "flex h-9 cursor-default items-center gap-3 rounded-md px-2.5 text-[13px] text-fg select-none",
                  index === activeIndex && "bg-fg-strong/[0.06] text-fg-strong"
                )}
              >
                <span className="flex w-4 shrink-0 items-center justify-center text-fg-muted">{row.icon}</span>
                <span className="min-w-0 flex-1 truncate">{row.label}</span>
                {row.detail && <span className="shrink-0 text-[12px] text-fg-subtle tabular-nums">{row.detail}</span>}
                {row.selected && <span className="text-[11.5px] text-fg-subtle">Current</span>}
                {row.shortcut && (
                  <span className="flex shrink-0 gap-1">
                    {row.shortcut.map((key) => (
                      <Kbd key={key}>{key}</Kbd>
                    ))}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
