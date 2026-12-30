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

  fixpls projects                                 List projects (unfinished ones by default)
  fixpls project <project>                        A project with its overview, documents and issues
  fixpls create-project <name>                    Create a project
  fixpls update-project <project>                 Change a project
  fixpls link-projects <project> <rel> <other>    rel: blocks, blocked_by
  fixpls unlink-projects <project> <other>        Remove the dependency between two projects
  fixpls docs [text]                              List or search documents
  fixpls doc <title>                              A document's text
  fixpls create-doc <title>                       Write a document
  fixpls update-doc <title>                       Rename, move or rewrite a document
  fixpls initiatives                              List initiatives (unfinished ones by default)
  fixpls initiative <initiative>                  An initiative with its projects and issues
  fixpls create-initiative <name>                 Create an initiative
  fixpls update-initiative <name>                 Change an initiative, or what it links

  fixpls templates [kind]                         List templates (issue, document or project)
  fixpls template <name>                          One template in full
  fixpls create-template <name> --kind <kind>     Create a template
  fixpls update-template <name> --kind <kind>     Change a template
  fixpls delete-template <name> [--kind <kind>]   Delete a template

  fixpls skill                                    Print the agent skill for this site
  fixpls install-skill [--dir <skills-dir>]       Install the skill for Claude Code (or another skills folder)

  fixpls tools                                    The tools the server offers
  fixpls call <tool> [json]                       Call a tool with JSON arguments

Options
  -w, --workspace <name>     Workspace name or key. Only needed when you belong to several.
      --json                 Print the server's JSON instead of text
  -d, --description <text>   Description, or a document's text, in Markdown (create, update)
  -f, --file <path>          Read that text, or a comment, from a file; "-" reads standard input
  -s, --status <name>        Status (create, update); repeat it to filter by several (list)
  -p, --priority <level>     urgent, high, medium, low or none
  -a, --assignee <who>       "me", an email or a name; "none" for unassigned
      --owner <name>         Owner company of an issue, or an initiative's owner; "none" to clear an issue's owner
      --component <name>     Component of an issue or issue template, or "none"
  -l, --label <name>         Label; "none" for no label
      --project <project>    Project of an issue or document (name, id or link); "none" to take it out
      --parent <issue>       Parent issue; "none" to detach
      --due <date>           Due date as YYYY-MM-DD; "none" to clear
      --title <text>         New title or name (update)
      --archive, --restore   Archive or restore an issue (update)
      --state <state>        open, done or all (list, projects, initiatives)
      --archived             List archived issues (list)
      --sort <order>         updated, created, number or due (list)
      --limit <n>            How many issues to list (default 50)
      --no-comments          Leave comments out (show)
      --template <name>      Fill defaults from a template (create, create-doc, create-project)

Template options
      --kind <kind>          issue, document or project
      --name <text>          New template name (update-template)
      --doc <title>=<file>   A project template's document; repeat for several. Use title alone for an empty document.
      --documents <file>     A project template's documents as a JSON list of { "title", "content" }

Planning options
      --summary <text>       One line about a project or initiative, shown in lists
      --lead <who>           A project's lead
      --add-contributor <who>, --remove-contributor <who>
                             Contributors of a project, besides the people assigned to its issues; repeat for several
      --add-blocked-by <project>, --remove-blocked-by <project>
                             Prerequisite projects (name, id or link) that must complete before this one; repeat for several
      --start <date>         A project's start date
      --target <date>        Target date of a project or initiative
      --initiative <name>    Initiative of a document; "none" to take it out
      --version <n>          The version a document's new text is based on (update-doc)
      --add-project <project>, --remove-project <project>, --add-issue <issue>, --remove-issue <issue>
                             What an initiative links; projects by name, id or link; repeat for several

Projects use project health: on_track, at_risk or off_track; initiatives are planned, active or completed.
An issue is a key like NET-12. Projects, documents and initiatives go by name, id or link. Create a token in plsfix under "API & agents" in your settings (your name at the bottom of the sidebar).
FIXPLS_URL and FIXPLS_TOKEN override the saved login.

Examples
  fixpls list --assignee me
  fixpls create "Spec: CSV export" --label Spec --file spec.md
  fixpls update NET-12 --status "In progress" --assignee me
  git diff | fixpls comment NET-12 --file -
  fixpls create-doc "Launch plan" --project "Billing" --file plan.md
  fixpls create-template "Spec" --kind document --file spec.md
  fixpls create-template "Launch" --kind project --file overview.md --doc "Spec=spec.md" --doc "Launch plan=plan.md"
  fixpls create-project "Billing v2" --template "Launch"
  fixpls create-doc "CSV export spec" --template "Spec" --project "Billing"
  fixpls install-skill`;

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
      issue.owner && `owner ${issue.owner}`,
      issue.label && `[${issue.label}]`,
      issue.component && `component ${issue.component}`,
      issue.due_date && `due ${issue.due_date}`,
      issue.project && `project ${issue.project}`,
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
  line("Owner", issue.owner);
  line("Label", issue.label);
  line("Component", issue.component);
  line("Project", issue.project);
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
  section("GitHub issues", issue.github_issues, (row) => `${row.repository}#${row.number}  ${row.url}`);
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
  if (ws.owners?.length) console.log(`Owners      ${ws.owners.join(", ")}`);
  if (ws.projects?.length) console.log(`Projects    ${ws.projects.join(", ")}`);
  console.log("Members");
  for (const member of ws.members) {
    console.log(`  ${[member.name, `<${member.email}>`, member.role, member.you && "(you)"].filter(Boolean).join(" ")}`);
  }
}

function progressText(progress) {
  return `${progress.done}/${progress.total}`;
}

/** Projects or initiatives, one a line. */
function printPlans(rows, none) {
  if (rows.length === 0) return console.log(none);
  const widths = [Math.max(...rows.map((row) => row.status.length)), Math.max(...rows.map((row) => progressText(row.progress).length))];
  for (const row of rows) {
    const person = row.lead ?? row.owner;
    const extras = [
      row.blocked && "blocked",
      person && `@${name(person)}`,
      row.start_date && `start ${row.start_date}`,
      row.target_date && `target ${row.target_date}`,
    ].filter(Boolean);
    const cells = [pad(row.status, widths[0]), pad(progressText(row.progress), widths[1]), row.name];
    console.log([...cells, ...(extras.length ? [`(${extras.join(", ")})`] : [])].join("  "));
  }
}

/** A project or an initiative in full. */
function printPlan(plan) {
  console.log(plan.name);
  if (plan.summary) console.log(plan.summary);
  const line = (label, value) => value && console.log(`${pad(label, 14)}${value}`);
  line("ID", plan.id);
  line("Status", plan.status + (plan.blocked ? " (blocked)" : ""));
  line("Progress", `${progressText(plan.progress)} issues done`);
  line("Lead", plan.lead);
  line("Contributors", plan.contributors?.map((person) => name(person.member)).join(", "));
  line("Owner", plan.owner);
  line("Start", plan.start_date);
  line("Target", plan.target_date);
  line("Initiatives", plan.initiatives?.join(", "));
  line("Link", plan.url);
  if (plan.description) console.log(`\n${plan.description}`);
  if (plan.blocked_by?.length) {
    console.log("\nBlocked by");
    for (const dep of plan.blocked_by) {
      const state = dep.complete ? "complete" : progressText(dep.progress);
      console.log(`  ${dep.status}  ${state}  ${dep.name}${dep.target_date ? `  (target ${dep.target_date})` : ""}`);
    }
  }
  if (plan.blocking?.length) {
    console.log("\nBlocking");
    for (const dep of plan.blocking) {
      const state = dep.complete ? "complete" : progressText(dep.progress);
      console.log(`  ${dep.status}  ${state}  ${dep.name}${dep.start_date ? `  (start ${dep.start_date})` : ""}`);
    }
  }
  if (plan.documents?.length) {
    console.log("\nDocuments");
    for (const doc of plan.documents) console.log(`  ${doc.title}`);
  }
  if (plan.projects?.length) {
    console.log("\nProjects");
    for (const project of plan.projects) console.log(`  ${project.status}  ${progressText(project.progress)}  ${project.name}`);
  }
  if (plan.issues?.length) {
    console.log("\nIssues");
    for (const issue of plan.issues) console.log(`  ${issue.key}  ${issue.status}  ${issue.title}`);
    if (plan.issues_not_shown) console.log(`  and ${plan.issues_not_shown} more`);
  }
}

function printDocuments(result) {
  if (result.documents.length === 0) return console.log("No documents.");
  for (const doc of result.documents) {
    const place = doc.project ?? doc.initiative;
    console.log(`${doc.updated_at.slice(0, 10)}  ${doc.title}${place ? `  (${place})` : ""}`);
  }
  const shown = result.offset + result.documents.length;
  if (result.total > shown) console.log(`\n${shown} of ${result.total}. Pass --limit for more.`);
}

function printDocument(doc) {
  console.log(doc.title);
  const place = doc.project ? `project ${doc.project}` : doc.initiative ? `initiative ${doc.initiative}` : null;
  console.log([place, `version ${doc.version}`, `edited ${doc.updated_at.slice(0, 10)} by ${name(doc.updated_by) || "someone"}`].filter(Boolean).join(", "));
  console.log(`ID    ${doc.id}`);
  console.log(doc.url);
  if (doc.content) console.log(`\n${doc.content}`);
}

function printTemplates(result) {
  if (result.templates.length === 0) return console.log("No templates.");
  const kindWidth = Math.max(...result.templates.map((template) => template.kind.length));
  for (const template of result.templates) {
    const details = [
      template.title,
      template.status,
      template.priority,
      template.label && `[${template.label}]`,
      template.summary,
      template.documents?.length && `${template.documents.length} document${template.documents.length === 1 ? "" : "s"}`,
    ].filter(Boolean);
    console.log([pad(template.kind, kindWidth), template.name, details.length ? `— ${details.join(" · ")}` : ""].join("  ").trimEnd());
  }
}

function printTemplate(template) {
  console.log(`${template.name}  (${template.kind} template)`);
  const line = (label, value) => value && console.log(`${pad(label, 12)}${value}`);
  line("Title", template.title);
  line("Status", template.status);
  line("Priority", template.priority);
  line("Label", template.label);
  line("Component", template.component);
  line("Summary", template.summary);
  line("Updated", template.updated_at?.slice(0, 10));
  if (template.description) console.log(`\n${template.description}`);
  if (template.content) console.log(`\n${template.content}`);
  for (const doc of template.documents ?? []) {
    console.log(`\n--- ${doc.title}`);
    if (doc.content) console.log(doc.content);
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

function siteOrigin(options) {
  const config = readConfig();
  const url = options.url || process.env.FIXPLS_URL || config.url;
  if (!url) fail('not logged in. Run "fixpls login", or set FIXPLS_URL.');
  return endpointOf(url).replace(/\/api\/mcp$/, "");
}

async function fetchSkill(options) {
  const origin = siteOrigin(options);
  let response;
  try {
    response = await fetch(`${origin}/api/skill`);
  } catch (cause) {
    fail(`couldn't reach ${origin}: ${cause.cause?.message ?? cause.message}`);
  }
  if (!response.ok) fail(`${origin} answered ${response.status} for the skill. Is the site up to date?`);
  return response.text();
}

async function printSkill(options) {
  console.log(await fetchSkill(options));
}

async function installSkill(options) {
  const text = await fetchSkill(options);
  const root = options.dir || join(homedir(), ".claude", "skills");
  const dir = join(root, "plsfix");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "SKILL.md");
  writeFileSync(path, text);
  console.log(`Installed the plsfix skill at ${path}`);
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
    owner: options.owner,
    component: options.component,
    label: options.label,
    project: options.project,
    parent: options.parent,
    due_date: options.due,
  };
  return given(fields);
}

function given(fields) {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

function templateKind(options, required) {
  const kind = options.kind?.toLowerCase();
  if (!kind) {
    if (required) fail('pass --kind issue, document or project');
    return undefined;
  }
  if (!["issue", "document", "project"].includes(kind)) fail("--kind must be issue, document or project");
  return kind;
}

/** --doc "Title=file.md" repeated, or --documents file.json. */
function templateDocuments(options) {
  if (options.doc?.length && options.documents !== undefined) fail("use either --doc or --documents, not both");
  if (options.documents !== undefined) {
    const raw = existsSync(options.documents) ? readFileSync(options.documents, "utf8") : options.documents;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      fail("--documents must be a file of JSON, or JSON itself: a list of { \"title\", \"content\" }");
    }
    if (!Array.isArray(parsed)) fail("--documents must be a JSON list of { \"title\", \"content\" }");
    return parsed;
  }
  if (!options.doc?.length) return undefined;
  return options.doc.map((spec) => {
    const split = spec.indexOf("=");
    if (split === -1) return { title: spec.trim(), content: "" };
    const title = spec.slice(0, split).trim();
    if (!title) fail('--doc needs a title, like "Spec=spec.md"');
    const file = spec.slice(split + 1);
    if (file === "-") return { title, content: readStdin() };
    if (!existsSync(file)) fail(`no file ${file}`);
    return { title, content: readFileSync(file, "utf8") };
  });
}

/** The fields create-template and update-template send, chosen by kind. */
function templateFields(kind, options) {
  if (!kind) return given({ title: options.title, summary: options.summary });
  const text = bodyText(options, options.description);
  const fields = { kind };
  if (options.name !== undefined) fields.name = options.name;
  if (kind === "issue") {
    if (options.title !== undefined) fields.title = options.title;
    if (text !== undefined) fields.description = text;
    if (options.status) fields.status = options.status[0];
    if (options.priority !== undefined) fields.priority = options.priority;
    if (options.label !== undefined) fields.label = options.label;
    if (options.component !== undefined) fields.component = options.component;
  } else if (kind === "document") {
    if (options.title !== undefined) fields.title = options.title;
    if (text !== undefined) fields.content = text;
  } else {
    if (options.summary !== undefined) fields.summary = options.summary;
    if (text !== undefined) fields.description = text;
    const documents = templateDocuments(options);
    if (documents !== undefined) fields.documents = documents;
  }
  return given(fields);
}

/** The options create-project, update-project, create-initiative and update-initiative take. */
function planFields(options) {
  return given({
    summary: options.summary,
    description: bodyText(options, options.description),
    status: options.status?.[0],
    lead: options.lead,
    add_contributors: options["add-contributor"],
    remove_contributors: options["remove-contributor"],
    add_blocked_by: options["add-blocked-by"],
    remove_blocked_by: options["remove-blocked-by"],
    owner: options.owner,
    start_date: options.start,
    target_date: options.target,
    add_projects: options["add-project"],
    remove_projects: options["remove-project"],
    add_issues: options["add-issue"],
    remove_issues: options["remove-issue"],
  });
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
        project: { type: "string" },
        parent: { type: "string" },
        summary: { type: "string" },
        lead: { type: "string" },
        "add-contributor": { type: "string", multiple: true },
        "remove-contributor": { type: "string", multiple: true },
        "add-blocked-by": { type: "string", multiple: true },
        "remove-blocked-by": { type: "string", multiple: true },
        owner: { type: "string" },
        start: { type: "string" },
        target: { type: "string" },
        initiative: { type: "string" },
        version: { type: "string" },
        "add-project": { type: "string", multiple: true },
        "remove-project": { type: "string", multiple: true },
        "add-issue": { type: "string", multiple: true },
        "remove-issue": { type: "string", multiple: true },
        due: { type: "string" },
        title: { type: "string" },
        name: { type: "string" },
        kind: { type: "string" },
        template: { type: "string" },
        component: { type: "string" },
        doc: { type: "string", multiple: true },
        documents: { type: "string" },
        dir: { type: "string" },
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
  if (command === "skill") return printSkill(options);
  if (command === "install-skill") return installSkill(options);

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
      const title = rest.length ? rest.join(" ") : options.title;
      if (!title && !options.template) fail('create needs a title or --template. Run "fixpls help" for usage.');
      const args = { ...workspace, ...issueFields(options), ...given({ title, template: options.template }) };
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
    case "projects":
    case "initiatives": {
      const args = { ...workspace, ...given({ state: options.state, status: options.status?.[0] }) };
      return out(await call(creds, `list_${command}`, args), (r) => printPlans(r[command], `No ${command}.`));
    }
    case "project":
    case "initiative": {
      const args = {
        ...workspace,
        [command]: need(rest.length ? rest.join(" ") : undefined, `a ${command} (name, id or link)`),
      };
      return out(await call(creds, `get_${command}`, args), printPlan);
    }
    case "create-project":
    case "create-initiative": {
      const args = { ...workspace, ...planFields(options), name: need(rest.length ? rest.join(" ") : options.title, "a name") };
      if (command === "create-project" && options.template) args.template = options.template;
      return out(await call(creds, command.replace("-", "_"), args), (plan) => console.log(`Created ${plan.name}\n${plan.url}`));
    }
    case "update-project":
    case "update-initiative": {
      const kind = command.slice("update-".length);
      const args = {
        ...workspace,
        ...planFields(options),
        [kind]: need(rest.length ? rest.join(" ") : undefined, `a ${kind} (name, id or link)`),
      };
      if (options.title) args.name = options.title;
      return out(await call(creds, `update_${kind}`, args), printPlan);
    }
    case "link-projects": {
      const args = {
        ...workspace,
        project: need(rest[0], "a project"),
        relation: need(rest[1], "blocks or blocked_by"),
        other: need(rest[2], "the other project"),
      };
      return out(await call(creds, "link_projects", args), printPlan);
    }
    case "unlink-projects": {
      const args = {
        ...workspace,
        project: need(rest[0], "a project"),
        other: need(rest[1], "the other project"),
      };
      return out(await call(creds, "unlink_projects", args), (r) =>
        console.log(`Removed ${r.removed} dependenc${r.removed === 1 ? "y" : "ies"}`)
      );
    }
    case "docs": {
      const args = { ...workspace, ...given({ project: options.project, initiative: options.initiative }) };
      if (rest.length) args.query = rest.join(" ");
      if (options.limit) args.limit = Number(options.limit);
      return out(await call(creds, "list_documents", args), printDocuments);
    }
    case "doc": {
      const args = { ...workspace, document: need(rest.length ? rest.join(" ") : undefined, "a title") };
      return out(await call(creds, "get_document", args), printDocument);
    }
    case "create-doc": {
      const title = rest.length ? rest.join(" ") : options.title;
      if (!title && !options.template) fail('create-doc needs a title or --template. Run "fixpls help" for usage.');
      const fields = given({
        project: options.project,
        initiative: options.initiative,
        content: bodyText(options, options.description),
        template: options.template,
        title,
      });
      const args = { ...workspace, ...fields };
      return out(await call(creds, "create_document", args), (doc) => console.log(`Created ${doc.title}\n${doc.url}`));
    }
    case "update-doc": {
      const content = bodyText(options, options.description);
      if (content !== undefined && !options.version) fail('new text needs --version <n>, the version "fixpls doc" shows');
      const args = {
        ...workspace,
        ...given({ title: options.title, project: options.project, initiative: options.initiative, content }),
        ...(content !== undefined ? { version: Number(options.version) } : {}),
        document: need(rest.length ? rest.join(" ") : undefined, "a title"),
      };
      return out(await call(creds, "update_document", args), (doc) => console.log(`Saved ${doc.title} (version ${doc.version})\n${doc.url}`));
    }
    case "templates": {
      const args = { ...workspace, ...given({ kind: options.kind ?? rest[0] }) };
      return out(await call(creds, "list_templates", args), printTemplates);
    }
    case "template": {
      const args = {
        ...workspace,
        ...given({ kind: options.kind }),
        template: need(rest.length ? rest.join(" ") : undefined, "a template name"),
      };
      return out(await call(creds, "get_template", args), printTemplate);
    }
    case "create-template": {
      const kind = templateKind(options, true);
      const args = {
        ...workspace,
        ...templateFields(kind, options),
        kind,
        name: need(options.name ?? (rest.length ? rest.join(" ") : undefined), "a name"),
      };
      return out(await call(creds, "create_template", args), (template) => console.log(`Created ${template.kind} template “${template.name}”`));
    }
    case "update-template": {
      const kind = templateKind(options, true);
      const template = need(rest.length ? rest.join(" ") : undefined, "a template name");
      const args = { ...workspace, ...templateFields(kind, options), kind, template };
      return out(await call(creds, "update_template", args), (saved) => console.log(`Saved ${saved.kind} template “${saved.name}”`));
    }
    case "delete-template": {
      const args = {
        ...workspace,
        ...given({ kind: options.kind }),
        template: need(rest.length ? rest.join(" ") : undefined, "a template name"),
      };
      return out(await call(creds, "delete_template", args), (deleted) => console.log(`Deleted ${deleted.kind} template “${deleted.name}”`));
    }
    case "tools": {
      const { tools } = await rpc(creds, "tools/list", {});
      if (options.json) return console.log(JSON.stringify(tools, null, 2));
      for (const tool of tools) console.log(`${pad(tool.name, 18)} ${tool.description}`);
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
