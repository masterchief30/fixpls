"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { formatDistanceToNowStrict } from "date-fns";
import { AlertTriangle, Copy, Eye, EyeOff, GitPullRequest, RefreshCw, X } from "lucide-react";
import { siteOrigin } from "@/lib/auth-redirect";
import { defaultGithubStatuses, newWebhookSecret } from "@/lib/github";
import { createClient } from "@/lib/supabase/client";
import type { GithubIntegration } from "@/lib/types";
import { Kbd, StatusIcon } from "./icons";
import { PickerProvider, usePicker } from "./picker";
import { pickerSettings } from "./properties";
import { toast } from "./toaster";
import { useTracker } from "./tracker-provider";
import { useModKey } from "./use-mod-key";

type StatusField = "open_status" | "review_status" | "merge_status";

type Loaded =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; integration: GithubIntegration | null };

export function GithubSettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Popup
          data-tracker-overlay
          className="fixed top-[8vh] left-1/2 z-50 flex max-h-[84vh] w-[calc(100%-1.5rem)] max-w-[640px] -translate-x-1/2 flex-col rounded-xl border border-line-strong bg-overlay text-fg shadow-[0_24px_80px_rgba(0,0,0,0.6)] outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98]"
        >
          <PickerProvider>{open && <GithubSettings />}</PickerProvider>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function GithubSettings() {
  const data = useTracker();
  const workspaceId = data.workspace.id;
  const [supabase] = useState(() => createClient());
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [reloadKey, setReloadKey] = useState(0);
  const [serverReady, setServerReady] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void supabase
      .from("github_integrations")
      .select("*")
      .eq("workspace_id", workspaceId)
      .maybeSingle()
      .then(({ data: row, error }: { data: GithubIntegration | null; error: { message: string } | null }) => {
        if (cancelled) return;
        if (!error) setLoaded({ kind: "ready", integration: row });
        else if (/(does not exist|could not find the table|schema cache)/i.test(error.message)) {
          setLoaded({ kind: "error", message: "Run supabase migration 0019_github_integration.sql, then reopen this dialog." });
        } else setLoaded({ kind: "error", message: error.message });
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, workspaceId, reloadKey]);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/github/webhook/${workspaceId}`)
      .then((response) => response.json())
      .then((body: { serverReady?: boolean }) => !cancelled && setServerReady(body.serverReady !== false))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const integration = loaded.kind === "ready" ? loaded.integration : null;
  const connected = integration !== null;

  // Picks up GitHub's ping right after the webhook is added.
  useEffect(() => {
    if (!connected) return;
    const timer = window.setInterval(() => setReloadKey((k) => k + 1), 5000);
    return () => window.clearInterval(timer);
  }, [connected]);

  const save = async (patch: Partial<GithubIntegration>) => {
    setBusy(true);
    const table = supabase.from("github_integrations");
    const { data: row, error } = connected
      ? await table.update(patch).eq("workspace_id", workspaceId).select().single()
      : await table.insert({ workspace_id: workspaceId, ...patch }).select().single();
    setBusy(false);
    if (error || !row) {
      toast.error("Couldn't save the GitHub settings", error?.message);
      return false;
    }
    setLoaded({ kind: "ready", integration: row as GithubIntegration });
    return true;
  };

  const disconnect = async () => {
    setBusy(true);
    const { error } = await supabase.from("github_integrations").delete().eq("workspace_id", workspaceId);
    setBusy(false);
    if (error) {
      toast.error("Couldn't disconnect GitHub", error.message);
      return;
    }
    setLoaded({ kind: "ready", integration: null });
    toast("Disconnected GitHub. Remove the webhook in GitHub too.");
  };

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line-strong px-4 py-3">
        <GitPullRequest className="size-4 text-fg-muted" />
        <DialogPrimitive.Title className="text-[13px] font-medium text-fg-strong">GitHub</DialogPrimitive.Title>
        <div className="flex-1" />
        <DialogPrimitive.Close
          aria-label="Close"
          className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-fg-strong/[0.05] hover:text-fg"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      </div>
      <DialogPrimitive.Description className="px-4 pt-3 text-[12.5px] text-fg-muted">
        Link pull requests to issues, and move issues along as their pull requests open and merge.
      </DialogPrimitive.Description>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-4">
        {!serverReady && (
          <Notice>
            The server can&apos;t process GitHub events yet. Add <code className="text-fg">SUPABASE_SECRET_KEY</code>{" "}
            to the site&apos;s environment variables and redeploy.
          </Notice>
        )}
        {loaded.kind === "loading" && <div className="h-24 animate-pulse rounded-lg bg-fg-strong/[0.03]" />}
        {loaded.kind === "error" && <Notice>{loaded.message}</Notice>}
        {loaded.kind === "ready" &&
          (integration ? (
            <Connected integration={integration} busy={busy} onSave={save} onDisconnect={disconnect} />
          ) : (
            <div className="rounded-lg border border-line px-4 py-5 text-center">
              <p className="mx-auto max-w-sm text-[13px] text-fg-muted">
                Each repository sends its pull request events to plsfix through a webhook. Connecting creates the address and
                secret you paste into GitHub.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save({ webhook_secret: newWebhookSecret(), ...defaultGithubStatuses(data.statuses) })}
                className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-md bg-brand px-3 text-[13px] font-medium text-white hover:bg-brand-hover disabled:opacity-50"
              >
                <GitPullRequest className="size-3.5" /> Connect GitHub
              </button>
            </div>
          ))}
      </div>
    </>
  );
}

function Connected({
  integration,
  busy,
  onSave,
  onDisconnect,
}: {
  integration: GithubIntegration;
  busy: boolean;
  onSave: (patch: Partial<GithubIntegration>) => Promise<boolean>;
  onDisconnect: () => Promise<void>;
}) {
  const data = useTracker();
  const { openPicker } = usePicker();
  const mod = useModKey();
  const [showSecret, setShowSecret] = useState(false);
  const [confirming, setConfirming] = useState<"disconnect" | "secret" | null>(null);
  const origin = siteOrigin();
  const payloadUrl = `${origin}/api/github/webhook/${integration.workspace_id}`;
  const local = /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(origin);
  const example = `${data.prefix}-12`;

  const copy = (text: string, what: string) => {
    void navigator.clipboard.writeText(text).then(
      () => toast(`Copied ${what}`),
      () => toast.error(`Couldn't copy the ${what}`)
    );
  };

  const pickStatus = (field: StatusField, anchor: HTMLElement) => {
    const settings = pickerSettings("status", data);
    openPicker({
      ...settings,
      options: [{ value: "", label: "Don't change the status" }, ...settings.options],
      anchor,
      selected: [integration[field] ?? ""],
      onSelect: (value) => void onSave({ [field]: value || null }),
    });
  };

  return (
    <div className="space-y-5">
      <Step number={1} title="Add a webhook to each repository">
        <p className="text-[12.5px] text-fg-muted">
          In GitHub, open the repository&apos;s <span className="text-fg">Settings → Webhooks → Add webhook</span> and fill in:
        </p>
        {local && (
          <Notice>
            GitHub can&apos;t reach {origin}. Copy the payload URL from the deployed site, or set NEXT_PUBLIC_SITE_URL.
          </Notice>
        )}
        <dl className="mt-2 divide-y divide-line overflow-hidden rounded-lg border border-line">
          <Field label="Payload URL">
            <code className="min-w-0 flex-1 truncate text-[12px] text-fg" title={payloadUrl}>
              {payloadUrl}
            </code>
            <SmallButton label="Copy payload URL" onClick={() => copy(payloadUrl, "payload URL")}>
              <Copy className="size-3.5" />
            </SmallButton>
          </Field>
          <Field label="Content type">
            <code className="text-[12px] text-fg">application/json</code>
          </Field>
          <Field label="Secret">
            <code className="min-w-0 flex-1 truncate text-[12px] text-fg">
              {showSecret ? integration.webhook_secret : "•".repeat(24)}
            </code>
            <SmallButton label={showSecret ? "Hide secret" : "Show secret"} onClick={() => setShowSecret((s) => !s)}>
              {showSecret ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </SmallButton>
            <SmallButton label="Copy secret" onClick={() => copy(integration.webhook_secret, "secret")}>
              <Copy className="size-3.5" />
            </SmallButton>
          </Field>
          <Field label="Events">
            <span className="text-[12.5px] text-fg">
              Let me select individual events → <span className="font-medium">Pull requests</span>
            </span>
          </Field>
        </dl>
        <LastEvent integration={integration} />
      </Step>

      <Step number={2} title="Mention the issue in the pull request">
        <ul className="list-disc space-y-1 pl-4 text-[12.5px] text-fg-muted">
          <li>
            Name the branch with <span className="text-fg">Copy git branch name</span> (<Kbd>{mod}</Kbd> <Kbd>Shift</Kbd>{" "}
            <Kbd>.</Kbd> on an issue), or start the title with the key, e.g. “{example} Fix login”.
          </li>
          <li>
            In the description, “Fixes {example}” works too. “Part of {example}” links the pull request without completing the
            issue.
          </li>
          <li>
            Or paste a pull request&apos;s address under <span className="text-fg">GitHub</span> in the issue&apos;s sidebar. Addresses in
            an issue&apos;s description move it only if the title also names the pull request (for example, “PR 91”).
          </li>
        </ul>
      </Step>

      <Step number={3} title="Move linked issues automatically">
        <div className="overflow-hidden rounded-lg border border-line">
          {(
            [
              ["open_status", "When a pull request is opened"],
              ["review_status", "When review is requested"],
              ["merge_status", "When a pull request is merged"],
            ] as const
          ).map(([field, label]) => (
            <div key={field} className="flex h-10 items-center gap-3 border-b border-line px-3 last:border-b-0">
              <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{label}</span>
              <button
                type="button"
                disabled={busy}
                onClick={(event) => pickStatus(field, event.currentTarget)}
                className="inline-flex h-7 max-w-[55%] items-center gap-1.5 rounded-md border border-line-strong px-2 text-[12.5px] text-fg hover:bg-fg-strong/[0.05] disabled:opacity-50"
              >
                {integration[field] ? (
                  <>
                    <StatusIcon name={integration[field]!} />
                    <span className="truncate">{integration[field]}</span>
                  </>
                ) : (
                  <span className="truncate text-fg-muted">Don&apos;t change</span>
                )}
              </button>
            </div>
          ))}
        </div>
        <p className="mt-1.5 text-[12px] text-fg-subtle">
          Issues only move forward, so a new pull request never reopens a finished issue.
        </p>
      </Step>

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        {confirming ? (
          <>
            <span className="mr-auto text-[12.5px] text-fg-muted">
              {confirming === "disconnect"
                ? "Stop processing events from GitHub? Linked pull requests stay on their issues."
                : "Every webhook will need the new secret. Generate it?"}
            </span>
            <button
              type="button"
              onClick={() => setConfirming(null)}
              className="h-7 rounded-md px-2.5 text-[12.5px] text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (confirming === "disconnect") await onDisconnect();
                else if (await onSave({ webhook_secret: newWebhookSecret() })) {
                  setShowSecret(true);
                  toast("New secret generated. Update it in GitHub.");
                }
                setConfirming(null);
              }}
              className={
                confirming === "disconnect"
                  ? "h-7 rounded-md bg-[#eb5757] px-2.5 text-[12.5px] font-medium text-white hover:bg-[#d94a4a] disabled:opacity-50"
                  : "h-7 rounded-md bg-brand px-2.5 text-[12.5px] font-medium text-white hover:bg-brand-hover disabled:opacity-50"
              }
            >
              {confirming === "disconnect" ? "Disconnect" : "Generate"}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setConfirming("disconnect")}
              className="h-7 rounded-md px-2.5 text-[12.5px] text-[#eb5757] hover:bg-[#eb5757]/10"
            >
              Disconnect
            </button>
            <div className="flex-1" />
            <button
              type="button"
              onClick={() => setConfirming("secret")}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line-strong px-2.5 text-[12.5px] text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
            >
              <RefreshCw className="size-3.5" /> New secret
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function LastEvent({ integration }: { integration: GithubIntegration }) {
  if (!integration.last_event_at) {
    return (
      <p className="mt-2 flex items-center gap-2 text-[12px] text-fg-subtle">
        <span className="size-1.5 animate-pulse rounded-full bg-[#f2c94c]" />
        Waiting for the first event. GitHub sends a ping as soon as the webhook is added.
      </p>
    );
  }
  return (
    <p className="mt-2 flex items-center gap-2 text-[12px] text-fg-subtle" suppressHydrationWarning>
      <span className="size-1.5 rounded-full bg-[#4cb782]" />
      Last event: {integration.last_event ?? "unknown"} ·{" "}
      {formatDistanceToNowStrict(new Date(integration.last_event_at), { addSuffix: true })}
    </p>
  );
}

export function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 flex items-center gap-2 text-[13px] font-medium text-fg-strong">
        <span className="flex size-[18px] items-center justify-center rounded-full bg-fg-strong/[0.08] text-[11px] text-fg-muted tabular-nums">
          {number}
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center gap-3 px-3 py-1.5">
      <dt className="w-[92px] shrink-0 text-[12px] text-fg-subtle">{label}</dt>
      <dd className="flex min-w-0 flex-1 items-center gap-1">{children}</dd>
    </div>
  );
}

export function SmallButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex size-6 shrink-0 items-center justify-center rounded text-fg-subtle hover:bg-fg-strong/[0.06] hover:text-fg"
    >
      {children}
    </button>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="mt-2 mb-3 flex items-start gap-2 rounded-lg border border-[#f2994a]/30 bg-[#f2994a]/[0.08] px-3 py-2 text-[12.5px] text-fg-muted">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-[#f2994a]" />
      <span>{children}</span>
    </p>
  );
}
