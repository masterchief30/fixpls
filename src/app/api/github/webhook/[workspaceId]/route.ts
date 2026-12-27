import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { findIssueReferences, forwardStatus, pullRequestState, targetStatus } from "@/lib/github";
import { createAdminClient } from "@/lib/supabase/admin";
import { workspacePrefix } from "@/lib/tracker";
import type { GithubIntegration } from "@/lib/types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface PullRequestPayload {
  action: string;
  number: number;
  pull_request: {
    number: number;
    title: string;
    body: string | null;
    html_url: string;
    state: string;
    draft?: boolean;
    merged?: boolean;
    merged_at: string | null;
    updated_at?: string;
    head?: { ref?: string };
    user?: { login?: string };
  };
  repository: { full_name: string };
}

function validSignature(secret: string, body: string, header: string | null) {
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(body).digest("hex"));
  const given = Buffer.from(header.slice("sha256=".length));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Lets the settings dialog warn when the server can't process events. Reveals nothing else. */
export async function GET() {
  return Response.json({ serverReady: createAdminClient() !== null });
}

/** Receives pull request events from a repository's webhook (Settings → Webhooks in GitHub). */
export async function POST(request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  if (!UUID.test(workspaceId)) return Response.json({ error: "Unknown workspace" }, { status: 404 });

  const supabase = createAdminClient();
  if (!supabase) {
    return Response.json(
      { error: "GitHub isn't set up on this server: SUPABASE_SECRET_KEY is missing" },
      { status: 503 }
    );
  }

  const body = await request.text();
  const { data } = await supabase.from("github_integrations").select("*").eq("workspace_id", workspaceId).maybeSingle();
  const integration = data as GithubIntegration | null;
  if (!integration) return Response.json({ error: "GitHub isn't connected to this workspace" }, { status: 404 });

  if (!validSignature(integration.webhook_secret, body, request.headers.get("x-hub-signature-256"))) {
    return Response.json({ error: "Invalid signature. Check the webhook secret." }, { status: 401 });
  }

  // GitHub sends form-encoded payloads when the webhook's content type is set to that.
  const json = (request.headers.get("content-type") ?? "").includes("x-www-form-urlencoded")
    ? new URLSearchParams(body).get("payload")
    : body;
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(json ?? "");
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const event = request.headers.get("x-github-event") ?? "unknown";
  const repository = (payload.repository as { full_name?: string } | undefined)?.full_name;
  await supabase
    .from("github_integrations")
    .update({
      last_event_at: new Date().toISOString(),
      last_event: [event, payload.action, repository && `from ${repository}`].filter(Boolean).join(" "),
    })
    .eq("workspace_id", workspaceId);

  if (event !== "pull_request" || !payload.pull_request || !repository) {
    return Response.json({ ok: true, ignored: event });
  }

  try {
    const linked = await syncPullRequest(supabase, integration, payload as unknown as PullRequestPayload);
    return Response.json({ ok: true, linked });
  } catch (error) {
    console.error("GitHub webhook failed:", error);
    return Response.json({ error: error instanceof Error ? error.message : "Couldn't record the pull request" }, { status: 500 });
  }
}

/** Links the pull request to the issues it mentions (plus any already linked) and moves them along. */
async function syncPullRequest(supabase: SupabaseClient, integration: GithubIntegration, payload: PullRequestPayload) {
  const workspaceId = integration.workspace_id;
  const pr = payload.pull_request;
  const repository = payload.repository.full_name;
  const state = pullRequestState(pr);

  const [workspaceRes, existingRes, statusesRes] = await Promise.all([
    supabase.from("workspaces").select("name").eq("id", workspaceId).single(),
    supabase
      .from("pull_requests")
      .select("item_id, closes")
      .eq("workspace_id", workspaceId)
      // Someone may have linked it with different capitals. ilike treats % and _ as wildcards.
      .ilike("repository", repository.replace(/[\\%_]/g, "\\$&"))
      .eq("number", pr.number),
    supabase.from("statuses").select("name, sort_order").eq("workspace_id", workspaceId),
  ]);
  for (const result of [workspaceRes, existingRes, statusesRes]) {
    if (result.error) throw new Error(result.error.message);
  }
  const workspace = workspaceRes.data as { name: string } | null;
  const existing = (existingRes.data ?? []) as { item_id: string; closes: boolean }[];
  const statuses = (statusesRes.data ?? []) as { name: string; sort_order: number }[];
  if (!workspace) throw new Error("Workspace not found");

  const refs = findIssueReferences(workspacePrefix(workspace.name), {
    branch: pr.head?.ref,
    title: pr.title,
    body: pr.body,
  });
  const linkedIds = existing.map((row) => row.item_id);

  type LinkedItem = { id: string; item_number: number; status: string };
  const columns = "id, item_number, status";
  const [mentioned, alreadyLinked] = await Promise.all([
    refs.size
      ? supabase.from("items").select(columns).eq("workspace_id", workspaceId).in("item_number", [...refs.keys()])
      : null,
    linkedIds.length ? supabase.from("items").select(columns).eq("workspace_id", workspaceId).in("id", linkedIds) : null,
  ]);
  if (mentioned?.error) throw new Error(mentioned.error.message);
  if (alreadyLinked?.error) throw new Error(alreadyLinked.error.message);
  const items = new Map<string, LinkedItem>();
  for (const item of [...(mentioned?.data ?? []), ...(alreadyLinked?.data ?? [])] as LinkedItem[]) items.set(item.id, item);

  const links = [...items.values()].map((item) => {
    const closes = refs.get(item.item_number) ?? existing.find((row) => row.item_id === item.id)?.closes ?? true;
    const target = targetStatus(integration, state, payload.action, closes);
    return {
      item_id: item.id,
      closes,
      status: forwardStatus(item.status, target, statuses),
      // Left out otherwise: the database then ignores the status for links that only come from a description.
      ...(refs.has(item.item_number) && { moves_status: true }),
    };
  });

  const loggedEvent =
    payload.action === "closed" ? (state === "merged" ? "merged" : "closed") : payload.action === "reopened" ? "reopened" : null;
  // Record even unlinked PRs so a link added after the merge has current state.
  const { error } = await supabase.rpc("github_record_pull_request", {
    p_workspace_id: workspaceId,
    p_pull_request: {
      repository,
      number: pr.number,
      title: pr.title,
      url: pr.html_url,
      state,
      branch: pr.head?.ref ?? null,
      author: pr.user?.login ?? null,
      merged_at: pr.merged_at,
      updated_at: pr.updated_at,
    },
    p_links: links,
    p_event: loggedEvent,
  });
  if (error) throw new Error(error.message);
  return links.map((link) => link.item_id);
}
