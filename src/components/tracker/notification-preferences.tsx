"use client";

import { useEffect, useState } from "react";
import { Switch } from "@base-ui/react/switch";
import { createClient } from "@/lib/supabase/client";
import type { NotificationPreference } from "@/lib/types";
import { Notice } from "./github-settings-dialog";
import { SettingsHeading } from "./settings-heading";
import { toast } from "./toaster";
import { useTracker } from "./tracker-provider";

type NotificationType = NotificationPreference["type"];

const TYPES: { type: NotificationType; label: string; description: string }[] = [
  {
    type: "assigned",
    label: "Assignments",
    description: "You're assigned an issue, or become a project's lead or contributor or an initiative's owner",
  },
  { type: "mentioned", label: "Mentions", description: "Someone @mentions you anywhere in the workspace" },
  { type: "commented", label: "Comments", description: "Someone comments on an issue you're subscribed to" },
  {
    type: "status_changed",
    label: "Status changes",
    description: "An issue, project or initiative you're subscribed to changes status",
  },
  { type: "updated", label: "Document edits", description: "Someone edits a document you're subscribed to" },
];

type Loaded =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  /** The types turned off. Without a saved preference a type goes to the inbox. */
  | { kind: "ready"; off: NotificationType[] };

export function NotificationPreferences() {
  const data = useTracker();
  const workspaceId = data.workspace.id;
  const userId = data.currentUser.id;
  const [supabase] = useState(() => createClient());
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [saving, setSaving] = useState<NotificationType[]>([]);

  useEffect(() => {
    let cancelled = false;
    void supabase
      .from("notification_preferences")
      .select("type, inbox")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .then(
        ({ data: rows, error }: {
          data: Pick<NotificationPreference, "type" | "inbox">[] | null;
          error: { message: string } | null;
        }) => {
          if (cancelled) return;
          if (!error) setLoaded({ kind: "ready", off: (rows ?? []).filter((row) => !row.inbox).map((row) => row.type) });
          else if (/(does not exist|could not find the table|schema cache)/i.test(error.message)) {
            setLoaded({
              kind: "error",
              message: "Run supabase migration 0025_saved_views_and_notification_preferences.sql, then reload this page.",
            });
          } else setLoaded({ kind: "error", message: error.message });
        }
      );
    return () => {
      cancelled = true;
    };
  }, [supabase, workspaceId, userId]);

  const show = (type: NotificationType, inbox: boolean) =>
    setLoaded((current) => {
      if (current.kind !== "ready") return current;
      const others = current.off.filter((t) => t !== type);
      return { kind: "ready", off: inbox ? others : [...others, type] };
    });

  const save = async (type: NotificationType, inbox: boolean) => {
    // One save at a time for each type, so an earlier one can't land last.
    if (saving.includes(type)) return;
    setSaving((current) => [...current, type]);
    show(type, inbox);
    // Leaves the email column alone: nothing sends notification emails yet.
    const { error } = await supabase
      .from("notification_preferences")
      .upsert({ workspace_id: workspaceId, user_id: userId, type, inbox }, { onConflict: "workspace_id,user_id,type" });
    setSaving((current) => current.filter((t) => t !== type));
    if (error) {
      show(type, !inbox);
      toast.error("Couldn't save your notification settings", error.message);
    }
  };

  return (
    <>
      <SettingsHeading title="Notifications">
        Choose what reaches your inbox in <span className="text-fg">{data.workspace.name}</span>. Each workspace has its own
        settings.
      </SettingsHeading>

      {loaded.kind === "loading" && <div className="h-72 animate-pulse rounded-lg bg-fg-strong/[0.03]" />}
      {loaded.kind === "error" && <Notice>{loaded.message}</Notice>}
      {loaded.kind === "ready" && (
        <>
          <div className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {TYPES.map(({ type, label, description }) => (
              <label key={type} className="flex cursor-pointer items-center gap-4 px-4 py-3 hover:bg-fg-strong/[0.02]">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-fg">{label}</span>
                  <span className="mt-0.5 block text-[12.5px] text-fg-subtle">{description}</span>
                </span>
                <Switch.Root
                  checked={!loaded.off.includes(type)}
                  onCheckedChange={(checked) => void save(type, checked)}
                  aria-label={label}
                  className="flex h-[18px] w-8 shrink-0 cursor-pointer items-center rounded-full bg-fg-strong/[0.14] p-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/60 data-checked:bg-brand"
                >
                  <Switch.Thumb className="size-3.5 rounded-full bg-white transition-transform data-checked:translate-x-3.5" />
                </Switch.Root>
              </label>
            ))}
          </div>
          <p className="mt-2 text-[12px] text-fg-subtle">
            Changes apply to new notifications. What&apos;s already in your inbox stays there.
          </p>
        </>
      )}
    </>
  );
}
