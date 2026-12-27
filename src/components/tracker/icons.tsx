import { cn } from "@/lib/utils";
import { avatarColor, initials, statusMeta } from "@/lib/tracker";

export function StatusIcon({ name, size = 14, className }: { name: string; size?: number; className?: string }) {
  const { type, color, progress } = statusMeta(name);
  const common = { width: size, height: size, viewBox: "0 0 14 14", className: cn("shrink-0", className), "aria-hidden": true };

  switch (type) {
    case "backlog":
      return (
        <svg {...common} fill="none">
          <circle cx="7" cy="7" r="6" stroke={color} strokeWidth="1.5" strokeDasharray="1.4 1.74" />
        </svg>
      );
    case "unstarted":
      return (
        <svg {...common} fill="none">
          <circle cx="7" cy="7" r="6" stroke={color} strokeWidth="1.5" />
        </svg>
      );
    case "started": {
      const r = 2;
      const circumference = 2 * Math.PI * r;
      return (
        <svg {...common} fill="none">
          <circle cx="7" cy="7" r="6" stroke={color} strokeWidth="1.5" />
          <circle
            cx="7"
            cy="7"
            r={r}
            stroke={color}
            strokeWidth="4"
            strokeDasharray={`${circumference * progress} ${circumference}`}
            transform="rotate(-90 7 7)"
          />
        </svg>
      );
    }
    case "blocked":
      return (
        <svg {...common} fill="none">
          <circle cx="7" cy="7" r="6" stroke={color} strokeWidth="1.5" />
          <rect x="3.75" y="6.25" width="6.5" height="1.5" rx="0.75" fill={color} />
        </svg>
      );
    case "completed":
      return (
        <svg {...common} fill="none">
          <circle cx="7" cy="7" r="7" fill={color} />
          <path d="M4.2 7.2 6.1 9 9.8 5.2" stroke="#0f1011" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "canceled":
      return (
        <svg {...common} fill="none">
          <circle cx="7" cy="7" r="7" fill={color} />
          <path d="m4.9 4.9 4.2 4.2m0-4.2L4.9 9.1" stroke="#0f1011" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
  }
}

export function PriorityIcon({ value, size = 14, className }: { value: number; size?: number; className?: string }) {
  const common = { width: size, height: size, viewBox: "0 0 14 14", className: cn("shrink-0", className), "aria-hidden": true };

  if (value === 1) {
    return (
      <svg {...common}>
        <rect x="0.5" y="0.5" width="13" height="13" rx="3" fill="#f2994a" />
        <rect x="6.15" y="3" width="1.7" height="5" rx="0.85" fill="#0f1011" />
        <circle cx="7" cy="10.4" r="0.95" fill="#0f1011" />
      </svg>
    );
  }

  if (value === 0) {
    return (
      <svg {...common} className={cn("shrink-0 text-fg-subtle", className)}>
        <rect x="1" y="6.25" width="3" height="1.5" rx="0.75" fill="currentColor" />
        <rect x="5.5" y="6.25" width="3" height="1.5" rx="0.75" fill="currentColor" />
        <rect x="10" y="6.25" width="3" height="1.5" rx="0.75" fill="currentColor" />
      </svg>
    );
  }

  const filled = value === 2 ? 3 : value === 3 ? 2 : 1;
  return (
    <svg {...common} className={cn("shrink-0 text-fg-muted", className)}>
      {[0, 1, 2].map((i) => (
        <rect
          key={i}
          x={1 + i * 4.5}
          y={9 - i * 3.5}
          width="3"
          height={4 + i * 3.5}
          rx="1"
          fill="currentColor"
          opacity={i < filled ? 1 : 0.35}
        />
      ))}
    </svg>
  );
}

export function Avatar({
  name,
  seed,
  size = 20,
  className,
}: {
  name: string;
  seed: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none", className)}
      style={{
        width: size,
        height: size,
        backgroundColor: avatarColor(seed),
        fontSize: Math.max(8, Math.round(size * 0.42)),
      }}
      title={name}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

export function UnassignedIcon({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" className={cn("shrink-0 text-fg-subtle", className)} aria-hidden>
      <circle cx="10" cy="10" r="9" stroke="currentColor" strokeWidth="1.25" strokeDasharray="2 2" />
      <circle cx="10" cy="8" r="2.5" stroke="currentColor" strokeWidth="1.25" />
      <path d="M5.8 14.6c.9-1.6 2.4-2.4 4.2-2.4s3.3.8 4.2 2.4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
}

export function LabelDot({ color, className }: { color: string; className?: string }) {
  return <span className={cn("size-2 shrink-0 rounded-full", className)} style={{ backgroundColor: color }} aria-hidden />;
}

/** Completion ring for sub-issue progress; `value` is 0–1. */
export function ProgressRing({ value, size = 14 }: { value: number; size?: number }) {
  const r = 5;
  const circumference = 2 * Math.PI * r;
  const done = value >= 1;
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden className="shrink-0 -rotate-90">
      <circle cx="7" cy="7" r={r} fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <circle
        cx="7"
        cy="7"
        r={r}
        fill="none"
        stroke={done ? "#4cb782" : "#5e6ad2"}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={`${circumference * value} ${circumference}`}
      />
    </svg>
  );
}

export function Pill({ children, className, title }: { children: React.ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-[22px] max-w-40 shrink-0 items-center gap-1.5 rounded-full border border-line-strong px-2 text-[12px] text-fg-muted",
        className
      )}
    >
      {children}
    </span>
  );
}

export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-line-strong bg-fg-strong/[0.04] px-1 font-sans text-[11px] leading-none font-medium text-fg-muted",
        className
      )}
    >
      {children}
    </kbd>
  );
}
