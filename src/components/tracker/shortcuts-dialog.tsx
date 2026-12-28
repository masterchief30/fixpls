"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { Kbd } from "./icons";
import { useModKey } from "./use-mod-key";

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const mod = useModKey();
  const sections: { title: string; items: [string, string[]][] }[] = [
    {
      title: "General",
      items: [
        ["Command menu", [mod, "K"]],
        ["Create issue", ["C"]],
        ["Search", ["/"]],
        ["List / board layout", [mod, "B"]],
        ["Keyboard shortcuts", ["?"]],
      ],
    },
    {
      title: "Navigation",
      items: [
        ["Move down / up", ["J", "K"]],
        ["Move between columns", ["←", "→"]],
        ["Open issue", ["Enter"]],
        ["Back to list", ["Esc"]],
        ["Inbox", ["G", "N"]],
        ["My issues / All issues", ["G", "M / I"]],
        ["Projects / Documents", ["G", "P / D"]],
        ["Initiatives", ["G", "T"]],
        ["Subscribe to the open page", ["Shift", "S"]],
      ],
    },
    {
      title: "Inbox",
      items: [
        ["Next / previous notification", ["J", "K"]],
        ["Mark read / unread", ["U"]],
        ["Delete notification", ["⌫"]],
      ],
    },
    {
      title: "Focused or selected issues",
      items: [
        ["Change status", ["S"]],
        ["Set priority", ["P"]],
        ["Assign", ["A"]],
        ["Assign to me", ["I"]],
        ["Change label", ["L"]],
        ["Add to project", ["Shift", "P"]],
        ["Set due date", ["Shift", "D"]],
        ["Subscribe / unsubscribe", ["Shift", "S"]],
        ["Blocked by / blocking", ["M", "B / X"]],
        ["Related / duplicate of", ["M", "R / D"]],
        ["Move up / down (manual order)", ["Alt", "↑ / ↓"]],
        ["Copy issue ID", [mod, "."]],
        ["Copy git branch name", [mod, "Shift", "."]],
        ["Delete (admins)", [mod, "⌫"]],
      ],
    },
    {
      title: "Selection",
      items: [
        ["Select issue", ["X"]],
        ["Extend selection", ["Shift", "J / K"]],
        ["Select all", [mod, "A"]],
        ["Toggle with mouse", [mod, "Click"]],
        ["Select range", ["Shift", "Click"]],
        ["Clear selection", ["Esc"]],
      ],
    },
    {
      title: "Editing",
      items: [
        ["Submit issue or comment", [mod, "Enter"]],
        ["Mention someone", ["@"]],
        ["Attach a file or screenshot", ["Paste / Drop"]],
        ["Pick option in menus", ["1–9"]],
        ["Move issues", ["Drag"]],
      ],
    },
    {
      title: "Writing (Markdown)",
      items: [
        ["Bold / italic / code", [mod, "B / I / E"]],
        ["Continue a list", ["Enter"]],
        ["Indent / outdent list item", ["Tab", "Shift Tab"]],
        ["Link selected text", ["Paste URL"]],
        ["Checklist item", ["- [ ]"]],
        ["Mermaid diagram", ["```mermaid"]],
      ],
    },
  ];

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Popup
          data-tracker-overlay
          className="fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-[calc(100%-1.5rem)] max-w-[560px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-line-strong bg-overlay p-5 text-fg shadow-[0_24px_80px_rgba(0,0,0,0.6)] outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98]"
        >
          <div className="mb-4 flex items-center justify-between">
            <DialogPrimitive.Title className="text-[14px] font-semibold text-fg-strong">Keyboard shortcuts</DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="Close"
              className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-fg-strong/[0.05] hover:text-fg"
            >
              <X className="size-4" />
            </DialogPrimitive.Close>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            {sections.map((section) => (
              <section key={section.title}>
                <h3 className="mb-2 text-[12px] font-medium text-fg-subtle">{section.title}</h3>
                <ul className="space-y-1.5">
                  {section.items.map(([label, keys]) => (
                    <li key={label} className="flex items-center justify-between gap-3 text-[13px]">
                      <span className="text-fg-muted">{label}</span>
                      <span className="flex shrink-0 gap-1">
                        {keys.map((key) => (
                          <Kbd key={key}>{key}</Kbd>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
