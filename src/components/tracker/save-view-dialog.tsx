"use client";

import { useState } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";

export function SaveViewDialog({
  open,
  onOpenChange,
  title,
  initialName,
  submitLabel,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  initialName: string;
  submitLabel: string;
  onSubmit: (name: string) => void;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Popup
          data-tracker-overlay
          className="fixed top-[18vh] left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-[420px] -translate-x-1/2 rounded-xl border border-line-strong bg-overlay p-4 text-fg shadow-[0_24px_80px_rgba(0,0,0,0.6)] outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98]"
        >
          <DialogPrimitive.Title className="text-[14px] font-semibold text-fg-strong">{title}</DialogPrimitive.Title>
          {open && (
            <NameForm
              initialName={initialName}
              submitLabel={submitLabel}
              onCancel={() => onOpenChange(false)}
              onSubmit={(name) => {
                onSubmit(name);
                onOpenChange(false);
              }}
            />
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function NameForm({
  initialName,
  submitLabel,
  onCancel,
  onSubmit,
}: {
  initialName: string;
  submitLabel: string;
  onCancel: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState(initialName);
  const trimmed = name.trim();

  return (
    <form
      className="mt-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed) onSubmit(trimmed);
      }}
    >
      <input
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        placeholder="View name"
        maxLength={60}
        aria-label="View name"
        className="h-9 w-full rounded-md border border-line-strong bg-panel px-3 text-[13px] text-fg-strong outline-none placeholder:text-fg-subtle focus:border-brand/60"
      />
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="h-8 rounded-md border border-line-strong px-3 text-[12.5px] font-medium text-fg-muted hover:bg-fg-strong/[0.04] hover:text-fg"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!trimmed}
          className="h-8 rounded-md bg-brand px-3 text-[12.5px] font-medium text-white hover:bg-brand-hover disabled:opacity-50"
        >
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
