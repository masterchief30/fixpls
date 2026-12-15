import type { ClipboardEvent, KeyboardEvent } from "react";

// Markdown editing for plain textareas. Edits go through execCommand("insertText") so the
// browser's undo stack keeps working; setRangeText is the fallback.

export function replaceRange(textarea: HTMLTextAreaElement, start: number, end: number, text: string) {
  textarea.focus();
  textarea.setSelectionRange(start, end);
  const inserted = typeof document.execCommand === "function" && document.execCommand("insertText", false, text);
  if (!inserted) {
    textarea.setRangeText(text, start, end, "end");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

function lineBounds(value: string, position: number) {
  const start = value.lastIndexOf("\n", position - 1) + 1;
  const newline = value.indexOf("\n", position);
  return { start, end: newline === -1 ? value.length : newline };
}

const LIST_PREFIX = /^(\s*)([-*+]|(\d{1,9})([.)]))(\s+)(\[[ xX]\]\s+)?/;

function continueList(textarea: HTMLTextAreaElement) {
  const { value, selectionStart, selectionEnd } = textarea;
  if (selectionStart !== selectionEnd) return false;
  const { start, end } = lineBounds(value, selectionStart);
  const match = value.slice(start, end).match(LIST_PREFIX);
  if (!match || selectionStart < start + match[0].length) return false;

  const [prefix, indent, bullet, number, delimiter, gap, task] = match;
  if (!value.slice(start + prefix.length, end).trim()) {
    // Enter on an empty item outdents it, or ends the list at the top level.
    if (indent.length > 0) {
      const outdented = indent.slice(Math.min(2, indent.length));
      replaceRange(textarea, start, start + indent.length, outdented);
    } else {
      replaceRange(textarea, start, end, "");
    }
    return true;
  }

  const marker = number ? `${Number(number) + 1}${delimiter}` : bullet;
  replaceRange(textarea, selectionStart, selectionStart, `\n${indent}${marker}${gap}${task ? "[ ] " : ""}`);
  return true;
}

function indentLines(textarea: HTMLTextAreaElement, outdent: boolean) {
  const { value, selectionStart, selectionEnd } = textarea;
  const start = lineBounds(value, selectionStart).start;
  const end = lineBounds(value, selectionEnd).end;
  const lines = value.slice(start, end).split("\n");
  if (!LIST_PREFIX.test(lines[0])) return false;

  let firstDelta = 0;
  let totalDelta = 0;
  const changed = lines.map((line, index) => {
    let next = line;
    if (outdent) {
      const remove = Math.min(2, line.length - line.trimStart().length);
      next = line.slice(remove);
    } else if (line.trim()) {
      next = `  ${line}`;
    }
    const delta = next.length - line.length;
    if (index === 0) firstDelta = delta;
    totalDelta += delta;
    return next;
  });
  if (totalDelta === 0) return true;

  replaceRange(textarea, start, end, changed.join("\n"));
  textarea.setSelectionRange(Math.max(start, selectionStart + firstDelta), Math.max(start, selectionEnd + totalDelta));
  return true;
}

function toggleWrap(textarea: HTMLTextAreaElement, marker: string) {
  const { value, selectionStart: start, selectionEnd: end } = textarea;
  const size = marker.length;
  if (value.slice(start - size, start) === marker && value.slice(end, end + size) === marker) {
    replaceRange(textarea, start - size, end + size, value.slice(start, end));
    textarea.setSelectionRange(start - size, end - size);
    return;
  }
  replaceRange(textarea, start, end, `${marker}${value.slice(start, end)}${marker}`);
  textarea.setSelectionRange(start + size, end + size);
}

/** Handles Markdown shortcuts; returns true when the key was used. */
export function handleMarkdownKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (event.nativeEvent.isComposing) return false;
  const textarea = event.currentTarget;
  const mod = event.metaKey || event.ctrlKey;

  let handled = false;
  if (event.key === "Enter" && !mod && !event.shiftKey && !event.altKey) {
    handled = continueList(textarea);
  } else if (event.key === "Tab" && !mod && !event.altKey) {
    handled = indentLines(textarea, event.shiftKey);
  } else if (mod && !event.altKey && !event.shiftKey) {
    const key = event.key.toLowerCase();
    const marker = key === "b" ? "**" : key === "i" ? "*" : key === "e" ? "`" : null;
    if (marker) {
      toggleWrap(textarea, marker);
      handled = true;
    }
  }
  if (handled) event.preventDefault();
  return handled;
}

/** Pasting a URL over selected text makes it a link. */
export function handleMarkdownPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
  const textarea = event.currentTarget;
  const { selectionStart, selectionEnd, value } = textarea;
  if (selectionStart === selectionEnd) return false;
  const url = event.clipboardData.getData("text/plain").trim();
  if (!/^https?:\/\/\S+$/i.test(url)) return false;
  const selected = value.slice(selectionStart, selectionEnd);
  if (/^https?:\/\//i.test(selected.trim()) || selected.includes("\n")) return false;
  event.preventDefault();
  replaceRange(textarea, selectionStart, selectionEnd, `[${selected}](${url})`);
  return true;
}
