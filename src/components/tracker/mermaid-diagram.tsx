"use client";

import { useEffect, useId, useState } from "react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";

type MermaidApi = typeof import("mermaid")["default"];

let mermaidPromise: Promise<MermaidApi> | null = null;

function loadMermaid() {
  mermaidPromise ??= import("mermaid").then((module) => module.default);
  return mermaidPromise;
}

const box = "my-3 overflow-x-auto rounded-md border border-line bg-panel px-3 py-3";

/** Keeps diagrams at their natural size so wide ones scroll instead of shrinking to illegible text. */
function readableWidth(svg: string) {
  const match = svg.match(/viewBox="0 0 ([\d.]+) [\d.]+"/);
  const width = match ? Math.ceil(Number(match[1])) : 0;
  if (!Number.isFinite(width) || width <= 0) return svg;
  return svg.replace(/style="/, `style="min-width:${width}px;`);
}

/** Renders a ```mermaid code block as an SVG diagram. Falls back to the source on errors. */
export function MermaidDiagram({ source, className }: { source: string; className?: string }) {
  const rawId = useId();
  const id = `mermaid-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme !== "light";
  const key = `${id}\u0000${source}\u0000${dark}`;
  const [result, setResult] = useState<{ key: string; svg?: string; error?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadMermaid()
      .then((mermaid) =>
        mermaid.render(id, source, {
          config: {
            theme: dark ? "classic-dark" : "classic",
            securityLevel: "strict",
            fontFamily: "inherit",
            flowchart: { wrappingWidth: 300 },
            themeVariables: { background: dark ? "#0f1011" : "#ffffff" },
          },
        })
      )
      .then(({ svg }) => {
        if (!cancelled) setResult({ key, svg: readableWidth(svg) });
      })
      .catch((err) => {
        if (!cancelled) setResult({ key, error: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [id, source, dark, key]);

  const current = result?.key === key ? result : null;
  const { svg, error } = current ?? {};

  if (error) {
    return (
      <div
        data-mermaid
        onClick={(event) => event.stopPropagation()}
        className={cn(box, "border-destructive/40 bg-destructive/[0.06]", className)}
      >
        <p className="mb-2 text-[12.5px] font-medium text-destructive">Couldn&apos;t render Mermaid diagram</p>
        <pre className="overflow-x-auto whitespace-pre-wrap text-[12px] leading-5 text-fg-muted">{error}</pre>
        <details className="mt-2 text-[12px] text-fg-muted">
          <summary className="cursor-pointer select-none text-fg-subtle hover:text-fg">Show source</summary>
          <pre className="mt-2 overflow-x-auto whitespace-pre text-[12px] leading-5 text-fg">{source}</pre>
        </details>
      </div>
    );
  }

  if (!svg) {
    return (
      <div
        data-mermaid
        onClick={(event) => event.stopPropagation()}
        className={cn(box, "flex min-h-24 items-center justify-center text-[12.5px] text-fg-subtle", className)}
      >
        Rendering diagram…
      </div>
    );
  }

  return (
    <figure
      data-mermaid
      onClick={(event) => event.stopPropagation()}
      aria-label="Mermaid diagram"
      className={cn(box, "flex items-center justify-center [&_svg]:mx-auto [&_svg]:h-auto", className)}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
