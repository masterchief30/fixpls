"use client";

import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type Ref,
  type RefObject,
  type TextareaHTMLAttributes,
} from "react";
import { cn } from "@/lib/utils";
import { mentionHandle, personName } from "@/lib/tracker";
import { Avatar } from "./icons";
import { handleMarkdownKeyDown, handleMarkdownPaste, replaceRange } from "./markdown-editing";
import { useTracker, useTrackerActions, type Member } from "./tracker-provider";

export interface MarkdownFieldControls {
  /** Opens the file chooser; chosen files are uploaded and linked at the caret. */
  pickFiles: () => void;
}

interface MarkdownFieldProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "onPaste" | "onDrop" | "onSelect"> {
  value: string;
  onValueChange: (value: string) => void;
  /** Attachments uploaded here are linked to this issue. */
  itemId: string | null;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  controlsRef?: Ref<MarkdownFieldControls>;
  onUploadingChange?: (count: number) => void;
  /** Called with the final text once every pending upload has finished. */
  onUploadsSettled?: (value: string) => void;
  wrapperClassName?: string;
}

interface MentionQuery {
  start: number;
  end: number;
  query: string;
}

const MENTION_BEFORE_CARET = /(?:^|[^\w.@-])@([A-Za-z0-9._+-]*)$/;
const MENU_WIDTH = 260;
const MENU_HEIGHT = 230;

const MIRRORED_STYLES = [
  "boxSizing",
  "width",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "letterSpacing",
  "lineHeight",
  "textTransform",
  "wordSpacing",
  "textIndent",
  "tabSize",
] as const;

/** Where `position` sits inside the textarea, measured with an off-screen copy of its text. */
function caretOffset(textarea: HTMLTextAreaElement, position: number) {
  const style = getComputedStyle(textarea);
  const mirror = document.createElement("div");
  for (const prop of MIRRORED_STYLES) mirror.style[prop] = style[prop];
  Object.assign(mirror.style, {
    position: "absolute",
    visibility: "hidden",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    top: "0",
    left: "-9999px",
  });
  mirror.textContent = textarea.value.slice(0, position);
  const marker = document.createElement("span");
  marker.textContent = textarea.value.slice(position, position + 1) || ".";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const top = marker.offsetTop + parseFloat(style.borderTopWidth) - textarea.scrollTop;
  const left = marker.offsetLeft + parseFloat(style.borderLeftWidth) - textarea.scrollLeft;
  mirror.remove();
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
  return { top, left, lineHeight };
}

function mentionAt(textarea: HTMLTextAreaElement): MentionQuery | null {
  const { value, selectionStart, selectionEnd } = textarea;
  if (selectionStart !== selectionEnd) return null;
  const match = value.slice(Math.max(0, selectionStart - 80), selectionStart).match(MENTION_BEFORE_CARET);
  if (!match) return null;
  return { start: selectionStart - match[1].length - 1, end: selectionStart, query: match[1] };
}

function fileMarkdown(file: File, url: string) {
  const name = file.name.replace(/[[\]]/g, "");
  return file.type.startsWith("image/") ? `![${name}](${url})` : `[${name}](${url})`;
}

/** A Markdown textarea with @mention suggestions and file uploads on paste, drop or `pickFiles`. */
export function MarkdownField({
  value,
  onValueChange,
  itemId,
  textareaRef,
  controlsRef,
  onUploadingChange,
  onUploadsSettled,
  wrapperClassName,
  onKeyDown,
  onBlur,
  className,
  ...rest
}: MarkdownFieldProps) {
  const data = useTracker();
  const { uploadAttachment } = useTrackerActions();
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef ?? ownRef;
  const fileInput = useRef<HTMLInputElement>(null);
  const latest = useRef(value);
  const pendingUploads = useRef(0);
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const [menuPosition, setMenuPosition] = useState<{ top?: number; bottom?: number; left: number } | null>(null);

  useEffect(() => {
    latest.current = value;
  }, [value]);

  const change = (next: string) => {
    latest.current = next;
    onValueChange(next);
  };

  const suggestions = useMemo(() => {
    if (!mention) return [];
    const query = mention.query.toLowerCase();
    return data.members
      .filter((member) => {
        if (!member.profile) return false;
        if (!query) return true;
        const name = (member.profile.full_name ?? "").toLowerCase();
        const email = (member.profile.email ?? "").toLowerCase();
        return email.startsWith(query) || name.split(/\s+/).some((part) => part.startsWith(query)) || name.startsWith(query);
      })
      .slice(0, 6);
  }, [mention, data.members]);
  const menuOpen = !!mention && mention.start !== dismissedAt && suggestions.length > 0;

  const updateMention = (textarea: HTMLTextAreaElement) => {
    const next = mentionAt(textarea);
    setMention((previous) =>
      previous?.start === next?.start && previous?.query === next?.query && previous?.end === next?.end ? previous : next
    );
    if (!next) {
      setDismissedAt(null);
      return;
    }
    if (next.start !== mention?.start || next.query !== mention?.query) setActive(0);
    const wrapper = textarea.parentElement;
    if (!wrapper) return;
    const caret = caretOffset(textarea, next.start);
    const top = textarea.offsetTop + caret.top;
    const left = Math.max(0, Math.min(textarea.offsetLeft + caret.left, wrapper.clientWidth - MENU_WIDTH));
    const below = textarea.getBoundingClientRect().top + caret.top + caret.lineHeight + MENU_HEIGHT < window.innerHeight;
    setMenuPosition(
      below ? { top: top + caret.lineHeight + 4, left } : { bottom: wrapper.clientHeight - top + 4, left }
    );
  };

  const insertMention = (member: Member) => {
    const textarea = ref.current;
    const handle = mentionHandle(member, data.members);
    if (!textarea || !mention || !handle) return;
    replaceRange(textarea, mention.start, mention.end, `@${handle} `);
    setMention(null);
  };

  const uploadFiles = (files: File[]) => {
    if (files.length === 0) return;
    const textarea = ref.current;
    const current = latest.current;
    const at = textarea && document.activeElement === textarea ? textarea.selectionEnd : current.length;
    const jobs = files.map((file) => {
      const token = Math.random().toString(36).slice(2, 8);
      const label = file.name.replace(/[[\]]/g, "");
      const placeholder = `${file.type.startsWith("image/") ? "!" : ""}[Uploading ${label}…](uploading:${token})`;
      return { file, placeholder };
    });
    const before = current.slice(0, at);
    const after = current.slice(at);
    const lead = before && !before.endsWith("\n") ? "\n" : "";
    const trail = after.startsWith("\n") ? "" : "\n";
    const inserted = `${lead}${jobs.map((job) => job.placeholder).join("\n")}${trail}`;
    change(before + inserted + after);
    const caret = before.length + inserted.length;
    requestAnimationFrame(() => ref.current?.setSelectionRange(caret, caret));

    pendingUploads.current += jobs.length;
    onUploadingChange?.(pendingUploads.current);
    for (const { file, placeholder } of jobs) {
      void uploadAttachment(file, itemId).then((uploaded) => {
        const text = latest.current;
        const replacement = uploaded ? fileMarkdown(file, uploaded.url) : "";
        // A failed upload also drops the line break that was added for it.
        change(uploaded ? text.replace(placeholder, replacement) : text.replace(`${placeholder}\n`, "").replace(placeholder, ""));
        pendingUploads.current -= 1;
        onUploadingChange?.(pendingUploads.current);
        if (pendingUploads.current === 0) onUploadsSettled?.(latest.current);
      });
    }
  };

  useImperativeHandle(controlsRef, () => ({ pickFiles: () => fileInput.current?.click() }));

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menuOpen) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive((index) => (index + step + suggestions.length) % suggestions.length);
        return;
      }
      if ((event.key === "Enter" || event.key === "Tab") && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        insertMention(suggestions[Math.min(active, suggestions.length - 1)]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setDismissedAt(mention!.start);
        return;
      }
    }
    onKeyDown?.(event);
    if (!event.defaultPrevented) handleMarkdownKeyDown(event);
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files);
    if (files.length > 0) {
      event.preventDefault();
      uploadFiles(files);
      return;
    }
    handleMarkdownPaste(event);
  };

  const handleDrop = (event: DragEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.dataTransfer.files);
    if (files.length === 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    uploadFiles(files);
  };

  return (
    <div className={cn("relative", wrapperClassName)}>
      <textarea
        {...rest}
        ref={ref}
        value={value}
        onChange={(event) => {
          change(event.target.value);
          updateMention(event.target);
        }}
        onSelect={(event) => updateMention(event.currentTarget)}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) event.preventDefault();
        }}
        onDrop={handleDrop}
        onBlur={(event) => {
          setMention(null);
          onBlur?.(event);
        }}
        aria-autocomplete="list"
        className={className}
      />
      {menuOpen && menuPosition && (
        <div
          role="listbox"
          aria-label="Mention someone"
          data-tracker-overlay
          style={{ ...menuPosition, width: MENU_WIDTH }}
          className="absolute z-50 overflow-hidden rounded-lg border border-line-strong bg-overlay p-1 shadow-xl shadow-black/40"
        >
          {suggestions.map((member, index) => (
            <button
              key={member.user_id}
              type="button"
              role="option"
              aria-selected={index === active}
              // Keeps focus (and the caret) in the textarea.
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => insertMention(member)}
              className={cn(
                "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-fg",
                index === active && "bg-fg-strong/[0.07] text-fg-strong"
              )}
            >
              <Avatar name={personName(member.profile)} seed={member.user_id} size={18} />
              <span className="min-w-0 flex-1 truncate">{personName(member.profile)}</span>
              <span className="shrink-0 truncate text-[12px] text-fg-subtle">@{mentionHandle(member, data.members)}</span>
            </button>
          ))}
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          uploadFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
    </div>
  );
}
