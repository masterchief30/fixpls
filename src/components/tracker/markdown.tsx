"use client";

import { memo, Children, createContext, useContext, isValidElement, useMemo, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Item } from "@/lib/types";
import { MENTION_BOUNDARY, MENTION_TOKEN, attachmentIdFromUrl, personName, resolveMention } from "@/lib/tracker";
import { AttachmentImage, AttachmentLink } from "./attachments";
import { MermaidDiagram } from "./mermaid-diagram";
import { StatusIcon } from "./icons";
import { useTracker, type Member } from "./tracker-provider";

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
  references: RegExp;
  issuesByKey: Map<string, Item>;
  members: Member[];
  onOpenIssue?: (issue: Item) => void;
  onToggleTask?: (line: number) => void;
}

const TrackerContext = createContext<RenderContext | null>(null);
const TaskLine = createContext<number | undefined>(undefined);

function RichText({ children }: { children: ReactNode }) {
  const ctx = useContext(TrackerContext)!;
  return Children.map(children, (child) => {
    if (typeof child !== "string") return child;
    return child.split("\n").flatMap((line, i) => {
      const content = renderReferences(line, ctx);
      return i ? [<br key={i} />, ...content] : content;
    });
  });
}

function referencePattern(prefix: string) {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const issue = `(?<![\\w-])(?<issue>${escaped}-\\d+)(?![\\w-])`;
  return new RegExp(`${MENTION_BOUNDARY}@(?<mention>${MENTION_TOKEN})|${issue}`, "g");
}

function renderReferences(text: string, ctx: RenderContext): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(ctx.references)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push(text.slice(last, index));
    last = index + match[0].length;
    const g = match.groups ?? {};
    const key = index;
    if (g.mention !== undefined) {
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
  if (last < text.length) nodes.push(text.slice(last));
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
      className="mx-px inline-flex max-w-[320px] items-baseline gap-1 rounded-[5px] bg-fg-strong/[0.06] px-1.5 align-baseline text-[0.93em] text-fg-strong no-underline hover:bg-fg-strong/[0.1]"
    >
      <StatusIcon name={issue.status} size={11} className="translate-y-[1px] self-center" />
      <span className="shrink-0 text-fg-muted">{issueKey}</span>
      <span className="truncate">{issue.title}</span>
    </a>
  );
}


function TaskCheckbox({ checked }: { checked?: boolean }) {
  const line = useContext(TaskLine);
  const toggle = useContext(TrackerContext)?.onToggleTask;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={checked ? "Mark as not done" : "Mark as done"}
      disabled={!toggle || line === undefined}
      onClick={(event) => {
        event.stopPropagation();
        if (line !== undefined) toggle?.(line);
      }}
      className={cn(
        "-ml-5 mr-1 inline-flex size-3.5 items-center justify-center rounded-[4px] border align-middle disabled:cursor-default",
        checked ? "border-brand bg-brand" : "border-fg-subtle hover:border-fg-muted"
      )}
    >
      {checked && <Check className="size-2.5 text-white" strokeWidth={3} />}
    </button>
  );
}

const block = "my-2 first:mt-0 last:mb-0";
const heading = "mt-3 mb-1 font-semibold text-fg-strong first:mt-0";
const components: Components = {
  h1: ({ children }) => <h1 className={cn(heading, "text-lg")}><RichText>{children}</RichText></h1>,
  h2: ({ children }) => <h2 className={cn(heading, "text-base")}><RichText>{children}</RichText></h2>,
  h3: ({ children }) => <h3 className={heading}><RichText>{children}</RichText></h3>,
  h4: ({ children }) => <h4 className={heading}><RichText>{children}</RichText></h4>,
  h5: ({ children }) => <h5 className={heading}><RichText>{children}</RichText></h5>,
  h6: ({ children }) => <h6 className={heading}><RichText>{children}</RichText></h6>,
  p: ({ children }) => <p className={block}><RichText>{children}</RichText></p>,
  strong: ({ children }) => <strong className="font-semibold text-fg-strong"><RichText>{children}</RichText></strong>,
  em: ({ children }) => <em><RichText>{children}</RichText></em>,
  del: ({ children }) => <del className="text-fg-muted"><RichText>{children}</RichText></del>,
  hr: () => <hr className="my-4 border-line-strong" />,
  blockquote: ({ children }) => (
    <blockquote className={cn(block, "border-l-2 border-line-strong pl-3 text-fg-muted")}>{children}</blockquote>
  ),
  pre: ({ children }) => {
    const child = Children.toArray(children)[0];
    if (isValidElement<{ className?: string; children?: ReactNode }>(child)) {
      const isMermaid = child.props.className?.split(/\s+/).includes("language-mermaid");
      if (isMermaid) {
        const source = Children.toArray(child.props.children)
          .map((part) => (typeof part === "string" ? part : ""))
          .join("");
        return <MermaidDiagram source={source} />;
      }
    }
    return (
      <pre className={cn(block, "overflow-x-auto rounded-md border border-line bg-panel px-3 py-2 text-[12.5px] leading-5 [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-[inherit]")}>
        {children}
      </pre>
    );
  },
  code: ({ children, className }) => (
    <code className={cn("rounded bg-fg-strong/[0.07] px-[5px] py-px font-mono text-[0.88em] text-fg-strong", className)}>{children}</code>
  ),
  ul: ({ children }) => <ul className={cn(block, "list-disc space-y-0.5 pl-5")}>{children}</ul>,
  ol: ({ children, start }) => <ol start={start} className={cn(block, "list-decimal space-y-0.5 pl-5")}>{children}</ol>,
  li: ({ children, className, node }) => {
    const task = className?.includes("task-list-item");
    const line = node?.position?.start.line;
    return (
      <li className={task ? "list-none has-[>button[aria-checked=true]]:text-fg-subtle has-[>button[aria-checked=true]]:line-through" : "pl-1 marker:text-fg-subtle"}>
        <TaskLine.Provider value={line ? line - 1 : undefined}>
          <RichText>{Children.toArray(children).filter((child) => child !== "\n")}</RichText>
        </TaskLine.Provider>
      </li>
    );
  },
  input: TaskCheckbox,
  table: ({ children }) => (
    <div className={cn(block, "max-w-full overflow-x-auto rounded-md border border-line")}>
      <table className="w-full border-collapse text-left text-[0.95em] leading-5 [&_tr+tr]:border-t [&_tr]:border-line [&_:is(th,td)+*]:border-l [&_:is(th,td)]:border-line">
        {children}
      </table>
    </div>
  ),
  thead: ({ children, node }) => {
    // A blank header is a common convention for key/value tables.
    const empty = node?.children.every(row => row.type !== "element" ||
      row.children.every(cell => cell.type !== "element" || !cell.children.length));
    return empty ? null : <thead className="border-b border-line bg-panel text-fg-strong">{children}</thead>;
  },
  th: ({ children, style }) => <th style={style} scope="col" className="px-3 py-2 align-top font-semibold"><RichText>{children}</RichText></th>,
  td: ({ children, style }) => <td style={style} className="px-3 py-2 align-top"><RichText>{children}</RichText></td>,
  a: ({ href, children, title, id }) => {
    if (!href) return <>{children}</>;
    const attachment = attachmentIdFromUrl(href);
    if (attachment) return <AttachmentLink id={attachment} url={href}>{children}</AttachmentLink>;
    return (
      <a href={href} id={id} title={title} target={href.startsWith("#") ? undefined : "_blank"}
        rel="noreferrer noopener" className="text-[#8b93e6] hover:underline">
        {children}
      </a>
    );
  },
  img: ({ src, alt, title }) => {
    if (!src || typeof src !== "string") return <>{alt}</>;
    const attachment = attachmentIdFromUrl(src);
    if (attachment) return <AttachmentImage id={attachment} url={src} alt={alt ?? ""} />;
    // eslint-disable-next-line @next/next/no-img-element -- user content from arbitrary hosts
    return <img src={src} alt={alt ?? ""} title={title} loading="lazy" className="my-1 inline-block max-h-[480px] max-w-full rounded-md border border-line" />;
  },
};

// Parsing only depends on the source. Tracker references and tasks read live context.
const MarkdownBody = memo(function MarkdownBody({ source }: { source: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={components}
      urlTransform={(url, key) => safeUrl(url, { images: key === "src" })}
    >
      {source}
    </ReactMarkdown>
  );
});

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
  const references = useMemo(() => referencePattern(data.prefix), [data.prefix]);
  const issuesByKey = useMemo(
    () => new Map(data.items.map((item) => [`${data.prefix}-${item.item_number}`, item])),
    [data.items, data.prefix]
  );

  return (
    <div className={cn("min-w-0 text-[14px] leading-6 break-words text-fg", className)}>
      <TrackerContext.Provider value={{ references, issuesByKey, members: data.members, onOpenIssue, onToggleTask }}>
        <MarkdownBody source={source} />
      </TrackerContext.Provider>
    </div>
  );
}
