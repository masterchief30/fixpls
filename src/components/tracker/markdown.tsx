"use client";

import { useMemo, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Item } from "@/lib/types";
import { MENTION_BOUNDARY, MENTION_TOKEN, attachmentIdFromUrl, personName, resolveMention } from "@/lib/tracker";
import { AttachmentImage, AttachmentLink } from "./attachments";
import { StatusIcon } from "./icons";
import { useTracker, type Member } from "./tracker-provider";

// A small, safe Markdown renderer: it builds React elements and never injects HTML.

interface Line {
  text: string;
  /** Index of the line in the original source, used to toggle checklist items. */
  line: number;
}

interface ListItem {
  task: { checked: boolean; line: number } | null;
  children: Block[];
}

type Block =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; text: string }
  | { type: "code"; code: string }
  | { type: "quote"; children: Block[] }
  | { type: "hr" }
  | { type: "list"; ordered: boolean; start: number; items: ListItem[] };

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>/;
const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(.*))?$/;
const TASK = /^\[([ xX])\](?:\s+(.*))?$/;

function indentOf(text: string) {
  return text.length - text.trimStart().length;
}

function startsBlock(text: string) {
  return FENCE.test(text) || HEADING.test(text) || RULE.test(text) || QUOTE.test(text) || LIST_ITEM.test(text);
}

function isOrdered(marker: string) {
  return /\d/.test(marker);
}

function parseBlocks(lines: Line[]): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const { text } = lines[i];
    if (!text.trim()) {
      i++;
      continue;
    }

    const fence = text.match(FENCE);
    if (fence) {
      const close = new RegExp(`^\\s{0,3}${fence[1][0] === "`" ? "`" : "~"}{${fence[1].length},}\\s*$`);
      const body: string[] = [];
      i++;
      while (i < lines.length && !close.test(lines[i].text)) body.push(lines[i++].text);
      i++;
      blocks.push({ type: "code", code: body.join("\n") });
      continue;
    }

    const heading = text.match(HEADING);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }

    if (RULE.test(text)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    if (QUOTE.test(text)) {
      const inner: Line[] = [];
      while (i < lines.length && QUOTE.test(lines[i].text)) {
        inner.push({ text: lines[i].text.replace(/^\s{0,3}> ?/, ""), line: lines[i].line });
        i++;
      }
      blocks.push({ type: "quote", children: parseBlocks(inner) });
      continue;
    }

    if (LIST_ITEM.test(text)) {
      const [list, next] = parseList(lines, i);
      blocks.push(list);
      i = next;
      continue;
    }

    const paragraph = [text.trim()];
    i++;
    while (i < lines.length && lines[i].text.trim() && !startsBlock(lines[i].text)) paragraph.push(lines[i++].text.trim());
    blocks.push({ type: "paragraph", text: paragraph.join("\n") });
  }
  return blocks;
}

function parseList(lines: Line[], start: number): [Block, number] {
  const first = lines[start].text.match(LIST_ITEM)!;
  const baseIndent = first[1].length;
  const ordered = isOrdered(first[2]);
  const items: ListItem[] = [];
  let i = start;

  while (i < lines.length) {
    const match = lines[i].text.match(LIST_ITEM)!;
    const content = match[3] ?? "";
    const contentOffset = match[0].length - content.length;
    const taskMatch = content.match(TASK);
    const task = taskMatch ? { checked: taskMatch[1] !== " ", line: lines[i].line } : null;
    const body: Line[] = [{ text: taskMatch ? taskMatch[2] ?? "" : content, line: lines[i].line }];
    i++;

    let afterBlank = false;
    while (i < lines.length) {
      const text = lines[i].text;
      if (!text.trim()) {
        afterBlank = true;
        body.push({ text: "", line: lines[i].line });
        i++;
        continue;
      }
      const indent = indentOf(text);
      const isItem = LIST_ITEM.test(text);
      if (indent > baseIndent && !(isItem && indent <= baseIndent + 1)) {
        body.push({ text: text.slice(Math.min(indent, contentOffset)), line: lines[i].line });
        afterBlank = false;
        i++;
        continue;
      }
      if (!isItem && !afterBlank && !startsBlock(text)) {
        body.push({ text, line: lines[i].line });
        i++;
        continue;
      }
      break;
    }

    items.push({ task, children: parseBlocks(body) });
    const next = lines[i]?.text.match(LIST_ITEM);
    if (!next || next[1].length > baseIndent + 1 || isOrdered(next[2]) !== ordered) break;
  }

  return [{ type: "list", ordered, start: ordered ? parseInt(first[2], 10) : 1, items }, i];
}

export function parseMarkdown(source: string): Block[] {
  const lines = source.split("\n").map((text, line) => ({
    text: text.replace(/\r$/, "").replace(/^\t+/, (tabs) => "    ".repeat(tabs.length)),
    line,
  }));
  return parseBlocks(lines);
}

/** Flips the checklist item on `line` ("- [ ]" ⇄ "- [x]"). */
export function toggleTaskLine(source: string, line: number) {
  const lines = source.split("\n");
  if (line < 0 || line >= lines.length) return source;
  lines[line] = lines[line].replace(
    /^(\s*(?:>\s?)*\s*(?:[-*+]|\d{1,9}[.)])\s+\[)([ xX])(\])/,
    (_, open: string, mark: string, close: string) => `${open}${mark === " " ? "x" : " "}${close}`
  );
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Inline formatting
// ---------------------------------------------------------------------------

const INLINE_PARTS = [
  "\\\\(?<escaped>[\\\\`*_{}\\[\\]()#+\\-.!~>|])",
  "``(?<code2>[\\s\\S]+?)``",
  "`(?<code>[^`]+)`",
  "!\\[(?<imageAlt>[^\\]]*)\\]\\((?<imageSrc>[^)\\s]+)(?:\\s+\"[^\"]*\")?\\)",
  "\\[(?<linkText>[^\\]]+)\\]\\((?<linkHref>[^)\\s]+)(?:\\s+\"[^\"]*\")?\\)",
  "<(?<angle>(?:https?://|mailto:)[^>\\s]+)>",
  "(?<url>https?://[^\\s<]*[^\\s<.,:;\"')\\]!?*_~])",
  `${MENTION_BOUNDARY}@(?<mention>${MENTION_TOKEN})`,
  "\\*\\*(?<bold>[^\\s*](?:[\\s\\S]*?[^\\s])?)\\*\\*",
  "(?<![\\w])__(?<bold2>[^\\s_](?:[\\s\\S]*?[^\\s])?)__(?![\\w])",
  "~~(?<strike>[^\\s~](?:[\\s\\S]*?[^\\s~])?)~~",
  "\\*(?<em>[^\\s*](?:[\\s\\S]*?[^\\s*])?)\\*",
  "(?<![\\w])_(?<em2>[^\\s_](?:[\\s\\S]*?[^\\s_])?)_(?![\\w])",
];

const inlinePatterns = new Map<string, RegExp>();

function inlinePattern(prefix: string) {
  let pattern = inlinePatterns.get(prefix);
  if (!pattern) {
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const issue = `(?<![\\w-])(?<issue>${escaped}-\\d+)(?![\\w-])`;
    pattern = new RegExp([...INLINE_PARTS, issue].join("|"), "g");
    inlinePatterns.set(prefix, pattern);
  }
  return new RegExp(pattern.source, "g");
}

/** Allows web, mail and relative links; drops `javascript:`, `data:` and other schemes. */
function safeUrl(href: string, { images = false } = {}) {
  const url = href.trim();
  const scheme = url.match(/^([a-z][a-z0-9+.-]*):/i)?.[1].toLowerCase();
  if (!scheme) return url;
  if (scheme === "http" || scheme === "https") return url;
  if (scheme === "mailto" && !images) return url;
  return null;
}

interface RenderContext {
  prefix: string;
  issuesByKey: Map<string, Item>;
  members: Member[];
  onOpenIssue?: (issue: Item) => void;
  onToggleTask?: (line: number) => void;
  key: () => string;
}

function plainText(text: string, ctx: RenderContext): ReactNode[] {
  const parts = text.split("\n");
  return parts.flatMap((part, index) => (index === 0 ? [part] : [<br key={ctx.key()} />, part])).filter((p) => p !== "");
}

function renderInline(text: string, ctx: RenderContext): ReactNode[] {
  const pattern = inlinePattern(ctx.prefix);
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push(...plainText(text.slice(last, index), ctx));
    last = index + match[0].length;
    const g = match.groups ?? {};
    const key = ctx.key();

    if (g.escaped !== undefined) {
      nodes.push(g.escaped);
    } else if (g.code !== undefined || g.code2 !== undefined) {
      nodes.push(
        <code key={key} className="rounded-[4px] bg-white/[0.07] px-[5px] py-px font-mono text-[0.88em] text-fg-strong">
          {g.code ?? g.code2!.trim()}
        </code>
      );
    } else if (g.imageSrc !== undefined) {
      const src = safeUrl(g.imageSrc, { images: true });
      const attachment = src ? attachmentIdFromUrl(src) : null;
      nodes.push(
        attachment ? (
          <AttachmentImage key={key} id={attachment} url={src!} alt={g.imageAlt ?? ""} />
        ) : src ? (
          // eslint-disable-next-line @next/next/no-img-element -- user content from arbitrary hosts
          <img key={key} src={src} alt={g.imageAlt} loading="lazy" className="my-1 inline-block max-h-[480px] max-w-full rounded-md border border-line" />
        ) : (
          g.imageAlt
        )
      );
    } else if (g.linkHref !== undefined) {
      const href = safeUrl(g.linkHref);
      const label = renderInline(g.linkText!, ctx);
      const attachment = href ? attachmentIdFromUrl(href) : null;
      nodes.push(
        attachment ? (
          <AttachmentLink key={key} id={attachment} url={href!}>
            {label}
          </AttachmentLink>
        ) : href ? (
          <a key={key} href={href} target="_blank" rel="noreferrer noopener" className="text-[#8b93e6] hover:underline">
            {label}
          </a>
        ) : (
          <span key={key}>{label}</span>
        )
      );
    } else if (g.angle !== undefined || g.url !== undefined) {
      const href = (g.angle ?? g.url)!;
      nodes.push(
        <a key={key} href={href} target="_blank" rel="noreferrer noopener" className="break-all text-[#8b93e6] hover:underline">
          {href.replace(/^mailto:/, "")}
        </a>
      );
    } else if (g.bold !== undefined || g.bold2 !== undefined) {
      nodes.push(
        <strong key={key} className="font-semibold text-fg-strong">
          {renderInline((g.bold ?? g.bold2)!, ctx)}
        </strong>
      );
    } else if (g.strike !== undefined) {
      nodes.push(
        <del key={key} className="text-fg-muted">
          {renderInline(g.strike, ctx)}
        </del>
      );
    } else if (g.em !== undefined || g.em2 !== undefined) {
      nodes.push(<em key={key}>{renderInline((g.em ?? g.em2)!, ctx)}</em>);
    } else if (g.mention !== undefined) {
      // A sentence-ending "." after the handle isn't part of it.
      const handle = g.mention.replace(/\.+$/, "");
      const member = resolveMention(handle, ctx.members);
      if (member) {
        nodes.push(
          <span
            key={key}
            title={member.profile?.email ?? undefined}
            className="rounded-[4px] bg-brand/15 px-[3px] text-[0.95em] font-medium text-[#a4abf0]"
          >
            @{personName(member.profile)}
          </span>
        );
        if (handle.length < g.mention.length) nodes.push(g.mention.slice(handle.length));
      } else {
        nodes.push(match[0]);
      }
    } else if (g.issue !== undefined) {
      nodes.push(<IssueMention key={key} issueKey={g.issue} ctx={ctx} />);
    }
  }
  if (last < text.length) nodes.push(...plainText(text.slice(last), ctx));
  return nodes;
}

function IssueMention({ issueKey, ctx }: { issueKey: string; ctx: RenderContext }) {
  const issue = ctx.issuesByKey.get(issueKey);
  if (!issue) return <>{issueKey}</>;
  return (
    <a
      href={`?issue=${issue.item_number}`}
      title={`${issueKey} ${issue.title}`}
      onClick={(event) => {
        if (!ctx.onOpenIssue || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        ctx.onOpenIssue(issue);
      }}
      className="mx-px inline-flex max-w-[320px] items-baseline gap-1 rounded-[5px] bg-white/[0.06] px-1.5 align-baseline text-[0.93em] text-fg-strong no-underline hover:bg-white/[0.1]"
    >
      <StatusIcon name={issue.status} size={11} className="translate-y-[1px] self-center" />
      <span className="shrink-0 text-fg-muted">{issueKey}</span>
      <span className="truncate">{issue.title}</span>
    </a>
  );
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

function renderBlocks(blocks: Block[], ctx: RenderContext, tight = false): ReactNode[] {
  return blocks.map((block) => {
    const key = ctx.key();
    switch (block.type) {
      case "heading": {
        const content = renderInline(block.text, ctx);
        if (block.level === 1) {
          return (
            <h1 key={key} className="mt-5 mb-2 text-[18px] leading-7 font-semibold text-fg-strong first:mt-0">
              {content}
            </h1>
          );
        }
        if (block.level === 2) {
          return (
            <h2 key={key} className="mt-4 mb-1.5 text-[16px] leading-6 font-semibold text-fg-strong first:mt-0">
              {content}
            </h2>
          );
        }
        return (
          <h3 key={key} className="mt-3 mb-1 text-[14.5px] leading-6 font-semibold text-fg-strong first:mt-0">
            {content}
          </h3>
        );
      }
      case "paragraph":
        return tight ? (
          <div key={key}>{renderInline(block.text, ctx)}</div>
        ) : (
          <p key={key} className="my-2 first:mt-0 last:mb-0">
            {renderInline(block.text, ctx)}
          </p>
        );
      case "code":
        return (
          <pre
            key={key}
            className="my-2 overflow-x-auto rounded-md border border-line bg-panel px-3 py-2 font-mono text-[12.5px] leading-5 text-fg first:mt-0 last:mb-0"
          >
            <code>{block.code}</code>
          </pre>
        );
      case "quote":
        return (
          <blockquote key={key} className="my-2 border-l-2 border-line-strong pl-3 text-fg-muted first:mt-0 last:mb-0">
            {renderBlocks(block.children, ctx)}
          </blockquote>
        );
      case "hr":
        return <hr key={key} className="my-4 border-line-strong" />;
      case "list": {
        const items = block.items.map((item) => {
          const itemKey = ctx.key();
          if (!item.task) {
            return (
              <li key={itemKey} className="pl-1 marker:text-fg-subtle">
                {renderBlocks(item.children, ctx, true)}
              </li>
            );
          }
          const { checked, line } = item.task;
          const toggle = ctx.onToggleTask;
          return (
            <li key={itemKey} className="-ml-5 flex list-none items-start gap-2">
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                aria-label={checked ? "Mark as not done" : "Mark as done"}
                disabled={!toggle}
                onClick={(event) => {
                  event.stopPropagation();
                  toggle?.(line);
                }}
                className={cn(
                  "mt-[5px] flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
                  checked ? "border-brand bg-brand" : "border-fg-subtle hover:border-fg-muted",
                  !toggle && "cursor-default"
                )}
              >
                {checked && <Check className="size-2.5 text-white" strokeWidth={3} />}
              </button>
              <div className={cn("min-w-0 flex-1", checked && "text-fg-subtle line-through decoration-fg-subtle/60")}>
                {renderBlocks(item.children, ctx, true)}
              </div>
            </li>
          );
        });
        return block.ordered ? (
          <ol key={key} start={block.start} className="my-2 list-decimal space-y-0.5 pl-5 first:mt-0 last:mb-0">
            {items}
          </ol>
        ) : (
          <ul key={key} className="my-2 list-disc space-y-0.5 pl-5 first:mt-0 last:mb-0">
            {items}
          </ul>
        );
      }
    }
  });
}

export function Markdown({
  source,
  onToggleTask,
  onOpenIssue,
  className,
}: {
  source: string;
  /** Called with the source line of a checklist item that was clicked. */
  onToggleTask?: (line: number) => void;
  onOpenIssue?: (issue: Item) => void;
  className?: string;
}) {
  const data = useTracker();
  const blocks = useMemo(() => parseMarkdown(source), [source]);
  const issuesByKey = useMemo(
    () => new Map(data.items.map((item) => [`${data.prefix}-${item.item_number}`, item])),
    [data.items, data.prefix]
  );

  let counter = 0;
  const ctx: RenderContext = {
    prefix: data.prefix,
    issuesByKey,
    members: data.members,
    onOpenIssue,
    onToggleTask,
    key: () => `md-${counter++}`,
  };

  return <div className={cn("text-[14px] leading-6 break-words text-fg", className)}>{renderBlocks(blocks, ctx)}</div>;
}
