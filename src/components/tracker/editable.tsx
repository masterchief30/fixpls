"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Paperclip, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Item } from "@/lib/types";
import { Markdown, toggleTaskLine } from "./markdown";
import { MarkdownField, type MarkdownFieldControls } from "./markdown-field";
import { useTracker } from "./tracker-provider";
import { useModKey } from "./use-mod-key";

/** Building blocks shared by the issue, project, initiative and document pages. */

export function useAutosize(ref: React.RefObject<HTMLTextAreaElement | null>, value: string | null) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [ref, value]);
}

export function IconButton({
  label,
  onClick,
  disabled,
  buttonRef,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  buttonRef?: React.Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

/** A title that's always editable. Saves on blur or Enter; Escape and an empty title put it back. */
export function EditableTitle({
  title,
  label,
  autoFocus,
  onSave,
}: {
  title: string;
  /** Used as its accessible name and placeholder, e.g. "Issue title". */
  label: string;
  /** Focuses and selects the title when it appears, for something just created. */
  autoFocus?: boolean;
  onSave: (title: string) => void;
}) {
  const [value, setValue] = useState(title);
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutosize(ref, value);

  useEffect(() => {
    if (autoFocus) ref.current?.select();
  }, [autoFocus]);

  const commit = () => {
    const next = value.replace(/\s+/g, " ").trim();
    if (!next) {
      setValue(title);
      return;
    }
    if (next !== title) onSave(next);
  };

  return (
    <textarea
      ref={ref}
      value={value}
      rows={1}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === "Escape") {
          setValue(title);
          requestAnimationFrame(() => ref.current?.blur());
        }
      }}
      aria-label={label}
      placeholder={label}
      className="w-full resize-none overflow-hidden bg-transparent text-[22px] leading-snug font-semibold text-fg-strong outline-none placeholder:text-fg-subtle sm:text-2xl"
    />
  );
}

/** Shows Markdown; clicking it switches to a Markdown textarea. */
export function MarkdownEditor({
  source,
  label,
  placeholder,
  itemId = null,
  onSave,
  onOpenIssue,
  onEditingChange,
  className,
}: {
  source: string;
  /** The textarea's accessible name, e.g. "Description". */
  label: string;
  placeholder: string;
  /** The issue that files uploaded here belong to. */
  itemId?: string | null;
  /** When it resolves to false nothing was saved, and the editor opens again with the text. */
  onSave: (value: string) => Promise<boolean>;
  onOpenIssue: (issue: Item) => void;
  onEditingChange?: (editing: boolean) => void;
  className?: string;
}) {
  const { prefix } = useTracker();
  const [draft, setDraft] = useState<string | null>(null);
  const [uploading, setUploading] = useState(0);
  const saveWhenUploaded = useRef(false);
  const editing = draft !== null;
  const ref = useRef<HTMLTextAreaElement>(null);
  const controls = useRef<MarkdownFieldControls>(null);
  const mod = useModKey();
  useAutosize(ref, draft);

  useEffect(() => {
    const el = ref.current;
    if (!editing || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  useEffect(() => {
    onEditingChange?.(editing);
  }, [editing, onEditingChange]);

  const save = (value: string) => {
    const next = value.trim();
    setDraft(null);
    if (next === source.trim()) return;
    void onSave(next).then((ok) => {
      if (!ok) setDraft((current) => current ?? value);
    });
  };

  // Going back in the browser removes the textarea without a blur; save what's in it.
  const unsaved = useRef<(() => void) | null>(null);
  useEffect(() => {
    const dirty = draft !== null && uploading === 0 && draft.trim() !== source.trim();
    unsaved.current = dirty ? () => void onSave(draft.trim()) : null;
  });
  useEffect(() => () => unsaved.current?.(), []);
  const dirty = draft !== null && draft.trim() !== source.trim();
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const commit = () => {
    if (draft === null) return;
    // Saving now would store the "Uploading…" placeholders; save once the uploads finish.
    if (uploading > 0) {
      saveWhenUploaded.current = true;
      return;
    }
    save(draft);
  };

  if (editing) {
    return (
      <div className={cn("mt-3", className)}>
        <MarkdownField
          textareaRef={ref}
          controlsRef={controls}
          itemId={itemId}
          value={draft}
          rows={3}
          onValueChange={setDraft}
          onUploadingChange={setUploading}
          onUploadsSettled={(value) => {
            if (!saveWhenUploaded.current) return;
            saveWhenUploaded.current = false;
            save(value);
          }}
          onFocus={() => {
            saveWhenUploaded.current = false;
          }}
          // Switching windows (or the file chooser opening) keeps the editor open.
          onBlur={() => document.hasFocus() && commit()}
          onKeyDown={(event) => {
            if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          aria-label={label}
          placeholder={placeholder}
          className="min-h-[90px] w-full resize-none overflow-hidden bg-transparent font-[inherit] text-[15px] leading-[1.65] text-fg outline-none placeholder:text-fg-subtle"
        />
        <div className="mt-1 flex items-center gap-2 text-[11.5px] text-fg-subtle">
          <p className="min-w-0 flex-1" suppressHydrationWarning>
            Markdown · <span className="text-fg-muted">- [ ]</span> checklist ·{" "}
            <span className="text-fg-muted">{prefix}-12</span> links an issue · <span className="text-fg-muted">@</span>{" "}
            mentions · <span className="text-fg-muted">```mermaid</span> diagram · paste or drop files · {mod} B bold ·
            Esc to finish
          </p>
          {uploading > 0 && <span className="shrink-0 text-fg-muted">Uploading {uploading}…</span>}
          <button
            type="button"
            aria-label="Attach files"
            title="Attach files"
            // Keeps the textarea focused, so the description isn't saved and closed.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => controls.current?.pickFiles()}
            className="flex size-6 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
          >
            <Paperclip className="size-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a, button, [data-mermaid]")) return;
        if (window.getSelection()?.toString()) return;
        setDraft(source);
      }}
      className={cn("group/description relative mt-3 min-h-[60px] cursor-text", className)}
    >
      {source.trim() ? (
        <Markdown
          source={source}
          onOpenIssue={onOpenIssue}
          onToggleTask={(line) => void onSave(toggleTaskLine(source, line))}
          className="text-[15px] leading-[1.65]"
        />
      ) : (
        <p className="text-[15px] leading-[1.65] text-fg-subtle">{placeholder}</p>
      )}
      <button
        type="button"
        onClick={() => setDraft(source)}
        className="absolute -top-1 right-0 flex h-6 items-center gap-1 rounded-md border border-line-strong bg-panel px-1.5 text-[11.5px] text-fg-muted opacity-0 group-hover/description:opacity-100 hover:text-fg focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-brand focus-visible:outline-none pointer-coarse:hidden"
      >
        <Pencil className="size-3" /> Edit
      </button>
    </div>
  );
}

export function PropRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center gap-2">
      <span className="w-[88px] shrink-0 text-[12.5px] text-fg-subtle">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
