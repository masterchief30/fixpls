import { useEffect, useRef, useState } from "react";
import { format, isThisYear, parseISO } from "date-fns";
import type { ProjectMilestone } from "@/lib/planning";

const colors = {
  "Not started": "text-fg-muted",
  "On track": "text-emerald-500",
  "At risk": "text-amber-500",
  "Off track": "text-red-500",
  Done: "text-brand",
};

export function MilestoneDiamond({ milestone }: { milestone: ProjectMilestone }) {
  const { status, percent } = milestone;
  const path = "M8 1 L14 8 L8 15 L2 8 Z";
  return (
    <svg role="img" aria-label={status} viewBox="0 0 16 16" className={`size-4 shrink-0 ${colors[status]}`}
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <title>{status}</title>
      <path d={path} opacity={percent === 0 ? 0.85 : 0.32} />
      <path d={path} pathLength="100" strokeDasharray="100" strokeDashoffset={100 - percent}
        fill="currentColor" fillOpacity={percent === 100 ? 1 : 0}
        className="motion-safe:transition-[stroke-dashoffset,fill-opacity] motion-safe:duration-500" />
    </svg>
  );
}

function Percentage({ value }: { value: number }) {
  const [displayed, setDisplayed] = useState(value);
  const last = useRef(value);
  useEffect(() => {
    const from = last.current;
    if (from === value) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    let frame: number;
    const advance = (time: number) => {
      const t = reduced ? 1 : Math.max(0, Math.min(1, (time - start) / 500));
      last.current = Math.round(from + (value - from) * t);
      setDisplayed(last.current);
      if (t < 1) frame = requestAnimationFrame(advance);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span className="tabular-nums">{displayed}%</span>;
}

export function MilestoneSummary({ milestone }: { milestone: ProjectMilestone }) {
  const date = parseISO(milestone.target_date);
  return (
    <>
      <MilestoneDiamond milestone={milestone} />
      <span className="min-w-0 flex-1 truncate font-medium text-fg">{milestone.name}</span>
      <span className="shrink-0 text-xs text-fg-muted" title={format(date, "PPPP")}>
        <Percentage value={milestone.percent} /> · {format(date, isThisYear(date) ? "d MMM" : "d MMM yyyy")}
      </span>
    </>
  );
}
