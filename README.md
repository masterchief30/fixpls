# plsfix — Client Feedback & Bug Tracking Portal

A Linear-inspired client portal for tracking bugs, feedback, and feature requests. Built with Next.js 14+ (App Router), TypeScript, Tailwind CSS, shadcn/ui, and Supabase.

## Features

- **Workspaces** — Shared spaces between your team and a client's team
- **Items** — Bug reports, feedback, and feature requests with status, category, assignee, owner company, component, and description
- **Comment Threads** — Time-ordered storyboard of comments and activity (status changes, category changes, assignee changes)
- **Realtime** — New comments, status changes, and items appear live without refresh via Supabase Realtime
- **Minimal Design** — Clean, monochrome UI inspired by Linear and Height

## Tech Stack

- Next.js 16 (App Router)
- TypeScript
- Tailwind CSS v4
- shadcn/ui (base-nova style)
- Supabase (Auth, Postgres, Realtime)
- date-fns

## Setup

### 1. Clone & Install

```bash
cd plsfix
pnpm install
```

### 2. Create a Supabase Project

Go to [supabase.com](https://supabase.com) and create a new project.

### 3. Environment Variables

Copy `.env.example` to `.env.local` and fill in your Supabase credentials:

```bash
cp .env.example .env.local
```

```
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
SUPABASE_SECRET_KEY=your-secret-key
```

Find these in your Supabase project dashboard under **Project Settings > API**.
The secret key is only used on the server, by the GitHub webhook and the API (`SUPABASE_SERVICE_ROLE_KEY` works too). Never expose it to the browser.

### 4. Run Migrations

Open the Supabase SQL Editor and run the migration files in order:

1. `supabase/migrations/0001_initial_schema.sql`
2. `supabase/migrations/0002_rls_policies.sql`
3. `supabase/migrations/0003_realtime.sql`

Or use the Supabase CLI:

```bash
supabase login
supabase link --project-ref your-project-ref
supabase db push
```

### 5. Seed a Test Workspace (Optional)

Run this SQL in the Supabase SQL Editor to create a test workspace after signing up:

```sql
-- Replace with your actual user ID after signing up
DO $$
DECLARE
  user_id uuid := 'your-user-id-here';
  ws_id uuid;
BEGIN
  INSERT INTO workspaces (name, created_by)
  VALUES ('Test Workspace', user_id)
  RETURNING id INTO ws_id;

  INSERT INTO workspace_members (workspace_id, user_id, role)
  VALUES (ws_id, user_id, 'admin');

  INSERT INTO categories (workspace_id, name, color)
  VALUES
    (ws_id, 'Bugs', '#ef4444'),
    (ws_id, 'Feedback', '#3b82f6'),
    (ws_id, 'Features', '#10b981');
END $$;
```

### 6. Run the App

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

## Auth & Access Control

- Email + password auth via Supabase Auth
- Row Level Security (RLS) policies ensure users can only access workspaces they belong to
- Workspace admins can create categories and delete items; members can create and update items

## Realtime

Realtime is enabled on `items`, `comments`, `activity_log`, `categories`, and `workspace_members`. The workspace view subscribes to changes so new items, comments, and status updates appear instantly.

## Projects, documents and initiatives

- A **project** groups issues towards an outcome, with a lead, contributors, dates, a status and progress. An issue is in at most one.
  Contributors are the people assigned to its issues, plus anyone added by hand.
- A **document** is a Markdown page for plans, specs and notes. It lives in a project, in an initiative, or in the workspace.
  If two people edit one at once, the second to save is asked which text to keep.
- An **initiative** tracks a company goal. It links any number of projects and issues, and its progress counts both.

They notify people the way issues do. You're subscribed when you create one, lead, own or contribute to it, edit a
document, or are @mentioned in it; the bell in the page header subscribes or unsubscribes you. Subscribers hear about
status changes and document edits. Setup: run `supabase/migrations/0027_planning_notifications.sql`.

Members can create and edit all three. Deleting a project or initiative takes an admin, and keeps its issues and documents.

Setup: run `supabase/migrations/0022_projects_documents_initiatives.sql`.

## Templates

Templates prefill new work, and all three kinds work over MCP and the CLI as well as the app:

- **Issue templates** prefill an issue's title, description, status, priority, label and component.
- **Document templates** prefill a document's title and Markdown content.
- **Project templates** prefill a project's summary and overview, and list the documents the project starts with.
  `{{project}}` in a project template's text is replaced by the new project's name. Documents are copied into the new
  project, so later edits to the template never change it.

Create, read, update or delete them with `list_templates`, `get_template`, `create_template`, `update_template` and
`delete_template` (or `fixpls templates`, `fixpls create-template`, and so on). Use one by passing `template` to
`create_issue`, `create_document` or `create_project`; explicit fields override the template's defaults.

Documents and handoff briefs start with a state block: `NEEDS HUMAN REVIEW` means a person owns the next action, while
`READY FOR AGENT` means the scope is approved and an agent can execute. Agents record `AGENT WORKING` while executing and
return finished work to `NEEDS HUMAN REVIEW` with evidence and a named reviewer. Issues use the matching labels
`Needs human review`, `Agent ready` and `Agent working`. The standard library covers feature delivery, agent
assignments, discovery and decisions, client onboarding, quarter-end close and incident recovery.

```bash
fixpls create-template "Spec" --kind document --file spec.md
fixpls create-template "Launch" --kind project --file overview.md --doc "Spec=spec.md" --doc "Launch plan=plan.md"
fixpls create-project "Billing v2" --template "Launch"
fixpls create-doc "CSV export" --template "Spec" --project "Billing"
fixpls templates project
```

Setup: run `supabase/migrations/0032_planning_templates.sql`.

## Agents and the command line

plsfix has an MCP endpoint and a command line tool, so agents and scripts can keep bugs, tasks, specs and plans in it.
Both use a personal API token and act as the person who created it: row level security applies as it does in the browser,
and changes show up in the activity timeline under that person's name.

Setup: run `supabase/migrations/0021_api_tokens.sql`, and make sure `SUPABASE_SECRET_KEY` is set on the server.
Then click your name at the bottom of the sidebar, open **API & agents** and create a token. It is shown once; only its hash is stored.

### MCP

Add a remote MCP server (Streamable HTTP) to your client:

- **MCP endpoint**: `https://your-site/api/mcp`
- **API key or token**: the `fpk_…` token, sent as `Authorization: Bearer fpk_…`

```bash
claude mcp add --transport http plsfix https://your-site/api/mcp --header "Authorization: Bearer fpk_…"
```

Tools: `list_workspaces`, `get_workspace`, `list_issues`, `get_issue`, `create_issue`, `update_issue`, `add_comment`,
`link_issues`, `unlink_issues`, `create_label`, `list_`, `get_`, `create_` and `update_` tools for projects, documents
and initiatives, and `list_templates`, `get_template`, `create_template`, `update_template` and `delete_template` for
issue, document and project templates. Issues are addressed by key, like `NET-12`; the rest by name, id or link
(Copy ID in the page menu, or read `id` from the list and get tools).
There is no delete tool for issues, projects, documents or initiatives: agents archive issues with `update_issue`.

### Skill for agents

The skill in `skills/plsfix/SKILL.md` is served at `/api/skill` (with the site's address filled in) and installs for
Claude Code with:

```bash
fixpls install-skill
```

`fixpls skill` prints it; pass `--dir ~/.codex/skills` (or another skills folder) to install it somewhere else.

### Command line

`fixpls` is a single file with no dependencies (Node 18.3 or newer), served by the site:

```bash
mkdir -p ~/.local/bin && curl -fsSL https://your-site/fixpls.mjs -o ~/.local/bin/fixpls && chmod +x ~/.local/bin/fixpls
```

```bash
fixpls login --url https://your-site --token fpk_…
```

```bash
fixpls list --assignee me
fixpls list --owner "Acme" --component "Billing"
fixpls create "Spec: CSV export" --label Spec --file spec.md
fixpls update NET-12 --status "In progress" --owner "Acme" --component "Billing"
fixpls show NET-12 --json
fixpls create-doc "Launch plan" --project "Billing" --file plan.md
fixpls create-doc "Spec" --template "Spec" --project "Billing"
```

`fixpls help` lists every command. `FIXPLS_URL` and `FIXPLS_TOKEN` work instead of logging in, and `--json` prints the
server's JSON.

### How a token becomes a session

The server looks the token up by its hash, then queries Supabase as its owner. With `SUPABASE_JWT_SECRET` set (the
project's legacy JWT secret) it signs a short-lived access token itself. Without it, it asks Supabase Auth for a session
through a one-time sign-in link that is never emailed; this counts as a sign-in for that person, and replaces a password
reset link they haven't used yet.

## Deploy to Vercel

1. Push your code to GitHub
2. Import the repo on [Vercel](https://vercel.com)
3. Add the environment variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and optionally `SUPABASE_JWT_SECRET`)
4. Deploy

## Project Structure

```
src/
  app/                 # Next.js App Router pages
  components/          # React components
    ui/                # shadcn/ui components
    workspace-detail/  # Workspace view components
  lib/                 # Utilities, types, Supabase clients
supabase/
  migrations/          # SQL schema + RLS policies
```
