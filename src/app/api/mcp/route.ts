import { authenticate } from "@/lib/api/auth";
import { TOOLS, ToolError, findTool, type ToolContext } from "@/lib/api/tools";

/**
 * A Model Context Protocol server over Streamable HTTP, for agents and the fixpls command line tool.
 * It keeps no session: every POST carries one JSON-RPC message (or a batch) and gets JSON back.
 * Callers authenticate with an API token: "Authorization: Bearer fpk_…".
 */

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const DEFAULT_PROTOCOL_VERSION = "2025-06-18";

const INSTRUCTIONS = [
  "plsfix is an issue tracker. Use it for bugs, tasks, specs and plans that shouldn't live in a repository.",
  "Issues have keys like NET-12: the workspace's key and a number. Pass a key wherever a tool takes an issue.",
  "Descriptions, comments and documents are Markdown.",
  "Plan in projects: a project groups issues towards an outcome (create_issue or update_issue with `project`), and its plans and specs are documents (create_document). An initiative tracks a company goal across projects and issues. These go by name, id or link.",
  "Break an issue into steps with sub-issues (create_issue with `parent`).",
  "Call get_workspace to learn a workspace's statuses, labels, components, owner companies, projects and members before filtering or writing with them.",
  "Templates prefill new work: list_templates and get_template, then pass `template` to create_issue, create_document or create_project. A project template also creates its documents inside the project.",
  "Handoff states sit at the top of templated documents and issue descriptions: `NEEDS HUMAN REVIEW` means do not execute yet; `READY FOR AGENT` means a person approved the scope; `AGENT WORKING` means you are executing. Finish by returning to `NEEDS HUMAN REVIEW` with evidence and a named reviewer. On issues, keep the matching label (`Needs human review`, `Agent ready`, `Agent working`) in step.",
  "Everything you do is recorded as the person who created the API token.",
].join("\n");

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function rpcResult(id: RpcRequest["id"], result: unknown) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: RpcRequest["id"], code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function siteOrigin(request: Request) {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (configured) return /^https?:\/\//i.test(configured) ? configured : `https://${configured}`;
  return new URL(request.url).origin;
}

async function callTool(ctx: ToolContext, params: RpcRequest["params"]) {
  const name = typeof params?.name === "string" ? params.name : "";
  const tool = findTool(name);
  if (!tool) return { isError: true, content: [{ type: "text", text: `Unknown tool: ${name || "(none)"}` }] };
  const args = params?.arguments;
  try {
    const result = await tool.run(ctx, args && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : {});
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (cause) {
    if (!(cause instanceof ToolError)) console.error(`Tool ${name} failed:`, cause);
    const message = cause instanceof ToolError ? cause.message : "Something went wrong on the server. Try again.";
    return { isError: true, content: [{ type: "text", text: message }] };
  }
}

/** Answers one message. Notifications (no id) get no answer. */
async function handle(ctx: ToolContext, message: RpcRequest) {
  if (!message || typeof message !== "object" || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return rpcError(message?.id, -32600, "Invalid request");
  }
  if (message.id === undefined) return null;

  switch (message.method) {
    case "initialize": {
      const requested = message.params?.protocolVersion;
      return rpcResult(message.id, {
        protocolVersion:
          typeof requested === "string" && PROTOCOL_VERSIONS.includes(requested) ? requested : DEFAULT_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "plsfix", title: "plsfix", version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return rpcResult(message.id, {});
    case "tools/list":
      return rpcResult(message.id, {
        tools: TOOLS.map((tool) => ({
          name: tool.name,
          title: tool.title,
          description: tool.description,
          inputSchema: tool.inputSchema,
          annotations: {
            title: tool.title,
            readOnlyHint: tool.readOnly,
            destructiveHint: tool.destructive ?? false,
            openWorldHint: false,
          },
        })),
      });
    case "tools/call":
      return rpcResult(message.id, await callTool(ctx, message.params));
    default:
      return rpcError(message.id, -32601, `Method not found: ${message.method}`);
  }
}

export async function POST(request: Request) {
  const auth = await authenticate(request);
  if (!auth.ok) {
    return Response.json(rpcError(null, -32001, auth.message), {
      status: auth.status,
      headers: auth.status === 401 ? { "WWW-Authenticate": 'Bearer realm="plsfix"' } : undefined,
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(rpcError(null, -32700, "Parse error"), { status: 400 });
  }

  const ctx: ToolContext = { supabase: auth.supabase, userId: auth.userId, origin: siteOrigin(request) };
  if (Array.isArray(body)) {
    if (body.length === 0) return Response.json(rpcError(null, -32600, "Invalid request"), { status: 400 });
    const answers = (await Promise.all(body.map((message) => handle(ctx, message as RpcRequest)))).filter(Boolean);
    return answers.length > 0 ? Response.json(answers) : new Response(null, { status: 202 });
  }
  const answer = await handle(ctx, body as RpcRequest);
  return answer ? Response.json(answer) : new Response(null, { status: 202 });
}

/** There's no server-to-client stream, and no session to end. */
function methodNotAllowed() {
  return Response.json(rpcError(null, -32000, "Method not allowed. POST JSON-RPC messages to this endpoint."), {
    status: 405,
    headers: { Allow: "POST" },
  });
}

export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;
