"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export function DeleteIssuesDialog({
  open,
  onOpenChange,
  label,
  count,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Issue key for a single issue; ignored when deleting several. */
  label: string;
  count: number;
  onConfirm: () => Promise<void>;
}) {
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const many = count > 1;

  const confirm = async () => {
    if (confirmText !== "DELETE" || deleting) return;
    setDeleting(true);
    await onConfirm();
    setDeleting(false);
    setConfirmText("");
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setConfirmText("");
      }}
    >
      <DialogContent data-tracker-overlay className="border border-line-strong bg-overlay sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{many ? `Delete ${count} issues?` : `Delete ${label}?`}</DialogTitle>
          <DialogDescription>
            This permanently deletes {many ? "these issues" : "the issue"}, {many ? "their" : "its"} comments and{" "}
            {many ? "their" : "its"} activity. Type DELETE to confirm.
          </DialogDescription>
        </DialogHeader>
        <input
          autoFocus
          value={confirmText}
          onChange={(event) => setConfirmText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void confirm();
          }}
          placeholder="DELETE"
          className="h-9 w-full rounded-md border border-line-strong bg-panel px-3 text-[13px] text-fg outline-none focus:border-brand/60"
        />
        <DialogFooter className="border-line bg-transparent">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={confirmText !== "DELETE" || deleting} onClick={() => void confirm()}>
            {deleting ? "Deleting…" : many ? `Delete ${count} issues` : "Delete issue"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
