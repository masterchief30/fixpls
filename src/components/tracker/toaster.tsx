"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { CircleAlert, CircleCheck, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface Toast {
  id: number;
  title: string;
  description?: string;
  tone: "default" | "error";
  action?: { label: string; onClick: () => void };
}

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export function toast(title: string, options: Omit<Partial<Toast>, "id" | "title"> = {}) {
  const entry: Toast = { id: nextId++, title, tone: "default", ...options };
  toasts = [...toasts.slice(-3), entry];
  emit();
  return entry.id;
}

toast.error = (title: string, description?: string) => toast(title, { tone: "error", description });

const EMPTY: Toast[] = [];

export function Toaster() {
  const items = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => toasts,
    () => EMPTY
  );

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-2">
      {items.map((item) => (
        <ToastCard key={item.id} toast={item} />
      ))}
    </div>
  );
}

function ToastCard({ toast: item }: { toast: Toast }) {
  const [paused, setPaused] = useState(false);
  const duration = item.action ? 8000 : item.tone === "error" ? 7000 : 4000;

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => dismiss(item.id), duration);
    return () => window.clearTimeout(timer);
  }, [item.id, duration, paused]);

  return (
    <div
      role="status"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-line-strong bg-overlay px-3 py-2.5 text-[13px] shadow-[0_8px_30px_rgba(0,0,0,0.45)] animate-in fade-in-0 slide-in-from-bottom-2"
    >
      {item.tone === "error" ? (
        <CircleAlert className="mt-px size-4 shrink-0 text-[#eb5757]" />
      ) : (
        <CircleCheck className="mt-px size-4 shrink-0 text-[#4cb782]" />
      )}
      <div className="min-w-0 flex-1">
        <p className="font-medium text-fg-strong">{item.title}</p>
        {item.description && <p className={cn("mt-0.5 text-fg-muted")}>{item.description}</p>}
      </div>
      {item.action && (
        <button
          type="button"
          className="shrink-0 rounded px-1.5 py-0.5 text-[12px] font-medium text-fg hover:bg-fg-strong/5"
          onClick={() => {
            item.action?.onClick();
            dismiss(item.id);
          }}
        >
          {item.action.label}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        className="shrink-0 rounded p-0.5 text-fg-subtle hover:text-fg"
        onClick={() => dismiss(item.id)}
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
