import { cache } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { claimPendingInvites } from "@/lib/invites";
import { documentTitle, normalizeItem } from "@/lib/tracker";
import { TrackerApp } from "@/components/tracker/tracker-app";
import type { WorkspaceSummary } from "@/components/tracker/tracker-provider";
import {
  Category,
  Company,
  CompanyDomain,
  Component,
  DocumentInfo,
  DocumentTemplate,
  Initiative,
  InitiativeItem,
  InitiativeProject,
  IssueTemplate,
  Item,
  ItemRelation,
  Notification,
  Profile,
  PlanningSubscription,
  Project,
  ProjectContributor,
  ProjectDependency,
  ProjectTemplate,
  Milestone,
  GithubIssue,
  PullRequest,
  Status,
  WorkspaceMember,
} from "@/lib/types";

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const getWorkspace = cache(async (id: string) => {
  const supabase = await createClient();
  const { data } = await supabase.from("workspaces").select("id, name").eq("id", id).single();
  return (data as WorkspaceSummary | null) ?? null;
});

const PLANNING_PARAMS = [
  ["project", "projects", "name"],
  ["initiative", "initiatives", "name"],
  ["document", "documents", "title"],
] as const;

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const { issue } = query;
  const workspace = await getWorkspace(id);
  if (!workspace) return { title: "plsfix" };

  const number = typeof issue === "string" ? Number(issue) : NaN;
  if (Number.isInteger(number)) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("items")
      .select("item_number, title")
      .eq("workspace_id", id)
      .eq("item_number", number)
      .maybeSingle();
    if (data) return { title: documentTitle(workspace.name, data) };
  }

  // The same titles tracker-app sets as you move between planning pages.
  const planning = (name: string) => ({ title: `${name} · ${workspace.name}` });
  for (const [param, table, column] of PLANNING_PARAMS) {
    const rowId = query[param];
    if (typeof rowId !== "string") continue;
    const supabase = await createClient();
    const { data } = await supabase.from(table).select(column).eq("workspace_id", id).eq("id", rowId).maybeSingle();
    const name = (data as Record<string, string> | null)?.[column];
    if (name) return planning(name);
  }
  if (query.projects !== undefined) return planning("Projects");
  if (query.initiatives !== undefined) return planning("Initiatives");
  if (query.documents !== undefined) return planning("Documents");
  if (query.settings !== undefined) return planning("Settings");
  return { title: documentTitle(workspace.name) };
}

export default async function WorkspacePage({ params }: PageProps) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const loadMembership = () =>
    supabase.from("workspace_members").select("role").eq("workspace_id", id).eq("user_id", user.id).maybeSingle();

  let { data: membership } = await loadMembership();
  if (!membership && (await claimPendingInvites(supabase, user)).includes(id)) {
    ({ data: membership } = await loadMembership());
  }

  if (!membership) {
    notFound();
  }

  const [
    workspace,
    { data: myWorkspaces },
    { data: categories },
    { data: companies },
    { data: components },
    { data: statuses },
    { data: companyDomains },
    { data: items, error: itemsError },
    { data: members },
    { data: relations },
    { data: notifications },
    { data: favorites },
    { data: templates },
    { data: documentTemplates },
    { data: projectTemplates },
    { data: subscriptions },
    { data: pullRequests },
    { data: githubIssues },
    { data: projects },
    { data: milestones },
    { data: projectContributors },
    { data: projectDependencies },
    { data: initiatives },
    { data: initiativeProjects },
    { data: initiativeItems },
    { data: documents },
    { data: planningSubscriptions },
  ] = await Promise.all([
    getWorkspace(id),
    supabase
      .from("workspace_members")
      .select("workspaces:workspace_id (id, name)")
      .eq("user_id", user.id),
    supabase.from("categories").select("*").eq("workspace_id", id).order("name"),
    supabase.from("companies").select("*").eq("workspace_id", id).order("name"),
    supabase.from("components").select("*").eq("workspace_id", id).order("name"),
    supabase.from("statuses").select("*").eq("workspace_id", id).order("sort_order"),
    supabase.from("company_domains").select("*").eq("workspace_id", id).order("domain"),
    supabase.from("items").select("*").eq("workspace_id", id),
    supabase
      .from("workspace_members")
      .select("workspace_id, user_id, role, company_id, created_at")
      .eq("workspace_id", id),
    // These tables come with migration 0017; until it runs they error and load as empty.
    supabase.from("item_relations").select("*").eq("workspace_id", id),
    supabase
      .from("notifications")
      .select("*")
      .eq("workspace_id", id)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(300),
    supabase.from("item_favorites").select("item_id").eq("workspace_id", id).eq("user_id", user.id).order("created_at"),
    supabase.from("issue_templates").select("*").eq("workspace_id", id).order("name"),
    // Migration 0032; empty until it runs.
    supabase.from("document_templates").select("*").eq("workspace_id", id).order("name"),
    supabase.from("project_templates").select("*").eq("workspace_id", id).order("name"),
    supabase.from("item_subscriptions").select("item_id").eq("workspace_id", id).eq("user_id", user.id),
    // Migration 0019; empty until it runs.
    supabase.from("pull_requests").select("*").eq("workspace_id", id),
    // Migration 0028; empty until it runs.
    supabase.from("github_issues").select("*").eq("workspace_id", id),
    // Migration 0022; empty until it runs. Document contents load when a document is opened.
    supabase.from("projects").select("*").eq("workspace_id", id),
    supabase.from("milestones").select("*").eq("workspace_id", id),
    supabase.from("project_contributors").select("*").eq("workspace_id", id),
    // Migration 0033; empty until it runs.
    supabase.from("project_dependencies").select("*").eq("workspace_id", id),
    supabase.from("initiatives").select("*").eq("workspace_id", id),
    supabase.from("initiative_projects").select("*").eq("workspace_id", id),
    supabase.from("initiative_items").select("*").eq("workspace_id", id),
    supabase
      .from("documents")
      .select("id, workspace_id, project_id, initiative_id, title, version, created_by, updated_by, created_at, updated_at")
      .eq("workspace_id", id),
    // Migration 0027; empty until it runs.
    supabase.from("planning_subscriptions").select("*").eq("workspace_id", id),
  ]);

  if (itemsError) {
    console.error("Workspace items query failed:", itemsError.message);
  }

  const safeItems = (items ?? []) as unknown as Item[];
  const rawMembers = (members ?? []) as unknown as WorkspaceMember[];
  const safeNotifications = (notifications ?? []) as unknown as Notification[];
  const safeProjects = (projects ?? []) as unknown as Project[];
  const safeInitiatives = (initiatives ?? []) as unknown as Initiative[];
  const safeDocuments = (documents ?? []) as unknown as DocumentInfo[];
  const profileIds = Array.from(
    new Set([
      ...rawMembers.map((member) => member.user_id),
      ...safeItems.flatMap((item) => [item.created_by, item.assignee_id]).filter((v): v is string => Boolean(v)),
      ...safeNotifications.map((n) => n.actor_id).filter((v): v is string => Boolean(v)),
      ...safeProjects.map((p) => p.lead_id).filter((v): v is string => Boolean(v)),
      ...safeInitiatives.map((i) => i.owner_id).filter((v): v is string => Boolean(v)),
      ...safeDocuments.flatMap((d) => [d.created_by, d.updated_by]).filter((v): v is string => Boolean(v)),
    ])
  );
  const { data: profiles } =
    profileIds.length > 0
      ? await supabase.from("profiles").select("*").in("id", profileIds)
      : { data: [] as Profile[] };
  const safeProfiles = (profiles ?? []) as unknown as Profile[];
  const profilesById = new Map(safeProfiles.map((profile) => [profile.id, profile]));

  const workspaceList = ((myWorkspaces ?? []) as unknown as { workspaces: WorkspaceSummary | null }[])
    .map((row) => row.workspaces)
    .filter((ws): ws is WorkspaceSummary => !!ws)
    .sort((a, b) => a.name.localeCompare(b.name));
  const current = workspace ?? { id, name: "Workspace" };

  return (
    <TrackerApp
      workspace={{ id: current.id, name: current.name }}
      workspaces={workspaceList.length ? workspaceList : [current]}
      currentUser={{ id: user.id, email: user.email ?? null }}
      userRole={(membership as { role: string }).role as "admin" | "member"}
      initialItems={safeItems.map(normalizeItem)}
      initialStatuses={(statuses ?? []) as unknown as Status[]}
      initialCategories={(categories ?? []) as unknown as Category[]}
      initialComponents={(components ?? []) as unknown as Component[]}
      initialCompanies={(companies ?? []) as unknown as Company[]}
      initialCompanyDomains={(companyDomains ?? []) as unknown as CompanyDomain[]}
      initialMembers={rawMembers.map((member) => ({ ...member, profile: profilesById.get(member.user_id) ?? null }))}
      initialProfiles={safeProfiles}
      initialRelations={(relations ?? []) as unknown as ItemRelation[]}
      initialNotifications={safeNotifications}
      initialFavorites={((favorites ?? []) as unknown as { item_id: string }[]).map((row) => row.item_id)}
      initialTemplates={(templates ?? []) as unknown as IssueTemplate[]}
      initialDocumentTemplates={(documentTemplates ?? []) as unknown as DocumentTemplate[]}
      initialProjectTemplates={(projectTemplates ?? []) as unknown as ProjectTemplate[]}
      initialSubscriptions={((subscriptions ?? []) as unknown as { item_id: string }[]).map((row) => row.item_id)}
      initialPullRequests={(pullRequests ?? []) as unknown as PullRequest[]}
      initialGithubIssues={(githubIssues ?? []) as unknown as GithubIssue[]}
      initialProjects={safeProjects}
      initialMilestones={(milestones ?? []) as unknown as Milestone[]}
      initialProjectContributors={(projectContributors ?? []) as unknown as ProjectContributor[]}
      initialProjectDependencies={(projectDependencies ?? []) as unknown as ProjectDependency[]}
      initialInitiatives={safeInitiatives}
      initialInitiativeProjects={(initiativeProjects ?? []) as unknown as InitiativeProject[]}
      initialInitiativeItems={(initiativeItems ?? []) as unknown as InitiativeItem[]}
      initialDocuments={safeDocuments}
      initialPlanningSubscriptions={(planningSubscriptions ?? []) as unknown as PlanningSubscription[]}
    />
  );
}
