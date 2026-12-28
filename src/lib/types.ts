import { Database } from "./database.types";

export type { InitiativeStatus, ProjectStatus } from "./database.types";

export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type Workspace = Database["public"]["Tables"]["workspaces"]["Row"];
export type WorkspaceMember = Database["public"]["Tables"]["workspace_members"]["Row"];
export type Company = Database["public"]["Tables"]["companies"]["Row"];
export type Component = Database["public"]["Tables"]["components"]["Row"];
export type Status = Database["public"]["Tables"]["statuses"]["Row"];
export type CompanyDomain = Database["public"]["Tables"]["company_domains"]["Row"];
export type WorkspaceInvite = Database["public"]["Tables"]["workspace_invites"]["Row"];
export type Category = Database["public"]["Tables"]["categories"]["Row"];
export type Item = Database["public"]["Tables"]["items"]["Row"];
export type ItemComponentLink = Database["public"]["Tables"]["item_component_links"]["Row"];
export type ItemOwnerCompanyLink =
  Database["public"]["Tables"]["item_owner_company_links"]["Row"];
export type Comment = Database["public"]["Tables"]["comments"]["Row"];
export type CommentReaction = Database["public"]["Tables"]["comment_reactions"]["Row"];
export type ActivityLog = Database["public"]["Tables"]["activity_log"]["Row"];
export type ItemRelation = Database["public"]["Tables"]["item_relations"]["Row"];
export type ItemSubscription = Database["public"]["Tables"]["item_subscriptions"]["Row"];
export type Notification = Database["public"]["Tables"]["notifications"]["Row"];
export type NotificationPreference = Database["public"]["Tables"]["notification_preferences"]["Row"];
export type ItemFavorite = Database["public"]["Tables"]["item_favorites"]["Row"];
export type IssueTemplate = Database["public"]["Tables"]["issue_templates"]["Row"];
export type DocumentTemplate = Database["public"]["Tables"]["document_templates"]["Row"];
export type ProjectTemplate = Database["public"]["Tables"]["project_templates"]["Row"];
export type ProjectTemplateDocument = Database["public"]["Tables"]["project_template_documents"]["Row"];
export type Attachment = Database["public"]["Tables"]["attachments"]["Row"];
export type GithubIntegration = Database["public"]["Tables"]["github_integrations"]["Row"];
export type PullRequest = Database["public"]["Tables"]["pull_requests"]["Row"];
export type GithubIssue = Database["public"]["Tables"]["github_issues"]["Row"];
export type ApiToken = Database["public"]["Tables"]["api_tokens"]["Row"];
export type Milestone = Database["public"]["Tables"]["milestones"]["Row"];
export type Project = Database["public"]["Tables"]["projects"]["Row"];
export type ProjectContributor = Database["public"]["Tables"]["project_contributors"]["Row"];
export type ProjectDependency = Database["public"]["Tables"]["project_dependencies"]["Row"];
export type PlanningSubscription = Database["public"]["Tables"]["planning_subscriptions"]["Row"];
export type Initiative = Database["public"]["Tables"]["initiatives"]["Row"];
export type InitiativeProject = Database["public"]["Tables"]["initiative_projects"]["Row"];
export type InitiativeItem = Database["public"]["Tables"]["initiative_items"]["Row"];
export type PlanningDocument = Database["public"]["Tables"]["documents"]["Row"];
/** A document as it's listed; its content is loaded when it's opened. */
export type DocumentInfo = Omit<PlanningDocument, "content">;

export type ItemStatus = Item["status"];

export interface WorkspaceWithMemberCount extends Workspace {
  member_count?: number;
  user_role?: "admin" | "member";
}

export interface ItemWithDetails extends Item {
  category?: Category | null;
  component?: Component | null;
  owner_company?: Company | null;
  assignee?: Profile | null;
  creator?: Profile | null;
}

export interface CommentWithAuthor extends Comment {
  author?: Profile | null;
}

export interface ActivityLogWithAuthor extends ActivityLog {
  author?: Profile | null;
}

export type ThreadEntry =
  | { type: "comment"; data: CommentWithAuthor }
  | { type: "activity"; data: ActivityLogWithAuthor };

export const DEFAULT_ITEM_STATUSES: string[] = [
  "New",
  "Acknowledged",
  "In progress",
  "Blocked",
  "Fixed",
  "Verified",
  "Closed",
];

export const STATUS_COLORS: Record<string, string> = {
  New: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
  Acknowledged: "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  "In progress": "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  Blocked: "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300",
  Fixed: "bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300",
  Verified: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  Closed: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

export const CATEGORY_COLORS = [
  "#6b7280",
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
  "#14b8a6",
  "#f97316",
  "#6366f1",
];

export const REPORTER_SOURCES = ["Client", "Internal", "Monitoring", "Support"] as const;
