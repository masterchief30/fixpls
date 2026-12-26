#!/usr/bin/env node
// fixpls: the plsfix issue tracker from the command line. Needs Node 18.3 or newer, nothing else.
// It calls the same tools as the MCP endpoint (/api/mcp), with a personal API token.

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

const HELP = `fixpls: the plsfix issue tracker from the command line

Usage
  fixpls login [--url <site>] [--token <token>]   Save the site's address and an API token
  fixpls workspaces                               Your workspaces, and who the token acts as
  fixpls workspace                                Statuses, labels and members of a workspace
  fixpls list [text]                              List or search issues (open ones by default)
  fixpls show <issue>                             An issue with its description and comments
  fixpls create <title>                           Create an issue
  fixpls update <issue>                           Change an issue
  fixpls comment <issue> [text]                   Comment on an issue
  fixpls link <issue> <relation> <other>          relation: blocks, blocked_by, related, duplicate_of
  fixpls unlink <issue> <other>                   Remove the relations between two issues
  fixpls label <name> [--color <hex>]             Add a label to a workspace (admins)
  fixpls tools                                    The tools the server offers
  fixpls call <tool> [json]                       Call a tool with JSON arguments

Options
  -w, --workspace <name>     Workspace name or key. Only needed when you belong to several.
      --json                 Print the server's JSON instead of text
  -d, --description <text>   Description, in Markdown (create, update)
  -f, --file <path>          Read the description or comment from a file; "-" reads standard input
  -s, --status <name>        Status (create, update); repeat it to filter by several (list)
  -p, --priority <level>     urgent, high, medium, low or none
  -a, --assignee <who>       "me", an email or a name; "none" for unassigned
  -l, --label <name>         Label; "none" for no label
      --parent <issue>       Parent issue; "none" to detach
      --due <date>           Due date as YYYY-MM-DD; "none" to clear
      --title <text>         New title (update)
      --archive, --restore   Archive or restore an issue (update)
      --state <state>        open, done or all (list)
      --archived             List archived issues (list)
      --sort <order>         updated, created, number or due (list)
      --limit <n>            How many issues to list (default 50)
      --no-comments          Leave comments out (show)

An issue is a key like NET-12. Create a token in plsfix under "API & agents" in the sidebar.
FIXPLS_URL and FIXPLS_TOKEN override the saved login.

Examples
  fixpls list --assignee me
  fixpls create "Spec: CSV export" --label Spec --file spec.md
  fixpls update NET-12 --status "In progress" --assignee me
  git diff | fixpls comment NET-12 --file -`;

const CONFIG_PATH = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "fixpls", "config.json");

function fail(message) {
  console.error(`fixpls: ${message}`);
  process.exit(1);
}

function readConfig() {
  try {
    return JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
  } catch {
    return {};
  }
}

function endpointOf(url) {
  const trimmed = url.trim().replace(/\/+$/, "");
  const scheme = /^(localhost|127\.0\.0\.1)(:|\/|$)/.test(trimmed) ? "http" : "https";
  const full = /^https?:\/\//i.test(trimmed) ? trimmed : `${scheme}://${trimmed}`;
  return full.endsWith("/api/mcp") ? full : `${full}/api/mcp`;
}

function credentials() {
  const config = readConfig();
  const url = process.env.FIXPLS_URL || config.url;
  const token = process.env.FIXPLS_TOKEN || config.token;
  if (!url || !token) fail('not logged in. Run "fixpls login", or set FIXPLS_URL and FIXPLS_TOKEN.');
  return { endpoint: endpointOf(url), token };
}

async function rpc({ endpoint, token }, method, params) {
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  } catch (cause) {
    fail(`couldn't reach ${endpoint}: ${cause.cause?.message ?? cause.message}`);
  }
  let body;
  try {
    body = await response.json();
  } catch {
    fail(`${endpoint} answered ${response.status} without JSON. Is the address right?`);
  }
  if (body.error) fail(body.error.message);
  return body.result;
}

/** Calls a tool and returns its result, parsed. Tool errors end the program. */
async function call(creds, name, args) {
  const result = await rpc(creds, "tools/call", { name, arguments: args });
  const text = result?.content?.[0]?.text ?? "";
  if (result?.isError) fail(text);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function readStdin() {
  return readFileSync(0, "utf8");
}

// ---------------------------------------------------------------------------
// Text output
// ---------------------------------------------------------------------------

function pad(text, width) {
  return text.length >= width ? text : text + " ".repeat(width - text.length);
}

function name(person) {
  return person ? person.replace(/\s*<.*>$/, "") : "";
}

function printIssues(result) {
  if (result.issues.length === 0) return console.log("No issues.");
  const widths = ["key", "status", "priority"].map((field) => Math.max(...result.issues.map((issue) => (issue[field] ?? "").length)));
  for (const issue of result.issues) {
    const extras = [
      issue.assignee && `@${name(issue.assignee)}`,
      issue.label && `[${issue.label}]`,
      issue.due_date && `due ${issue.due_date}`,
      issue.parent && `in ${issue.parent}`,
    ].filter(Boolean);
    const cells = ["key", "status", "priority"].map((field, i) => pad(issue[field] ?? "", widths[i]));
    console.log([...cells, issue.title, ...(extras.length ? [`(${extras.join(", ")})`] : [])].join("  ").trimEnd());
  }
  const shown = result.offset + result.issues.length;
  if (result.total > shown) console.log(`\n${shown} of ${result.total}. Pass --limit for more.`);
}

function printIssue(issue) {
  console.log(`${issue.key}  ${issue.title}`);
  const line = (label, value) => value && console.log(`${pad(label, 11)}${value}`);
  line("Status", issue.status + (issue.archived ? " (archived)" : ""));
  line("Priority", issue.priority);
  line("Assignee", issue.assignee);
  line("Label", issue.label);
  line("Component", issue.component);
  line("Due", issue.due_date);
  line("Parent", issue.parent && `${issue.parent.key}  ${issue.parent.title}`);
  line("Created", `${issue.created_at?.slice(0, 10)} by ${name(issue.created_by) || "someone"}`);
  line("Link", issue.url);
  if (issue.description) console.log(`\n${issue.description}`);
  const section = (title, rows, format) => {
    if (!rows?.length) return;
    console.log(`\n${title}`);
    for (const row of rows) console.log(`  ${format(row)}`);
  };
  section("Sub-issues", issue.sub_issues, (sub) => `${sub.key}  ${sub.status}  ${sub.title}`);
  section("Relations", issue.relations, (rel) => `${rel.relation.replace(/_/g, " ")} ${rel.key}  ${rel.status}  ${rel.title}`);
  section("Pull requests", issue.pull_requests, (pr) => `${pr.repository}#${pr.number}  ${pr.state}  ${pr.title}`);
  for (const comment of issue.comments ?? []) {
    console.log(`\n--- ${name(comment.author) || "Someone"}, ${comment.created_at.slice(0, 16).replace("T", " ")}`);
    console.log(comment.body);
  }
}

function printWorkspace(ws) {
  console.log(`${ws.name} (${ws.key})  ${ws.url}`);
  console.log(`Statuses    ${ws.statuses.map((status) => status.name).join(", ")}`);
  console.log(`Labels      ${ws.labels.join(", ") || "none"}`);
  if (ws.components.length) console.log(`Components  ${ws.components.join(", ")}`);
  console.log("Members");
  for (const member of ws.members) {
    console.log(`  ${[member.name, `<${member.email}>`, member.role, member.you && "(you)"].filter(Boolean).join(" ")}`);
  }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

async function login(options) {
  const config = readConfig();
  let url = options.url || process.env.FIXPLS_URL;
  let token = options.token || process.env.FIXPLS_TOKEN;
  if (!url || !token) {
    if (!process.stdin.isTTY) fail("pass --url and --token");
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    if (!url) url = (await prompt.question(`Site address${config.url ? ` [${config.url}]` : ""}: `)).trim() || config.url;
    if (!token) token = (await prompt.question("API token (fpk_…): ")).trim();
    prompt.close();
  }
  if (!url || !token) fail("a site address and a token are both needed");
  const creds = { endpoint: endpointOf(url), token };
  const who = await call(creds, "list_workspaces", {});
  mkdirSync(dirname(CONFIG_PATH), { recursive: true });
  writeFileSync(CONFIG_PATH, `${JSON.stringify({ url: creds.endpoint.replace(/\/api\/mcp$/, ""), token }, null, 2)}\n`, { mode: 0o600 });
  chmodSync(CONFIG_PATH, 0o600);
  const workspaces = who.workspaces.map((ws) => `${ws.name} (${ws.key})`).join(", ") || "no workspaces";
  console.log(`Logged in as ${who.acting_as.name ?? who.acting_as.email}: ${workspaces}`);
  console.log(`Saved to ${CONFIG_PATH}`);
}

/** The description or comment text: --file wins, then the flag or positional. */
function bodyText(options, inline) {
  if (options.file === "-") return readStdin();
  if (options.file) {
    if (!existsSync(options.file)) fail(`no file ${options.file}`);
    return readFileSync(options.file, "utf8");
  }
  return inline;
}

function issueFields(options) {
  const fields = {
    status: options.status?.[0],
    priority: options.priority,
    assignee: options.assignee,
    label: options.label,
    parent: options.parent,
    due_date: options.due,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        workspace: { type: "string", short: "w" },
        json: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        description: { type: "string", short: "d" },
        file: { type: "string", short: "f" },
        status: { type: "string", short: "s", multiple: true },
        priority: { type: "string", short: "p" },
        assignee: { type: "string", short: "a" },
        label: { type: "string", short: "l" },
        parent: { type: "string" },
        due: { type: "string" },
        title: { type: "string" },
        archive: { type: "boolean" },
        restore: { type: "boolean" },
        state: { type: "string" },
        archived: { type: "boolean" },
        sort: { type: "string" },
        limit: { type: "string" },
        "no-comments": { type: "boolean" },
        color: { type: "string" },
        url: { type: "string" },
        token: { type: "string" },
      },
    });
  } catch (cause) {
    fail(`${cause.message}\nRun "fixpls help" for usage.`);
  }
  const { values: options, positionals } = parsed;
  const [command, ...rest] = positionals;
  if (!command || command === "help" || options.help) return console.log(HELP);
  if (command === "login") return login(options);

  const creds = credentials();
  const workspace = options.workspace ? { workspace: options.workspace } : {};
  const need = (value, what) => value ?? fail(`${command} needs ${what}. Run "fixpls help" for usage.`);
  const out = (result, print) => (options.json || typeof result === "string" ? console.log(typeof result === "string" ? result : JSON.stringify(result, null, 2)) : print(result));

  switch (command) {
    case "workspaces":
    case "whoami": {
      const result = await call(creds, "list_workspaces", {});
      return out(result, (r) => {
        console.log(`Acting as ${[r.acting_as.name, r.acting_as.email && `<${r.acting_as.email}>`].filter(Boolean).join(" ")}`);
        for (const ws of r.workspaces) console.log(`${pad(ws.key, 5)} ${ws.name}  (${ws.role})  ${ws.url}`);
      });
    }
    case "workspace":
      return out(await call(creds, "get_workspace", rest[0] ? { workspace: rest[0] } : workspace), printWorkspace);
    case "list":
    case "ls": {
      const args = { ...workspace, ...issueFields(options) };
      if (options.status) args.status = options.status;
      if (rest.length) args.query = rest.join(" ");
      if (options.state) args.state = options.state;
      if (options.archived) args.archived = true;
      if (options.sort) args.sort = options.sort;
      if (options.limit) args.limit = Number(options.limit);
      delete args.due_date;
      return out(await call(creds, "list_issues", args), printIssues);
    }
    case "show":
    case "get": {
      const args = { ...workspace, issue: need(rest[0], "an issue, like NET-12") };
      if (options["no-comments"]) args.comments = false;
      return out(await call(creds, "get_issue", args), printIssue);
    }
    case "create":
    case "new": {
      const args = { ...workspace, ...issueFields(options), title: need(rest.length ? rest.join(" ") : options.title, "a title") };
      const description = bodyText(options, options.description);
      if (description !== undefined) args.description = description;
      return out(await call(creds, "create_issue", args), (issue) => console.log(`Created ${issue.key}  ${issue.title}\n${issue.url}`));
    }
    case "update":
    case "edit": {
      const args = { ...workspace, ...issueFields(options), issue: need(rest[0], "an issue, like NET-12") };
      if (options.title) args.title = options.title;
      const description = bodyText(options, options.description);
      if (description !== undefined) args.description = description;
      if (options.archive) args.archived = true;
      if (options.restore) args.archived = false;
      return out(await call(creds, "update_issue", args), printIssue);
    }
    case "comment": {
      const body = bodyText(options, rest.length > 1 ? rest.slice(1).join(" ") : undefined);
      const args = { ...workspace, issue: need(rest[0], "an issue, like NET-12"), body: need(body, "the comment's text") };
      return out(await call(creds, "add_comment", args), (r) => console.log(`Commented on ${r.issue}\n${r.url}`));
    }
    case "link": {
      const args = { ...workspace, issue: need(rest[0], "an issue"), relation: need(rest[1], "a relation"), other: need(rest[2], "the other issue") };
      return out(await call(creds, "link_issues", args), printIssue);
    }
    case "unlink": {
      const args = { ...workspace, issue: need(rest[0], "an issue"), other: need(rest[1], "the other issue") };
      return out(await call(creds, "unlink_issues", args), (r) => console.log(`Removed ${r.removed} relation${r.removed === 1 ? "" : "s"}`));
    }
    case "label": {
      const args = { ...workspace, name: need(rest.length ? rest.join(" ") : undefined, "a name") };
      if (options.color) args.color = options.color;
      return out(await call(creds, "create_label", args), (r) => console.log(`${r.created ? "Added" : "Already there:"} ${r.label}`));
    }
    case "tools": {
      const { tools } = await rpc(creds, "tools/list", {});
      if (options.json) return console.log(JSON.stringify(tools, null, 2));
      for (const tool of tools) console.log(`${pad(tool.name, 16)} ${tool.description}`);
      return;
    }
    case "call": {
      let args = {};
      const raw = rest[1] === "-" ? readStdin() : rest[1];
      if (raw) {
        try {
          args = JSON.parse(raw);
        } catch {
          fail("the arguments aren't valid JSON");
        }
      }
      const result = await call(creds, need(rest[0], "a tool name"), args);
      return console.log(typeof result === "string" ? result : JSON.stringify(result, null, 2));
    }
    default:
      fail(`unknown command "${command}". Run "fixpls help" for usage.`);
  }
}

await main();
