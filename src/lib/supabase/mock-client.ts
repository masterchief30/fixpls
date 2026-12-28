import { getTable, setTable } from "./shared-store";

type Row = Record<string, unknown>;
type MockError = { message: string; code?: string } | null;
type MockResult = { data: unknown; error: MockError };

const SEED_VERSION = "plsfix_demo_seeded_v9";
const DEPENDENCIES_SEEDED = "plsfix_demo_dependencies_v1";
const PROJECT_DEPENDENCIES_SEEDED = "plsfix_demo_project_dependencies_v1";

function uuidv4() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// Seed IDs must be identical on the server (in-memory store) and in the browser
// (localStorage) so server-rendered rows can be mutated client-side.
function sid(n: number) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

let seededInMemory = false;

// Add project dependencies once, including for browsers with saved v9 demo edits.
function seedDependencies() {
  const items = new Set(getTable("items").map((item) => item.id));
  const relations = getTable("item_relations");
  // Each pair reads "DRA-X blocks DRA-Y".
  const links = [
    [1, 11], [11, 15], [5, 15], // Auth hardening
    [2, 7], [7, 14], // Billing
    [8, 4], // Client portal refresh
  ];
  for (const [index, [from, to]] of links.entries()) {
    const source = sid(99 + from);
    const target = sid(99 + to);
    if (!items.has(source) || !items.has(target)) continue;
    // Respect existing relations and avoid closing a cycle through user-added links.
    const downstream = new Set([target]);
    for (const id of downstream) {
      for (const relation of relations) {
        if (relation.type === "blocks" && relation.item_id === id) {
          downstream.add(String(relation.related_item_id));
        }
      }
    }
    if (downstream.has(source) || relations.some((relation) =>
      (relation.item_id === source && relation.related_item_id === target) ||
      (relation.item_id === target && relation.related_item_id === source)
    )) continue;
    relations.push({
      id: sid(652 + index),
      workspace_id: sid(1),
      item_id: source,
      related_item_id: target,
      type: "blocks",
      created_by: "demo-user-1",
      created_at: new Date().toISOString(),
    });
  }
  setTable("item_relations", relations);
  if (typeof window !== "undefined") localStorage.setItem(DEPENDENCIES_SEEDED, "true");
}

function seedMilestones() {
  const examples = [
    { project: 1000, name: "Sign-in fixes", description: "Verify reset links and Safari sessions.", days: 4, issues: [1, 5] },
    { project: 1000, name: "Launch review", description: "Check email delivery and finish the launch checklist.", days: 14, issues: [11, 15] },
    { project: 1001, name: "Usage reconciliation", description: "Resolve duplicate invoices and verify monthly totals.", days: 10, issues: [2, 7] },
    { project: 1001, name: "Invoice branding", description: "Show the customer’s logo on invoices.", days: 15, issues: [14] },
    { project: 1002, name: "Portal preview", description: "Preview dark mode and CSV exports with the client.", days: 3, issues: [8, 4] },
  ];
  const projects = new Set(getTable("projects").map((project) => project.id));
  const items = getTable("items");
  const milestones = getTable("milestones");
  for (const [index, example] of examples.entries()) {
    const project_id = sid(example.project);
    if (!projects.has(project_id)) continue;
    const id = sid(1200 + index);
    const date = new Date();
    date.setDate(date.getDate() + example.days);
    const target_date = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
    milestones.push({ id, project_id, workspace_id: sid(1), name: example.name, description: example.description, target_date });
    for (const item of items) {
      if (item.project_id === project_id && !item.milestone_id && example.issues.includes(Number(item.item_number))) {
        item.milestone_id = id;
      }
    }
  }
  setTable("milestones", milestones);
  setTable("items", items);
  if (typeof window !== "undefined") localStorage.setItem("plsfix_demo_milestones_v1", "true");
}

function seedPlanningTemplates() {
  const now = new Date().toISOString();
  const wsId = sid(1);
  setTable("document_templates", [
    {
      id: sid(1300),
      workspace_id: wsId,
      name: "Spec",
      title: "",
      content: [
        "## Problem",
        "",
        "## Goals",
        "- ",
        "",
        "## Proposal",
        "",
        "## Open questions",
        "- [ ] ",
      ].join("\n"),
      created_by: "demo-user-1",
      created_at: now,
      updated_at: now,
    },
    {
      id: sid(1301),
      workspace_id: wsId,
      name: "Decision record",
      title: "Decision: ",
      content: ["## Context", "", "## Decision", "", "## Consequences", ""].join("\n"),
      created_by: "demo-user-1",
      created_at: now,
      updated_at: now,
    },
  ]);
  setTable("project_templates", [
    {
      id: sid(1310),
      workspace_id: wsId,
      name: "Launch",
      summary: "Ship {{project}} to the public",
      description: [
        "## Goal",
        "Make {{project}} ready for people outside the team.",
        "",
        "## Before launch",
        "- [ ] Review the spec",
        "- [ ] Check the launch plan",
      ].join("\n"),
      created_by: "demo-user-1",
      created_at: now,
      updated_at: now,
    },
  ]);
  setTable("project_template_documents", [
    {
      id: sid(1320),
      template_id: sid(1310),
      workspace_id: wsId,
      position: 0,
      title: "{{project}} spec",
      content: ["## Problem", "", "## Goals", "", "## Proposal", ""].join("\n"),
      created_at: now,
    },
    {
      id: sid(1321),
      template_id: sid(1310),
      workspace_id: wsId,
      position: 1,
      title: "{{project}} launch plan",
      content: ["## Checklist", "- [ ] Announce", "- [ ] Watch the dashboards", ""].join("\n"),
      created_at: now,
    },
  ]);
  if (typeof window !== "undefined") {
    localStorage.setItem("plsfix_demo_planning_templates_v1", "true");
  }
}

function seedProjectDependencies() {
  const projects = new Set(getTable("projects").map((project) => project.id));
  const deps = getTable("project_dependencies");
  const blocker = sid(1000);
  const blocked = sid(1001);
  if (
    projects.has(blocker) &&
    projects.has(blocked) &&
    !deps.some(
      (dep) =>
        (dep.blocker_project_id === blocker && dep.blocked_project_id === blocked) ||
        (dep.blocker_project_id === blocked && dep.blocked_project_id === blocker)
    )
  ) {
    deps.push({
      id: sid(1350),
      workspace_id: sid(1),
      blocker_project_id: blocker,
      blocked_project_id: blocked,
      created_by: "demo-user-1",
      created_at: new Date().toISOString(),
    });
    setTable("project_dependencies", deps);
  }
  if (typeof window !== "undefined") {
    localStorage.setItem(PROJECT_DEPENDENCIES_SEEDED, "true");
  }
}

function migrateProjectHealth() {
  const map: Record<string, string> = {
    backlog: "on_track",
    planned: "on_track",
    in_progress: "on_track",
    paused: "at_risk",
    completed: "on_track",
    canceled: "off_track",
  };
  const projects = getTable("projects");
  let changed = false;
  for (const project of projects) {
    const status = String(project.status ?? "");
    if (map[status]) {
      project.status = map[status];
      changed = true;
    }
  }
  if (changed) setTable("projects", projects);
}

function seed() {
  if (typeof window !== "undefined") {
    if (localStorage.getItem(SEED_VERSION)) {
      if (!localStorage.getItem(DEPENDENCIES_SEEDED)) seedDependencies();
      if (!localStorage.getItem("plsfix_demo_milestones_v1")) seedMilestones();
      if (!localStorage.getItem("plsfix_demo_planning_templates_v1")) seedPlanningTemplates();
      if (!localStorage.getItem(PROJECT_DEPENDENCIES_SEEDED)) seedProjectDependencies();
      migrateProjectHealth();
      return;
    }
  } else if (seededInMemory) {
    return;
  }

  const now = Date.now();
  const ago = (hours: number) => new Date(now - hours * 3600000).toISOString();
  const inDays = (days: number) => {
    const date = new Date(now + days * 86400000);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };

  const DEMO_USER_ID = "demo-user-1";
  const ALEX_ID = "demo-user-2";
  const SAM_ID = "demo-user-3";
  const wsId = sid(1);
  const drawden = sid(10);
  const client = sid(11);
  const bug = sid(20);
  const feature = sid(21);
  const improvement = sid(22);
  const feedback = sid(23);
  const dashboard = sid(30);
  const api = sid(31);
  const auth = sid(32);
  const billing = sid(33);

  setTable("workspaces", [
    {
      id: wsId,
      name: "Drawden",
      created_at: ago(24 * 60),
      created_by: DEMO_USER_ID,
      default_owner_company_id: drawden,
    },
  ]);

  setTable("workspace_members", [
    { workspace_id: wsId, user_id: DEMO_USER_ID, role: "admin", company_id: drawden, created_at: ago(24 * 60) },
    { workspace_id: wsId, user_id: ALEX_ID, role: "member", company_id: drawden, created_at: ago(24 * 50) },
    { workspace_id: wsId, user_id: SAM_ID, role: "member", company_id: client, created_at: ago(24 * 40) },
  ]);

  setTable("profiles", [
    { id: DEMO_USER_ID, email: "demo@plsfix.io", full_name: "Demo User", avatar_url: null, created_at: ago(24 * 60), updated_at: ago(24 * 60) },
    { id: ALEX_ID, email: "alex@drawden.com", full_name: "Alex Kim", avatar_url: null, created_at: ago(24 * 50), updated_at: ago(24 * 50) },
    { id: SAM_ID, email: "sam@acme.co", full_name: "Sam Rivera", avatar_url: null, created_at: ago(24 * 40), updated_at: ago(24 * 40) },
    // Has an account but isn't in the workspace, for trying out "Invite people".
    { id: "demo-user-4", email: "jordan@drawden.com", full_name: "Jordan Lee", avatar_url: null, created_at: ago(24 * 5), updated_at: ago(24 * 5) },
  ]);

  setTable("companies", [
    { id: drawden, workspace_id: wsId, name: "Drawden", created_at: ago(24 * 60) },
    { id: client, workspace_id: wsId, name: "Acme Client", created_at: ago(24 * 60) },
  ]);

  setTable("components", [
    { id: dashboard, workspace_id: wsId, name: "Dashboard", created_at: ago(24 * 60) },
    { id: api, workspace_id: wsId, name: "API", created_at: ago(24 * 60) },
    { id: auth, workspace_id: wsId, name: "Auth", created_at: ago(24 * 60) },
    { id: billing, workspace_id: wsId, name: "Billing", created_at: ago(24 * 60) },
  ]);

  setTable(
    "statuses",
    ["New", "Acknowledged", "In progress", "Blocked", "Fixed", "Verified", "Closed"].map((name, i) => ({
      id: sid(40 + i),
      workspace_id: wsId,
      name,
      sort_order: i + 1,
      created_at: ago(24 * 60),
    }))
  );

  setTable("categories", [
    { id: bug, workspace_id: wsId, name: "Bug", color: "#ef4444", created_at: ago(24 * 60) },
    { id: feature, workspace_id: wsId, name: "Feature", color: "#8b5cf6", created_at: ago(24 * 60) },
    { id: improvement, workspace_id: wsId, name: "Improvement", color: "#3b82f6", created_at: ago(24 * 60) },
    { id: feedback, workspace_id: wsId, name: "Feedback", color: "#10b981", created_at: ago(24 * 60) },
  ]);

  const issues: [string, string, number, string | null, string | null, string | null, string, number][] = [
    ["Password reset email links to localhost", "In progress", 1, bug, auth, DEMO_USER_ID, "Support", 3],
    ["Payment webhook retries create duplicate invoices", "Blocked", 2, bug, billing, ALEX_ID, "Monitoring", 30],
    ["Table header should stay visible while scrolling", "Fixed", 3, improvement, dashboard, DEMO_USER_ID, "Client", 50],
    ["Export issues to CSV", "New", 3, feature, dashboard, null, "Client", 8],
    ["Session expires after 10 minutes on Safari", "Acknowledged", 2, bug, auth, ALEX_ID, "Client", 20],
    ["Add rate limiting to the public intake endpoint", "New", 2, improvement, api, null, "Internal", 70],
    ["Monthly usage report shows wrong totals", "In progress", 2, bug, billing, DEMO_USER_ID, "Client", 12],
    ["Dark mode for the client portal", "New", 4, feedback, dashboard, null, "Client", 200],
    ["Keyboard shortcuts for triage", "Verified", 3, feature, dashboard, DEMO_USER_ID, "Internal", 300],
    ["API returns 500 when the description is empty", "Fixed", 1, bug, api, ALEX_ID, "Monitoring", 90],
    ["Invite emails land in spam for Outlook users", "Acknowledged", 0, bug, auth, SAM_ID, "Support", 40],
    ["Bulk-assign issues from the list view", "New", 0, feature, dashboard, null, "Internal", 15],
    ["Old onboarding checklist still visible", "Closed", 4, improvement, dashboard, ALEX_ID, "Client", 600],
    ["Show company logo on invoices", "New", 4, feature, billing, null, "Client", 400],
    ["Auth hardening for launch", "In progress", 2, improvement, auth, DEMO_USER_ID, "Internal", 100],
  ];

  // Indexes into `issues`: DRA-15 groups three auth issues as sub-issues.
  const parentIndex: Record<number, number> = { 0: 14, 4: 14, 10: 14 };
  const dueInDays: Record<number, number> = { 0: 1, 1: -2, 4: 4, 6: 10, 14: 14 };
  const descriptions: Record<number, string> = {
    0: [
      "Clicking the reset link in the email opens `http://localhost:3000` instead of the production site.",
      "",
      "**Steps to reproduce**",
      "1. Go to the login page and click *Forgot password*",
      "2. Enter a registered email address",
      "3. Open the email and click the link",
      "",
      "**To check**",
      "- [x] Reproduce on production",
      "- [ ] Update the Site URL in Supabase → Authentication → URL configuration",
      "- [ ] Add the production domain to the redirect allow-list",
      "- [ ] Re-test with an Outlook account (see DRA-11)",
      "",
      "DRA-5 might have the same root cause.",
    ].join("\n"),
    14: [
      "Everything in authentication that has to work before the Drawden launch.",
      "",
      "- [ ] Reset links point to production",
      "- [ ] Sessions survive Safari's tracking prevention",
      "- [ ] Invite emails reach Outlook inboxes",
      "",
      "> Target: the week before launch. Docs: https://supabase.com/docs/guides/auth",
    ].join("\n"),
  };

  const projectOf: Record<number, string> = {
    ...Object.fromEntries([0, 4, 10, 14].map((i) => [i, sid(1000)])),
    ...Object.fromEntries([1, 6, 13].map((i) => [i, sid(1001)])),
    ...Object.fromEntries([3, 7].map((i) => [i, sid(1002)])),
  };
  const itemRows = issues.map(([title, status, priority, category, component, assignee, source, hours], i) => ({
    id: sid(100 + i),
    workspace_id: wsId,
    title,
    description: descriptions[i] ?? null,
    parent_id: parentIndex[i] !== undefined ? sid(100 + parentIndex[i]) : null,
    due_date: dueInDays[i] !== undefined ? inDays(dueInDays[i]) : null,
    category_id: category,
    component_id: component,
    owner_company_id: source === "Client" ? client : drawden,
    reporter_name: source === "Client" ? "Sam Rivera" : null,
    reporter_email: source === "Client" ? "sam@acme.co" : null,
    reporter_source: source,
    status,
    priority,
    assignee_id: assignee,
    created_by: DEMO_USER_ID,
    created_at: ago(hours + 24),
    updated_at: ago(hours),
    item_number: i + 1,
    sort_order: i + 1,
    archived_at: null,
    project_id: projectOf[i] ?? null,
    milestone_id: null,
  }));

  setTable("items", itemRows);

  const project = (n: number, row: Record<string, unknown>) => ({
    id: sid(n),
    workspace_id: wsId,
    description: null,
    lead_id: null,
    start_date: null,
    target_date: null,
    created_by: DEMO_USER_ID,
    created_at: ago(24 * 20),
    updated_at: ago(6),
    ...row,
  });
  setTable("projects", [
    project(1000, {
      name: "Auth hardening",
      summary: "Sign-in works everywhere before launch",
      description: "Every way into the product has to work on the first try.\n\n- [x] List the known problems\n- [ ] Fix reset links (DRA-1)\n- [ ] Fix Safari sessions (DRA-5)",
      status: "on_track",
      lead_id: DEMO_USER_ID,
      start_date: inDays(-10),
      target_date: inDays(14),
    }),
    project(1001, {
      name: "Billing accuracy",
      summary: "Invoices and reports clients can trust",
      status: "at_risk",
      lead_id: ALEX_ID,
      start_date: inDays(15),
      target_date: inDays(30),
    }),
    project(1002, {
      name: "Client portal refresh",
      summary: "Dark mode and exports",
      status: "off_track",
      start_date: inDays(2),
      target_date: inDays(21),
    }),
  ]);
  // Sam has no issues in this project, so they're only a contributor because they were added.
  setTable("project_contributors", [{ project_id: sid(1001), user_id: SAM_ID, workspace_id: wsId, created_at: ago(24 * 9) }]);
  setTable("initiatives", [
    project(1010, {
      name: "Launch to the public",
      summary: "Open sign-ups with a product people can rely on",
      description: "We're ready when a new client can sign up, get invited and pay **without our help**.",
      status: "active",
      owner_id: DEMO_USER_ID,
      target_date: inDays(45),
    }),
  ]);
  setTable("initiative_projects", [
    { initiative_id: sid(1010), project_id: sid(1000), workspace_id: wsId, created_at: ago(24 * 10) },
    { initiative_id: sid(1010), project_id: sid(1001), workspace_id: wsId, created_at: ago(24 * 10) },
  ]);
  setTable("initiative_items", [{ initiative_id: sid(1010), item_id: sid(105), workspace_id: wsId, created_at: ago(24 * 9) }]);
  const document = (n: number, row: Record<string, unknown>) => ({
    id: sid(n),
    workspace_id: wsId,
    project_id: null,
    initiative_id: null,
    version: 1,
    created_by: DEMO_USER_ID,
    updated_by: DEMO_USER_ID,
    created_at: ago(24 * 9),
    updated_at: ago(24 * 2),
    ...row,
  });
  setTable("documents", [
    document(1020, {
      project_id: sid(1000),
      title: "Session handling spec",
      content: "## Problem\nSafari drops our session cookie after 10 minutes (DRA-5).\n\n## Plan\n1. Serve auth from our own domain\n2. Refresh sessions on the server\n\n## Open questions\n- [ ] @demo, do we sign everyone out when this ships?",
      updated_by: ALEX_ID,
    }),
    document(1021, {
      initiative_id: sid(1010),
      title: "Launch plan",
      content: "## Before launch\n- [ ] Auth hardening is done\n- [ ] Invoices match the usage report\n\n## Launch week\nInvite the waiting list in three batches.",
    }),
    document(1022, { title: "How we triage", content: "New issues get a priority and an owner **within one working day**." }),
  ]);

  setTable("comments", [
    {
      id: sid(500),
      item_id: sid(100),
      user_id: ALEX_ID,
      body: "Confirmed on production. The Site URL is still set to the default.",
      created_at: ago(5),
      edited_at: null,
    },
    {
      id: sid(501),
      item_id: sid(100),
      user_id: SAM_ID,
      body: "Thanks @demo! Our users are stuck on this, so **please ping me** once it's fixed.\n\nIt's part of DRA-15.",
      created_at: ago(2),
      edited_at: null,
    },
  ]);
  setTable("comment_reactions", [
    { comment_id: sid(500), user_id: DEMO_USER_ID, emoji: "👍", created_at: ago(4) },
    { comment_id: sid(500), user_id: SAM_ID, emoji: "👍", created_at: ago(3) },
    { comment_id: sid(501), user_id: ALEX_ID, emoji: "👀", created_at: ago(1) },
  ]);
  // Rows read "item_id blocks related_item_id"; related pairs store the smaller id first.
  setTable("item_relations", [
    { id: sid(650), workspace_id: wsId, item_id: sid(105), related_item_id: sid(101), type: "blocks", created_by: ALEX_ID, created_at: ago(20) },
    { id: sid(651), workspace_id: wsId, item_id: sid(100), related_item_id: sid(104), type: "related", created_by: DEMO_USER_ID, created_at: ago(3) },
  ]);
  seedDependencies();
  seedMilestones();
  seedPlanningTemplates();
  seedProjectDependencies();
  const subscription = (n: number, user_id: string, page: Record<string, unknown>) => ({
    id: sid(n),
    workspace_id: wsId,
    user_id,
    document_id: null,
    project_id: null,
    initiative_id: null,
    created_at: ago(24 * 9),
    ...page,
  });
  setTable("planning_subscriptions", [
    subscription(1030, DEMO_USER_ID, { project_id: sid(1000) }),
    subscription(1031, DEMO_USER_ID, { project_id: sid(1001) }),
    subscription(1032, ALEX_ID, { project_id: sid(1001) }),
    subscription(1033, DEMO_USER_ID, { initiative_id: sid(1010) }),
    subscription(1034, DEMO_USER_ID, { document_id: sid(1020) }),
    subscription(1035, ALEX_ID, { document_id: sid(1020) }),
  ]);
  setTable("notifications", [
    {
      id: sid(705),
      workspace_id: wsId,
      user_id: DEMO_USER_ID,
      actor_id: ALEX_ID,
      item_id: null,
      project_id: sid(1001),
      comment_id: null,
      type: "status_changed",
      from_value: "backlog",
      to_value: "planned",
      body: null,
      read_at: null,
      created_at: ago(0.5),
    },
    {
      id: sid(704),
      workspace_id: wsId,
      user_id: DEMO_USER_ID,
      actor_id: ALEX_ID,
      item_id: null,
      document_id: sid(1020),
      comment_id: null,
      type: "mentioned",
      from_value: null,
      to_value: null,
      body: null,
      read_at: null,
      created_at: ago(1),
    },
    {
      id: sid(700),
      workspace_id: wsId,
      user_id: DEMO_USER_ID,
      actor_id: SAM_ID,
      item_id: sid(100),
      comment_id: sid(501),
      type: "mentioned",
      from_value: null,
      to_value: null,
      body: "Thanks @demo! Our users are stuck on this, so please ping me once it's fixed.",
      read_at: null,
      created_at: ago(2),
    },
    {
      id: sid(701),
      workspace_id: wsId,
      user_id: DEMO_USER_ID,
      actor_id: ALEX_ID,
      item_id: sid(100),
      comment_id: sid(500),
      type: "commented",
      from_value: null,
      to_value: null,
      body: "Confirmed on production. The Site URL is still set to the default.",
      read_at: ago(4),
      created_at: ago(5),
    },
    {
      id: sid(702),
      workspace_id: wsId,
      user_id: DEMO_USER_ID,
      actor_id: ALEX_ID,
      item_id: sid(106),
      comment_id: null,
      type: "assigned",
      from_value: null,
      to_value: null,
      body: null,
      read_at: null,
      created_at: ago(10),
    },
    {
      id: sid(703),
      workspace_id: wsId,
      user_id: DEMO_USER_ID,
      actor_id: null,
      item_id: sid(102),
      comment_id: null,
      type: "status_changed",
      from_value: "In progress",
      to_value: "Fixed",
      body: "GitHub: pull request drawden/app#38 was merged",
      read_at: ago(40),
      created_at: ago(50),
    },
  ]);
  const pullRequest = (n: number, itemId: string, pr: Record<string, unknown>) => ({
    id: sid(n),
    workspace_id: wsId,
    item_id: itemId,
    repository: "drawden/app",
    url: `https://github.com/drawden/app/pull/${pr.number}`,
    closes: true,
    moves_status: true,
    merged_at: null,
    ...pr,
  });
  setTable("pull_requests", [
    pullRequest(900, sid(100), {
      number: 42,
      title: "Point auth emails at the production site",
      state: "open",
      branch: "dra-1-password-reset-email-links-to-localhost",
      author: "alexkim",
      created_at: ago(2),
      updated_at: ago(1),
    }),
    pullRequest(901, sid(114), {
      number: 42,
      title: "Point auth emails at the production site",
      state: "open",
      branch: "dra-1-password-reset-email-links-to-localhost",
      author: "alexkim",
      closes: false,
      created_at: ago(2),
      updated_at: ago(1),
    }),
    pullRequest(902, sid(102), {
      number: 38,
      title: "Keep the table header visible while scrolling",
      state: "merged",
      branch: "dra-3-table-header-should-stay-visible-while-scrolling",
      author: "demo-user",
      merged_at: ago(50),
      created_at: ago(70),
      updated_at: ago(50),
    }),
  ]);
  setTable("github_issues", [
    {
      id: sid(910),
      workspace_id: wsId,
      item_id: sid(100),
      repository: "drawden/app",
      number: 31,
      url: "https://github.com/drawden/app/issues/31",
      created_at: ago(5),
    },
  ]);
  setTable("item_subscriptions", [
    ...[100, 102, 106, 114].map((n) => ({ item_id: sid(n), user_id: DEMO_USER_ID, workspace_id: wsId, created_at: ago(30) })),
    { item_id: sid(100), user_id: ALEX_ID, workspace_id: wsId, created_at: ago(5) },
    { item_id: sid(100), user_id: SAM_ID, workspace_id: wsId, created_at: ago(2) },
  ]);
  setTable("item_favorites", [
    { item_id: sid(114), user_id: DEMO_USER_ID, workspace_id: wsId, created_at: ago(48) },
    { item_id: sid(100), user_id: DEMO_USER_ID, workspace_id: wsId, created_at: ago(24) },
  ]);
  setTable("issue_templates", [
    {
      id: sid(800),
      workspace_id: wsId,
      name: "Bug report",
      title: "",
      description: [
        "**Steps to reproduce**",
        "1. ",
        "",
        "**Expected**",
        "",
        "**Actual**",
        "",
        "**Environment**",
        "- Browser: ",
        "- URL: ",
      ].join("\n"),
      status: "New",
      priority: 0,
      category_id: bug,
      component_id: null,
      created_by: DEMO_USER_ID,
      created_at: ago(24 * 7),
      updated_at: ago(24 * 7),
    },
    {
      id: sid(801),
      workspace_id: wsId,
      name: "Feature request",
      title: "",
      description: ["**Problem**", "", "**Proposal**", "", "**Acceptance criteria**", "- [ ] "].join("\n"),
      status: null,
      priority: 0,
      category_id: feature,
      component_id: null,
      created_by: DEMO_USER_ID,
      created_at: ago(24 * 7),
      updated_at: ago(24 * 7),
    },
  ]);
  setTable("activity_log", [
    {
      id: sid(600),
      item_id: sid(100),
      user_id: DEMO_USER_ID,
      action_type: "created",
      from_value: null,
      to_value: "Password reset email links to localhost",
      created_at: ago(27),
    },
    {
      id: sid(601),
      item_id: sid(100),
      user_id: DEMO_USER_ID,
      action_type: "status_change",
      from_value: "New",
      to_value: "In progress",
      created_at: ago(4),
    },
    {
      id: sid(602),
      item_id: sid(100),
      user_id: DEMO_USER_ID,
      action_type: "parent_change",
      from_value: null,
      to_value: "DRA-15",
      created_at: ago(3),
    },
    {
      id: sid(603),
      item_id: sid(100),
      user_id: DEMO_USER_ID,
      action_type: "due_date_change",
      from_value: null,
      to_value: inDays(1),
      created_at: ago(3),
    },
    {
      id: sid(604),
      item_id: sid(100),
      user_id: DEMO_USER_ID,
      action_type: "relation_change",
      from_value: null,
      to_value: "related:DRA-5",
      created_at: ago(3),
    },
    // GitHub writes activity without a user.
    ...(
      [
        [605, 100, "pull_request", "linked", "drawden/app#42", 2],
        [606, 114, "pull_request", "linked", "drawden/app#42", 2],
        [607, 102, "pull_request", "linked", "drawden/app#38", 70],
        [608, 102, "pull_request", "merged", "drawden/app#38", 50],
        [609, 102, "status_change", "In progress", "Fixed", 50],
      ] as const
    ).map(([n, item, action, from, to, hours]) => ({
      id: sid(n),
      item_id: sid(item),
      user_id: null,
      action_type: action,
      from_value: from,
      to_value: to,
      created_at: ago(hours),
    })),
  ]);
  setTable("workspace_invites", [
    {
      id: sid(950),
      workspace_id: wsId,
      email: "priya@acme.co",
      invited_name: "Priya Shah",
      role: "member",
      company_id: client,
      invited_by: DEMO_USER_ID,
      token: sid(951),
      expires_at: new Date(now + 11 * 86400000).toISOString(),
      accepted_at: null,
      accepted_by: null,
      created_at: ago(24 * 3),
    },
    {
      id: sid(952),
      workspace_id: wsId,
      email: "ops@acme.co",
      invited_name: null,
      role: "member",
      company_id: client,
      invited_by: DEMO_USER_ID,
      token: sid(953),
      expires_at: ago(24 * 2),
      accepted_at: null,
      accepted_by: null,
      created_at: ago(24 * 16),
    },
  ]);
  setTable("company_domains", []);
  setTable(
    "item_component_links",
    itemRows
      .filter((row) => row.component_id)
      .map((row) => ({ item_id: row.id, workspace_id: wsId, component_id: row.component_id, created_at: row.created_at }))
  );
  setTable(
    "item_owner_company_links",
    itemRows.map((row) => ({ item_id: row.id, workspace_id: wsId, company_id: row.owner_company_id, created_at: row.created_at }))
  );

  if (typeof window !== "undefined") {
    localStorage.setItem(SEED_VERSION, "true");
  } else {
    seededInMemory = true;
  }
}

const TABLE_DEFAULTS: Record<string, Row> = {
  items: { priority: 0, sort_order: 0, status: "New", parent_id: null, due_date: null, archived_at: null, project_id: null, milestone_id: null },
  comments: { edited_at: null },
  notifications: { read_at: null, comment_id: null, from_value: null, to_value: null, body: null },
};

class MockQueryBuilder {
  private filters: ((r: Row) => boolean)[] = [];
  private orderCol?: string;
  private orderAsc = true;
  private limitVal?: number;
  private singleMode: "none" | "single" | "maybe" = "none";
  private selectFields?: string;
  private mode: "select" | "insert" | "update" | "delete" = "select";
  private insertValues?: Row | Row[];
  private updateValues?: Row;
  private upsertConflictCols: string[] = [];

  constructor(private tableName: string) {}

  private get rows(): Row[] {
    return getTable(this.tableName);
  }

  private set rows(value: Row[]) {
    setTable(this.tableName, value);
  }

  eq(col: string, val: unknown) {
    this.filters.push((r) => r[col] === val);
    return this;
  }

  neq(col: string, val: unknown) {
    this.filters.push((r) => r[col] !== val);
    return this;
  }

  in(col: string, vals: unknown[]) {
    this.filters.push((r) => vals.includes(r[col]));
    return this;
  }

  is(col: string, val: unknown) {
    this.filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
    return this;
  }

  ilike(col: string, pattern: string) {
    let source = "";
    for (let i = 0; i < pattern.length; i++) {
      const c = pattern[i];
      if (c === "\\" && i + 1 < pattern.length) source += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      else if (c === "%") source += ".*";
      else if (c === "_") source += ".";
      else source += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    const regex = new RegExp(`^${source}$`, "i");
    this.filters.push((r) => regex.test(String(r[col] ?? "")));
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orderCol = col;
    this.orderAsc = opts?.ascending ?? true;
    return this;
  }

  limit(n: number) {
    this.limitVal = n;
    return this;
  }

  single() {
    this.singleMode = "single";
    return this;
  }

  maybeSingle() {
    this.singleMode = "maybe";
    return this;
  }

  match(q: Record<string, unknown>) {
    this.filters.push((r) => Object.entries(q).every(([k, v]) => r[k] === v));
    return this;
  }

  select(fields?: string) {
    this.selectFields = fields;
    return this;
  }

  insert(values: Row | Row[]) {
    this.mode = "insert";
    this.insertValues = values;
    return this;
  }

  upsert(values: Row | Row[], opts?: { onConflict?: string }) {
    this.mode = "insert";
    this.insertValues = values;
    this.upsertConflictCols = (opts?.onConflict ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    return this;
  }

  update(values: Row) {
    this.mode = "update";
    this.updateValues = values;
    return this;
  }

  delete() {
    this.mode = "delete";
    return this;
  }

  private finish(rows: Row[]): MockResult {
    if (this.singleMode === "none") return { data: rows, error: null };
    if (rows.length === 0) {
      return this.singleMode === "single"
        ? { data: null, error: { message: "No rows found", code: "PGRST116" } }
        : { data: null, error: null };
    }
    return { data: rows[0], error: null };
  }

  private expand(row: Row): Row {
    const fields = this.selectFields;
    if (!fields || fields === "*") return { ...row };
    const copy = { ...row };
    const lookup = (table: string, id: unknown) => getTable(table).find((r) => r.id === id) ?? null;
    if (fields.includes("category:")) copy.category = lookup("categories", row.category_id);
    if (fields.includes("component:")) copy.component = lookup("components", row.component_id);
    if (fields.includes("owner_company:")) copy.owner_company = lookup("companies", row.owner_company_id);
    if (fields.includes("assignee:assignee_id")) copy.assignee = lookup("profiles", row.assignee_id);
    if (fields.includes("creator:created_by")) copy.creator = lookup("profiles", row.created_by);
    if (fields.includes("profile:user_id")) copy.profile = lookup("profiles", row.user_id);
    if (fields.includes("author:user_id")) copy.author = lookup("profiles", row.user_id);
    if (fields.includes("workspaces:workspace_id")) copy.workspaces = lookup("workspaces", row.workspace_id);
    return copy;
  }

  private executeSelect(): MockResult {
    let out = this.rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.orderCol) {
      const col = this.orderCol;
      out = out.sort((a, b) => {
        const av = a[col] as string | number;
        const bv = b[col] as string | number;
        if (av < bv) return this.orderAsc ? -1 : 1;
        if (av > bv) return this.orderAsc ? 1 : -1;
        return 0;
      });
    }
    if (this.limitVal !== undefined) {
      out = out.slice(0, this.limitVal);
    }
    return this.finish(out.map((row) => this.expand(row)));
  }

  private executeInsert(): MockResult {
    const arr = Array.isArray(this.insertValues!) ? this.insertValues! : [this.insertValues!];
    const current = this.rows;
    if (this.tableName === "project_dependencies") {
      const staged = [...current];
      for (const v of arr) {
        const blocker = String(v.blocker_project_id ?? "");
        const blocked = String(v.blocked_project_id ?? "");
        const workspaceId = String(v.workspace_id ?? "");
        if (!blocker || !blocked || blocker === blocked) {
          return { data: null, error: { message: "A project cannot depend on itself" } };
        }
        if (staged.some((row) => row.blocker_project_id === blocker && row.blocked_project_id === blocked)) {
          return { data: null, error: { message: "duplicate key value violates unique constraint" } };
        }
        const downstream = new Set<string>([blocked]);
        const queue = [blocked];
        while (queue.length > 0) {
          const cur = queue.shift()!;
          for (const row of staged) {
            if (row.workspace_id !== workspaceId || row.blocker_project_id !== cur) continue;
            const next = String(row.blocked_project_id);
            if (next === blocker) {
              return { data: null, error: { message: "This dependency would create a circular dependency between projects" } };
            }
            if (!downstream.has(next)) {
              downstream.add(next);
              queue.push(next);
            }
          }
        }
        staged.push(v);
      }
    }
    const inserted = arr.map((v) => {
      if (this.upsertConflictCols.length > 0) {
        const existingIdx = current.findIndex((row) =>
          this.upsertConflictCols.every((col) => row[col] === v[col])
        );
        if (existingIdx >= 0) {
          current[existingIdx] = {
            ...current[existingIdx],
            ...v,
            updated_at: new Date().toISOString(),
          };
          return current[existingIdx];
        }
      }
      const row: Row = {
        id: uuidv4(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...TABLE_DEFAULTS[this.tableName],
        ...v,
      };
      if (this.tableName === "items" && !row.item_number) {
        const numbers = current
          .filter((r) => r.workspace_id === row.workspace_id)
          .map((r) => Number(r.item_number) || 0);
        row.item_number = Math.max(0, ...numbers) + 1;
      }
      current.push(row);
      return row;
    });
    this.rows = current;
    return this.finish(inserted.map((row) => this.expand(row)));
  }

  private executeUpdate(): MockResult {
    const current = this.rows;
    const target = current.filter((r) => this.filters.every((f) => f(r)));
    target.forEach((r) => {
      if (this.tableName === "items" && this.updateValues && "project_id" in this.updateValues && r.project_id !== this.updateValues.project_id) {
        r.milestone_id = null;
      }
      Object.assign(r, { ...this.updateValues, updated_at: new Date().toISOString() });
    });
    this.rows = current;
    return this.finish(target.map((row) => this.expand(row)));
  }

  private executeDelete(): MockResult {
    const current = this.rows;
    const toDelete = current.filter((r) => this.filters.every((f) => f(r)));
    if (this.tableName === "project_templates") {
      const ids = new Set(toDelete.map((row) => row.id));
      setTable("project_template_documents", getTable("project_template_documents").filter((doc) => !ids.has(doc.template_id)));
    }
    if (this.tableName === "milestones" || this.tableName === "projects") {
      const ids = new Set(toDelete.map((row) => row.id));
      if (this.tableName === "projects") {
        setTable("milestones", getTable("milestones").filter((m) => !ids.has(m.project_id)));
        setTable(
          "project_dependencies",
          getTable("project_dependencies").filter((d) => !ids.has(d.blocker_project_id) && !ids.has(d.blocked_project_id))
        );
      }
      setTable("items", getTable("items").map((item) => {
        if (this.tableName === "projects" && ids.has(item.project_id)) return { ...item, project_id: null, milestone_id: null };
        if (this.tableName === "milestones" && ids.has(item.milestone_id)) return { ...item, milestone_id: null };
        return item;
      }));
    }
    this.rows = current.filter((r) => !toDelete.includes(r));
    return this.finish(toDelete);
  }

  private execute(): MockResult {
    switch (this.mode) {
      case "insert":
        return this.executeInsert();
      case "update":
        return this.executeUpdate();
      case "delete":
        return this.executeDelete();
      default:
        return this.executeSelect();
    }
  }

  then<TResult1 = MockResult, TResult2 = never>(
    onfulfilled?: ((value: MockResult) => TResult1 | PromiseLike<TResult1>) | undefined | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | undefined | null
  ): PromiseLike<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

class MockChannel {
  on() {
    return this;
  }
  subscribe() {
    return this;
  }
}

// Demo uploads are kept as data URLs next to the other demo tables, so they stay small.
const DEMO_FILE_LIMIT = 4 * 1024 * 1024;

function readAsDataUrl(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

class MockStorageBucket {
  constructor(private bucket: string) {}

  private get objects() {
    return getTable("storage_objects");
  }

  async upload(path: string, file: Blob, opts?: { contentType?: string }) {
    if (typeof FileReader === "undefined") {
      return { data: null, error: { message: "Demo mode can only upload from the browser." } };
    }
    if (file.size > DEMO_FILE_LIMIT) return { data: null, error: { message: "Demo mode keeps files up to 4 MB." } };
    if (this.objects.some((o) => o.bucket === this.bucket && o.path === path)) {
      return { data: null, error: { message: "The resource already exists" } };
    }
    const url = await readAsDataUrl(file);
    setTable("storage_objects", [
      ...this.objects,
      { bucket: this.bucket, path, url, content_type: opts?.contentType ?? file.type },
    ]);
    return { data: { path }, error: null };
  }

  async createSignedUrl(path: string) {
    const object = this.objects.find((o) => o.bucket === this.bucket && o.path === path);
    return object
      ? { data: { signedUrl: object.url as string }, error: null }
      : { data: null, error: { message: "Object not found" } };
  }

  async remove(paths: string[]) {
    setTable(
      "storage_objects",
      this.objects.filter((o) => !(o.bucket === this.bucket && paths.includes(o.path as string)))
    );
    return { data: [], error: null };
  }
}

const DEMO_USER = { id: "demo-user-1", email: "demo@plsfix.io" };

class MockClient {
  private user: { id: string; email: string } | null = null;

  constructor() {
    seed();
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("plsfix_demo_user");
      if (saved) this.user = JSON.parse(saved);
    }
  }

  private get currentUser() {
    return this.user ?? DEMO_USER;
  }

  auth = {
    getUser: async () => {
      return { data: { user: this.currentUser }, error: null as Error | null };
    },
    signUp: async ({ email }: { email: string; password: string }) => {
      const id = uuidv4();
      this.user = { id, email };
      this._save();
      const profs = getTable("profiles");
      if (!profs.find((p) => p.id === id)) {
        profs.push({ id, email, full_name: null, avatar_url: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
        setTable("profiles", profs);
      }
      return { data: { user: this.user }, error: null };
    },
    signInWithPassword: async ({ email }: { email: string; password: string }) => {
      const profs = getTable("profiles");
      let existing = profs.find((p) => p.email === email);
      if (!existing) {
        existing = { id: uuidv4(), email, full_name: null, avatar_url: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
        profs.push(existing);
        setTable("profiles", profs);
      }
      this.user = { id: existing.id as string, email: existing.email as string };
      this._save();
      return { data: { user: this.user }, error: null };
    },
    signOut: async () => {
      this.user = null;
      this._save();
      return { error: null };
    },
    exchangeCodeForSession: async () => {
      return { error: null };
    },
    resetPasswordForEmail: async () => {
      return { data: {}, error: null };
    },
    updateUser: async () => {
      return { data: { user: this.currentUser }, error: null };
    },
  };

  private _save() {
    if (typeof window !== "undefined") {
      if (this.user) localStorage.setItem("plsfix_demo_user", JSON.stringify(this.user));
      else localStorage.removeItem("plsfix_demo_user");
    }
  }

  from(table: string) {
    return new MockQueryBuilder(table);
  }

  storage = {
    from: (bucket: string) => new MockStorageBucket(bucket),
  };

  channel() {
    return new MockChannel();
  }

  removeChannel() {}

  rpc(fn: string, params?: Record<string, unknown>) {
    if (fn === "resolve_company_for_email") {
      const workspaceId = params?.p_workspace_id as string | undefined;
      const email = (params?.p_email as string | undefined)?.toLowerCase() ?? "";
      const domain = email.includes("@") ? email.split("@")[1] : "";
      const domains = getTable("company_domains");
      const match = domains.find(
        (row) =>
          row.workspace_id === workspaceId &&
          String(row.domain ?? "").toLowerCase() === domain
      );
      return Promise.resolve({
        data: (match?.company_id as string | null) ?? null,
        error: null,
      });
    }

    if (fn === "add_existing_workspace_member") {
      const workspaceId = params?.p_workspace_id as string;
      const email = String(params?.p_email ?? "").trim().toLowerCase();
      const profile = getTable("profiles").find((p) => String(p.email ?? "").toLowerCase() === email);
      if (!profile) return Promise.resolve({ data: { status: "no_account" }, error: null });
      const members = getTable("workspace_members");
      if (members.some((m) => m.workspace_id === workspaceId && m.user_id === profile.id)) {
        return Promise.resolve({ data: { status: "already_member", user_id: profile.id }, error: null });
      }
      setTable("workspace_members", [
        ...members,
        {
          workspace_id: workspaceId,
          user_id: profile.id,
          role: params?.p_role === "admin" ? "admin" : "member",
          company_id: (params?.p_company_id as string | null) ?? null,
          created_at: new Date().toISOString(),
        },
      ]);
      return Promise.resolve({ data: { status: "added", user_id: profile.id }, error: null });
    }

    if (fn === "link_github") {
      const { p_item_id: itemId, p_kind: kind, p_repository: repository, p_number: number } = params ?? {};
      const table = kind === "issue" ? "github_issues" : "pull_requests";
      const same = (row: Record<string, unknown>) =>
        String(row.repository).toLowerCase() === String(repository).toLowerCase() && row.number === number;
      const rows = getTable(table);
      if (rows.some((row) => row.item_id === itemId && same(row))) return Promise.resolve({ data: false, error: null });
      const now = new Date().toISOString();
      const link = {
        id: uuidv4(),
        workspace_id: getTable("items").find((item) => item.id === itemId)?.workspace_id,
        item_id: itemId,
        repository,
        number,
        created_at: now,
      };
      setTable(table, [
        ...rows,
        kind === "issue"
          ? { ...link, url: `https://github.com/${repository}/issues/${number}` }
          : {
              title: `Pull request #${number}`,
              url: `https://github.com/${repository}/pull/${number}`,
              state: "unknown",
              branch: null,
              author: null,
              merged_at: null,
              updated_at: now,
              ...rows.find(same),
              ...link,
              closes: true,
              moves_status: true,
            },
      ]);
      return Promise.resolve({ data: true, error: null });
    }

    if (fn === "unlink_github") {
      const table = params?.p_kind === "issue" ? "github_issues" : "pull_requests";
      const rows = getTable(table);
      const left = rows.filter((row) => row.id !== params?.p_id);
      setTable(table, left);
      return Promise.resolve({ data: left.length < rows.length, error: null });
    }

    if (fn === "workspace_member_sign_ins") {
      const workspaceId = params?.p_workspace_id as string;
      const hoursAgo: Record<string, number> = { "demo-user-1": 0, "demo-user-2": 50 };
      const rows = getTable("workspace_members")
        .filter((m) => m.workspace_id === workspaceId)
        .map((m) => {
          const hours = hoursAgo[m.user_id as string];
          return {
            user_id: m.user_id,
            last_sign_in_at: hours === undefined ? null : new Date(Date.now() - hours * 3600000).toISOString(),
          };
        });
      return Promise.resolve({ data: rows, error: null });
    }

    return Promise.resolve({
      data: null,
      error: null,
    });
  }
}

let mockInstance: MockClient | null = null;

export function getMockClient() {
  if (!mockInstance) mockInstance = new MockClient();
  return mockInstance;
}
