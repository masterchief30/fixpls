"use client";

import { useEffect, useState } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { formatDistanceToNowStrict } from "date-fns";
import { Bot, Copy, X } from "lucide-react";
import { siteOrigin } from "@/lib/auth-redirect";
import { createClient, usingDemoData } from "@/lib/supabase/client";
import type { ApiToken } from "@/lib/types";
import { Field, Notice, SmallButton, Step } from "./github-settings-dialog";
import { toast } from "./toaster";

type TokenRow = Pick<ApiToken, "id" | "name" | "token_prefix" | "created_at" | "last_used_at">;
const TOKEN_COLUMNS = "id, name, token_prefix, created_at, last_used_at";

type Loaded = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; tokens: TokenRow[] };

export function ApiTokensDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Popup
          data-tracker-overlay
          className="fixed top-[8vh] left-1/2 z-50 flex max-h-[84vh] w-[calc(100%-1.5rem)] max-w-[640px] -translate-x-1/2 flex-col rounded-xl border border-line-strong bg-overlay text-fg shadow-[0_24px_80px_rgba(0,0,0,0.6)] outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98]"
        >
          {open && <ApiTokens />}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function copy(text: string, what: string) {
  void navigator.clipboard.writeText(text).then(
    () => toast(`Copied ${what}`),
    () => toast.error(`Couldn't copy the ${what}`)
  );
}

function ApiTokens() {
  const [supabase] = useState(() => createClient());
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [serverReady, setServerReady] = useState(true);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  /** The token just created. It can't be read again once the dialog closes. */
  const [created, setCreated] = useState<{ id: string; token: string } | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const demo = usingDemoData();

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    void supabase
      .from("api_tokens")
      .select(TOKEN_COLUMNS)
      .order("created_at", { ascending: false })
      .then(({ data: rows, error }: { data: TokenRow[] | null; error: { message: string } | null }) => {
        if (cancelled) return;
        if (!error) setLoaded({ kind: "ready", tokens: rows ?? [] });
        else if (/(does not exist|could not find the table|schema cache)/i.test(error.message)) {
          setLoaded({ kind: "error", message: "Run supabase migration 0021_api_tokens.sql, then reopen this dialog." });
        } else setLoaded({ kind: "error", message: error.message });
      });
    // Without a token the endpoint answers 401 when it's ready, and 503 when the server isn't set up.
    void fetch("/api/mcp", { method: "POST", body: "{}" })
      .then((response) => !cancelled && setServerReady(response.status !== 503))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [supabase, demo]);

  const origin = siteOrigin();
  const endpoint = `${origin}/api/mcp`;
  const tokens = loaded.kind === "ready" ? loaded.tokens : [];
  const token = created?.token ?? "fpk_…";

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("create_api_token", { p_name: trimmed });
    setBusy(false);
    const row = data as (TokenRow & { token: string }) | null;
    if (error || !row?.token) {
      toast.error("Couldn't create the token", error?.message);
      return;
    }
    setCreated({ id: row.id, token: row.token });
    setName("");
    setLoaded({
      kind: "ready",
      tokens: [{ id: row.id, name: row.name, token_prefix: row.token_prefix, created_at: row.created_at, last_used_at: null }, ...tokens],
    });
  };

  const revoke = async (id: string) => {
    setBusy(true);
    const { error } = await supabase.from("api_tokens").delete().eq("id", id);
    setBusy(false);
    setRevoking(null);
    if (error) {
      toast.error("Couldn't revoke the token", error.message);
      return;
    }
    if (created?.id === id) setCreated(null);
    setLoaded({ kind: "ready", tokens: tokens.filter((row) => row.id !== id) });
    toast("Token revoked");
  };

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line-strong px-4 py-3">
        <Bot className="size-4 text-fg-muted" />
        <DialogPrimitive.Title className="text-[13px] font-medium text-fg-strong">API &amp; agents</DialogPrimitive.Title>
        <div className="flex-1" />
        <DialogPrimitive.Close
          aria-label="Close"
          className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-white/[0.05] hover:text-fg"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      </div>
      <DialogPrimitive.Description className="px-4 pt-3 text-[12.5px] text-fg-muted">
        Let agents and scripts read and write issues, over MCP or from the command line. A token acts as you, in every
        workspace you belong to.
      </DialogPrimitive.Description>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pt-3 pb-4">
        {demo && <Notice>API tokens need a Supabase project. This demo keeps its data in your browser.</Notice>}
        {!demo && !serverReady && (
          <Notice>
            The server can&apos;t answer API requests yet. Add <code className="text-fg">SUPABASE_SECRET_KEY</code> to the
            site&apos;s environment variables and redeploy.
          </Notice>
        )}
        {loaded.kind === "error" && <Notice>{loaded.message}</Notice>}

        <Step number={1} title="Create a token">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="What will use it? e.g. Upsy, Claude Code"
              maxLength={80}
              aria-label="Token name"
              disabled={demo || loaded.kind !== "ready"}
              className="h-8 min-w-0 flex-1 rounded-md border border-line-strong bg-panel px-3 text-[13px] text-fg-strong outline-none placeholder:text-fg-subtle focus:border-brand/60 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={busy || !name.trim() || loaded.kind !== "ready"}
              className="h-8 shrink-0 rounded-md bg-brand px-3 text-[13px] font-medium text-white hover:bg-brand-hover disabled:opacity-50"
            >
              Create token
            </button>
          </form>

          {created && (
            <div className="mt-2 rounded-lg border border-[#4cb782]/30 bg-[#4cb782]/[0.08] px-3 py-2">
              <p className="text-[12.5px] text-fg">Copy the token now. It isn&apos;t shown again.</p>
              <div className="mt-1 flex items-center gap-1">
                <code className="min-w-0 flex-1 text-[12px] break-all text-fg-strong">{created.token}</code>
                <SmallButton label="Copy token" onClick={() => copy(created.token, "token")}>
                  <Copy className="size-3.5" />
                </SmallButton>
              </div>
            </div>
          )}

          {loaded.kind === "loading" && !demo && <div className="mt-2 h-10 animate-pulse rounded-lg bg-white/[0.03]" />}
          {tokens.length > 0 && (
            <ul className="mt-2 divide-y divide-line overflow-hidden rounded-lg border border-line">
              {tokens.map((row) => (
                <li key={row.id} className="flex min-h-10 items-center gap-3 px-3 py-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] text-fg">{row.name}</p>
                    <p className="truncate text-[12px] text-fg-subtle" suppressHydrationWarning>
                      <code>{row.token_prefix}…</code> ·{" "}
                      {row.last_used_at
                        ? `used ${formatDistanceToNowStrict(new Date(row.last_used_at), { addSuffix: true })}`
                        : "never used"}
                    </p>
                  </div>
                  {revoking === row.id ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setRevoking(null)}
                        className="h-7 rounded-md px-2.5 text-[12.5px] text-fg-muted hover:bg-white/[0.05] hover:text-fg"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void revoke(row.id)}
                        className="h-7 rounded-md bg-[#eb5757] px-2.5 text-[12.5px] font-medium text-white hover:bg-[#d94a4a] disabled:opacity-50"
                      >
                        Revoke
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRevoking(row.id)}
                      className="h-7 rounded-md px-2.5 text-[12.5px] text-[#eb5757] hover:bg-[#eb5757]/10"
                    >
                      Revoke
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Step>

        <Step number={2} title="Connect an agent over MCP">
          <p className="text-[12.5px] text-fg-muted">
            Add plsfix as a remote MCP server in Upsy, Claude or any other MCP client, with these values:
          </p>
          <dl className="mt-2 divide-y divide-line overflow-hidden rounded-lg border border-line">
            <Field label="MCP endpoint">
              <code className="min-w-0 flex-1 truncate text-[12px] text-fg" title={endpoint}>
                {endpoint}
              </code>
              <SmallButton label="Copy MCP endpoint" onClick={() => copy(endpoint, "MCP endpoint")}>
                <Copy className="size-3.5" />
              </SmallButton>
            </Field>
            <Field label="API key or token">
              <span className="text-[12.5px] text-fg">The token from step 1, sent as a bearer token</span>
            </Field>
          </dl>
          <Snippet
            label="Claude Code"
            text={`claude mcp add --transport http plsfix ${endpoint} --header "Authorization: Bearer ${token}"`}
          />
        </Step>

        <Step number={3} title="Or use the command line">
          <Snippet
            label="Install (needs Node 18 or newer)"
            text={`mkdir -p ~/.local/bin && curl -fsSL ${origin}/fixpls.mjs -o ~/.local/bin/fixpls && chmod +x ~/.local/bin/fixpls`}
          />
          <Snippet label="Log in, then try it" text={`fixpls login --url ${origin} --token ${token}\nfixpls list --assignee me`} />
        </Step>
      </div>
    </>
  );
}

function Snippet({ label, text }: { label: string; text: string }) {
  return (
    <div className="mt-2">
      <p className="mb-1 text-[12px] text-fg-subtle">{label}</p>
      <div className="flex items-start gap-1 rounded-lg border border-line bg-panel px-3 py-2">
        <pre className="min-w-0 flex-1 text-[12px] break-all whitespace-pre-wrap text-fg">{text}</pre>
        <SmallButton label={`Copy: ${label}`} onClick={() => copy(text, "command")}>
          <Copy className="size-3.5" />
        </SmallButton>
      </div>
    </div>
  );
}
