"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

type PeleModule = typeof import("pele");
type Mounted = ReturnType<PeleModule["mount"]>;

let pelePromise: Promise<PeleModule> | null = null;

function loadPele() {
  pelePromise ??= import("pele");
  return pelePromise;
}

const box = "mermaid-diagram relative my-3 rounded-md border border-line bg-panel px-3 py-3";

/** Renders a ```mermaid code block with Pele. Falls back to the source on errors. */
export function MermaidDiagram({ source, className }: { source: string; className?: string }) {
  const rawId = useId();
  const id = `mermaid-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const key = `${id}\u0000${source}`;
  const containerRef = useRef<HTMLDivElement>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [renderedKey, setRenderedKey] = useState<string | null>(null);
  const error = failure?.key === key ? failure.message : null;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    let instance: Mounted | null = null;

    void loadPele()
      .then(({ mount, PeleError }) => {
        if (cancelled) return;
        instance = mount(el, source, {
          idPrefix: id,
          zoom: "auto",
          config: { flowchart: { wrappingWidth: 300 } },
          onRender: () => {
            if (cancelled) return;
            setRenderedKey(key);
          },
          onError: (err) => {
            if (cancelled) return;
            const message =
              err instanceof PeleError && err.line > 0
                ? `Line ${err.line}, column ${err.column}: ${err.message}`
                : err instanceof Error
                  ? err.message
                  : String(err);
            setFailure({ key, message });
            setRenderedKey(null);
          },
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setFailure({ key, message: err instanceof Error ? err.message : String(err) });
        setRenderedKey(null);
      });

    return () => {
      cancelled = true;
      instance?.destroy();
      el.replaceChildren();
    };
  }, [id, source, key]);

  return (
    <figure
      data-mermaid
      aria-label="Mermaid diagram"
      onClick={(event) => event.stopPropagation()}
      className={cn(box, error && "border-destructive/40 bg-destructive/[0.06]", className)}
    >
      {error ? (
        <div className="w-full">
          <p className="mb-2 text-[12.5px] font-medium text-destructive">Couldn&apos;t render Mermaid diagram</p>
          <pre className="overflow-x-auto whitespace-pre-wrap text-[12px] leading-5 text-fg-muted">{error}</pre>
          <details className="mt-2 text-[12px] text-fg-muted">
            <summary className="cursor-pointer select-none text-fg-subtle hover:text-fg">Show source</summary>
            <pre className="mt-2 overflow-x-auto whitespace-pre text-[12px] leading-5 text-fg">{source}</pre>
          </details>
        </div>
      ) : (
        renderedKey !== key && <div className="py-8 text-center text-[12.5px] text-fg-subtle">Rendering diagram…</div>
      )}
      <div ref={containerRef} className={cn("w-full [&>svg]:mx-auto [&>svg]:block", error && "hidden")} />
    </figure>
  );
}
