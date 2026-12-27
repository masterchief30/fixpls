"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Popover } from "@base-ui/react/popover";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PickerOption {
  value: string;
  label: string;
  icon?: ReactNode;
  /** Muted text on the right, e.g. a date or an issue key. */
  detail?: string;
  keywords?: string;
  /** Single digit; defaults to the option's 1-based position for the first nine options. */
  shortcut?: string;
}

/** Options computed from the typed query (e.g. a parsed date), listed above the matches. */
export type PickerSuggest = (query: string) => PickerOption[];

const MAX_ROWS = 100;

function shortcutFor(options: PickerOption[], option: PickerOption) {
  if (option.shortcut !== undefined) return option.shortcut;
  if (options.some((o) => o.shortcut !== undefined)) return undefined;
  const index = options.indexOf(option);
  return index < 9 ? String(index + 1) : undefined;
}

export interface PickerRequest {
  anchor: HTMLElement;
  placeholder: string;
  options: PickerOption[];
  selected: string[];
  multiple?: boolean;
  suggest?: PickerSuggest;
  /** Digit keys pick options; turn off where digits are part of what people type. */
  shortcuts?: boolean;
  width?: number;
  onSelect: (value: string) => void;
}

interface PickerContextValue {
  openPicker: (request: PickerRequest) => void;
  closePicker: () => void;
}

const PickerContext = createContext<PickerContextValue | null>(null);

export function usePicker() {
  const context = useContext(PickerContext);
  if (!context) throw new Error("usePicker must be used inside <PickerProvider>");
  return context;
}

/**
 * One shared popover for every property picker in its subtree. Nest a provider inside a
 * dialog so the popover belongs to that dialog's floating tree.
 */
export function PickerProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<(PickerRequest & { id: number }) | null>(null);
  const counter = useRef(0);
  const lastClose = useRef<{ anchor: HTMLElement | null; at: number }>({ anchor: null, at: 0 });

  const openPicker = useCallback((next: PickerRequest) => {
    // A press on the same trigger closes the popover via outside-press first; don't reopen it.
    if (lastClose.current.anchor === next.anchor && Date.now() - lastClose.current.at < 300) return;
    counter.current += 1;
    setRequest({ ...next, id: counter.current });
  }, []);

  const closePicker = useCallback(() => {
    setRequest((previous) => {
      if (previous) lastClose.current = { anchor: previous.anchor, at: Date.now() };
      return null;
    });
  }, []);

  const value = useMemo(() => ({ openPicker, closePicker }), [openPicker, closePicker]);

  return (
    <PickerContext.Provider value={value}>
      {children}
      <Popover.Root open={!!request} onOpenChange={(open) => !open && closePicker()}>
        <Popover.Portal>
          <Popover.Positioner
            anchor={request?.anchor}
            side="bottom"
            align="start"
            sideOffset={4}
            collisionPadding={8}
            className="z-[60] outline-none"
          >
            <Popover.Popup
              data-tracker-overlay
              style={{ width: request?.width ?? 260 }}
              className="max-w-[calc(100vw-16px)] overflow-hidden rounded-lg border border-line-strong bg-overlay text-[13px] text-fg shadow-[0_12px_40px_rgba(0,0,0,0.5)] outline-none origin-(--transform-origin) data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95"
            >
              {request && (
                <PickerPanel
                  key={request.id}
                  placeholder={request.placeholder}
                  options={request.options}
                  selected={request.selected}
                  multiple={request.multiple}
                  suggest={request.suggest}
                  shortcuts={request.shortcuts}
                  onSelect={(optionValue) => {
                    request.onSelect(optionValue);
                    if (!request.multiple) {
                      setRequest(null);
                    } else {
                      setRequest((current) =>
                        current
                          ? {
                              ...current,
                              selected: current.selected.includes(optionValue)
                                ? current.selected.filter((v) => v !== optionValue)
                                : [...current.selected, optionValue],
                            }
                          : current
                      );
                    }
                  }}
                />
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </PickerContext.Provider>
  );
}

function matches(option: PickerOption, query: string) {
  if (!query) return true;
  const haystack = `${option.label} ${option.keywords ?? ""}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

/** Query suggestions first, then matching options, without duplicate values. */
export function pickerRows(options: PickerOption[], query: string, suggest?: PickerSuggest) {
  const suggested = query.trim() && suggest ? suggest(query) : [];
  const seen = new Set(suggested.map((o) => o.value));
  return [...suggested, ...options.filter((o) => !seen.has(o.value) && matches(o, query))].slice(0, MAX_ROWS);
}

export function PickerPanel({
  placeholder,
  options,
  selected,
  multiple,
  suggest,
  shortcuts = true,
  onSelect,
  autoFocus = true,
  className,
}: {
  placeholder: string;
  options: PickerOption[];
  selected: string[];
  multiple?: boolean;
  suggest?: PickerSuggest;
  shortcuts?: boolean;
  onSelect: (value: string) => void;
  autoFocus?: boolean;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(() => {
    const index = options.findIndex((o) => selected.includes(o.value));
    return index >= 0 && index < MAX_ROWS && !multiple ? index : 0;
  });
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => pickerRows(options, query, suggest), [options, query, suggest]);
  const activeIndex = Math.min(active, Math.max(filtered.length - 1, 0));

  useEffect(() => {
    if (!autoFocus) return;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [autoFocus]);

  useEffect(() => {
    const node = listRef.current?.children[activeIndex] as HTMLElement | undefined;
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || (event.key === "n" && event.ctrlKey)) {
      event.preventDefault();
      setActive((activeIndex + 1) % Math.max(filtered.length, 1));
    } else if (event.key === "ArrowUp" || (event.key === "p" && event.ctrlKey)) {
      event.preventDefault();
      setActive((activeIndex - 1 + filtered.length) % Math.max(filtered.length, 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = filtered[activeIndex];
      if (option) onSelect(option.value);
    } else if (shortcuts && !query && /^[0-9]$/.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const option = options.find((o) => shortcutFor(options, o) === event.key);
      if (option) {
        event.preventDefault();
        onSelect(option.value);
      }
    }
  };

  return (
    <div className={cn("flex flex-col", className)}>
      <div className="flex h-10 items-center border-b border-line-strong px-3">
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="h-full w-full bg-transparent text-[13px] text-fg-strong outline-none placeholder:text-fg-subtle"
        />
      </div>
      <div ref={listRef} role="listbox" aria-multiselectable={multiple} className="max-h-[300px] overflow-y-auto p-1">
        {filtered.length === 0 && <div className="px-2 py-2 text-fg-subtle">No results</div>}
        {filtered.map((option, index) => {
          const isSelected = selected.includes(option.value);
          const shortcut = shortcuts && !query && !multiple ? shortcutFor(options, option) : undefined;
          return (
            <div
              key={option.value}
              role="option"
              aria-selected={isSelected}
              onMouseMove={() => index !== activeIndex && setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSelect(option.value)}
              className={cn(
                "flex h-8 cursor-default items-center gap-2.5 rounded-md px-2 text-fg select-none",
                index === activeIndex && "bg-fg-strong/[0.06] text-fg-strong"
              )}
            >
              {multiple && (
                <span
                  className={cn(
                    "flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border",
                    isSelected ? "border-brand bg-brand" : "border-line-strong"
                  )}
                >
                  {isSelected && <Check className="size-2.5 text-white" strokeWidth={3} />}
                </span>
              )}
              {option.icon && <span className="flex w-4 shrink-0 items-center justify-center">{option.icon}</span>}
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {option.detail && <span className="shrink-0 text-[12px] text-fg-subtle tabular-nums">{option.detail}</span>}
              {!multiple && isSelected && <Check className="size-3.5 shrink-0 text-fg-muted" />}
              {shortcut && (
                <span className="w-3 shrink-0 text-right text-[11px] text-fg-subtle tabular-nums">{shortcut}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
