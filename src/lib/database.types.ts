export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ActivityActionType =
  | "created"
  | "status_change"
  | "category_change"
  | "assignee_change"
  | "title_change"
  | "description_change"
  | "owner_company_change"
  | "reporter_update"
  | "component_change"
  | "priority_change"
  | "parent_change"
  | "due_date_change"
  | "archive_change"
  | "relation_change"
  | "pull_request"
  | "github_issue"
  | "project_change";

export type ProjectStatus = "on_track" | "at_risk" | "off_track";
export type InitiativeStatus = "planned" | "active" | "completed";

export interface Database {
  public: {
    Tables: {
      companies: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          name?: string;
          created_at?: string;
        };
      };
      components: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          name?: string;
          created_at?: string;
        };
      };
      statuses: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name: string;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          name?: string;
          sort_order?: number;
          created_at?: string;
        };
      };
      company_domains: {
        Row: {
          id: string;
          workspace_id: string;
          company_id: string;
          domain: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          company_id: string;
          domain: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          company_id?: string;
          domain?: string;
          created_at?: string;
        };
      };
      profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string | null;
          avatar_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name?: string | null;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          full_name?: string | null;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      workspaces: {
        Row: {
          id: string;
          name: string;
          created_at: string;
          created_by: string;
          default_owner_company_id: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          created_at?: string;
          created_by: string;
          default_owner_company_id?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          created_at?: string;
          created_by?: string;
          default_owner_company_id?: string | null;
        };
      };
      workspace_members: {
        Row: {
          workspace_id: string;
          user_id: string;
          role: "admin" | "member";
          created_at: string;
          company_id: string | null;
        };
        Insert: {
          workspace_id: string;
          user_id: string;
          role: "admin" | "member";
          created_at?: string;
          company_id?: string | null;
        };
        Update: {
          workspace_id?: string;
          user_id?: string;
          role?: "admin" | "member";
          created_at?: string;
          company_id?: string | null;
        };
      };
      categories: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          color: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name: string;
          color?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          name?: string;
          color?: string;
          created_at?: string;
        };
      };
      items: {
        Row: {
          id: string;
          workspace_id: string;
          title: string;
          description: string | null;
          category_id: string | null;
          component_id: string | null;
          owner_company_id: string | null;
          reporter_name: string | null;
          reporter_email: string | null;
          reporter_source: string | null;
          status: string;
          assignee_id: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
          item_number: number;
          sort_order: number;
          priority: number;
          parent_id: string | null;
          due_date: string | null;
          archived_at: string | null;
          milestone_id: string | null;
          project_id: string | null;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          title: string;
          description?: string | null;
          category_id?: string | null;
          component_id?: string | null;
          owner_company_id?: string | null;
          reporter_name?: string | null;
          reporter_email?: string | null;
          reporter_source?: string | null;
          status?: string;
          assignee_id?: string | null;
          created_by: string;
          created_at?: string;
          updated_at?: string;
          item_number?: number;
          sort_order?: number;
          priority?: number;
          parent_id?: string | null;
          due_date?: string | null;
          archived_at?: string | null;
          milestone_id?: string | null;
          project_id?: string | null;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          title?: string;
          description?: string | null;
          category_id?: string | null;
          component_id?: string | null;
          owner_company_id?: string | null;
          reporter_name?: string | null;
          reporter_email?: string | null;
          reporter_source?: string | null;
          status?: string;
          assignee_id?: string | null;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
          item_number?: number;
          sort_order?: number;
          priority?: number;
          parent_id?: string | null;
          due_date?: string | null;
          archived_at?: string | null;
          milestone_id?: string | null;
          project_id?: string | null;
        };
      };
      item_component_links: {
        Row: {
          item_id: string;
          workspace_id: string;
          component_id: string;
          created_at: string;
        };
        Insert: {
          item_id: string;
          workspace_id: string;
          component_id: string;
          created_at?: string;
        };
        Update: {
          item_id?: string;
          workspace_id?: string;
          component_id?: string;
          created_at?: string;
        };
      };
      item_owner_company_links: {
        Row: {
          item_id: string;
          workspace_id: string;
          company_id: string;
          created_at: string;
        };
        Insert: {
          item_id: string;
          workspace_id: string;
          company_id: string;
          created_at?: string;
        };
        Update: {
          item_id?: string;
          workspace_id?: string;
          company_id?: string;
          created_at?: string;
        };
      };
      comments: {
        Row: {
          id: string;
          item_id: string;
          user_id: string;
          body: string;
          created_at: string;
          edited_at: string | null;
        };
        Insert: {
          id?: string;
          item_id: string;
          user_id: string;
          body: string;
          created_at?: string;
          edited_at?: string | null;
        };
        Update: {
          id?: string;
          item_id?: string;
          user_id?: string;
          body?: string;
          created_at?: string;
          edited_at?: string | null;
        };
      };
      comment_reactions: {
        Row: {
          comment_id: string;
          user_id: string;
          emoji: string;
          created_at: string;
        };
        Insert: {
          comment_id: string;
          user_id?: string;
          emoji: string;
          created_at?: string;
        };
        Update: {
          comment_id?: string;
          user_id?: string;
          emoji?: string;
          created_at?: string;
        };
      };
      item_relations: {
        Row: {
          id: string;
          workspace_id: string;
          item_id: string;
          related_item_id: string;
          type: "blocks" | "related" | "duplicate";
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          item_id: string;
          related_item_id: string;
          type: "blocks" | "related" | "duplicate";
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          item_id?: string;
          related_item_id?: string;
          type?: "blocks" | "related" | "duplicate";
          created_by?: string | null;
          created_at?: string;
        };
      };
      item_subscriptions: {
        Row: {
          item_id: string;
          user_id: string;
          workspace_id: string;
          created_at: string;
        };
        Insert: {
          item_id: string;
          user_id?: string;
          workspace_id: string;
          created_at?: string;
        };
        Update: {
          item_id?: string;
          user_id?: string;
          workspace_id?: string;
          created_at?: string;
        };
      };
      notifications: {
        Row: {
          id: string;
          workspace_id: string;
          user_id: string;
          actor_id: string | null;
          /** What it's about: exactly one of these four. The last three come with migration 0022. */
          item_id: string | null;
          document_id?: string | null;
          project_id?: string | null;
          initiative_id?: string | null;
          comment_id: string | null;
          type: "assigned" | "mentioned" | "commented" | "status_changed" | "updated";
          from_value: string | null;
          to_value: string | null;
          body: string | null;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          user_id: string;
          actor_id?: string | null;
          item_id?: string | null;
          document_id?: string | null;
          project_id?: string | null;
          initiative_id?: string | null;
          comment_id?: string | null;
          type: "assigned" | "mentioned" | "commented" | "status_changed" | "updated";
          from_value?: string | null;
          to_value?: string | null;
          body?: string | null;
          read_at?: string | null;
          created_at?: string;
        };
        Update: {
          read_at?: string | null;
        };
      };
      notification_preferences: {
        Row: {
          workspace_id: string;
          user_id: string;
          type: "assigned" | "mentioned" | "commented" | "status_changed" | "updated";
          inbox: boolean;
          email: boolean;
        };
        Insert: {
          workspace_id: string;
          user_id?: string;
          type: "assigned" | "mentioned" | "commented" | "status_changed" | "updated";
          inbox?: boolean;
          email?: boolean;
        };
        Update: {
          inbox?: boolean;
          email?: boolean;
        };
      };
      item_favorites: {
        Row: {
          user_id: string;
          item_id: string;
          workspace_id: string;
          created_at: string;
        };
        Insert: {
          user_id?: string;
          item_id: string;
          workspace_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          item_id?: string;
          workspace_id?: string;
          created_at?: string;
        };
      };
      issue_templates: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          title: string;
          description: string | null;
          status: string | null;
          priority: number;
          category_id: string | null;
          component_id: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name: string;
          title?: string;
          description?: string | null;
          status?: string | null;
          priority?: number;
          category_id?: string | null;
          component_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          name?: string;
          title?: string;
          description?: string | null;
          status?: string | null;
          priority?: number;
          category_id?: string | null;
          component_id?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      document_templates: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          title: string;
          content: string;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name: string;
          title?: string;
          content?: string;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          name?: string;
          title?: string;
          content?: string;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      project_templates: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          summary: string | null;
          description: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name: string;
          summary?: string | null;
          description?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          name?: string;
          summary?: string | null;
          description?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      project_template_documents: {
        Row: {
          id: string;
          template_id: string;
          workspace_id: string;
          position: number;
          title: string;
          content: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          template_id: string;
          workspace_id: string;
          position?: number;
          title: string;
          content?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          template_id?: string;
          workspace_id?: string;
          position?: number;
          title?: string;
          content?: string;
          created_at?: string;
        };
      };
      attachments: {
        Row: {
          id: string;
          workspace_id: string;
          item_id: string | null;
          path: string;
          name: string;
          content_type: string | null;
          size: number | null;
          uploaded_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          item_id?: string | null;
          path: string;
          name: string;
          content_type?: string | null;
          size?: number | null;
          uploaded_by?: string | null;
          created_at?: string;
        };
        Update: {
          item_id?: string | null;
        };
      };
      activity_log: {
        Row: {
          id: string;
          item_id: string;
          /** Null for entries written by GitHub. */
          user_id: string | null;
          action_type: ActivityActionType;
          from_value: string | null;
          to_value: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          item_id: string;
          user_id: string | null;
          action_type: ActivityActionType;
          from_value?: string | null;
          to_value?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          item_id?: string;
          user_id?: string | null;
          action_type?: ActivityActionType;
          from_value?: string | null;
          to_value?: string | null;
          created_at?: string;
        };
      };
      github_integrations: {
        Row: {
          workspace_id: string;
          webhook_secret: string;
          open_status: string | null;
          review_status: string | null;
          merge_status: string | null;
          last_event_at: string | null;
          last_event: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          workspace_id: string;
          webhook_secret?: string;
          open_status?: string | null;
          review_status?: string | null;
          merge_status?: string | null;
          last_event_at?: string | null;
          last_event?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          webhook_secret?: string;
          open_status?: string | null;
          review_status?: string | null;
          merge_status?: string | null;
          last_event_at?: string | null;
          last_event?: string | null;
        };
      };
      pull_requests: {
        Row: {
          id: string;
          workspace_id: string;
          item_id: string;
          repository: string;
          number: number;
          title: string;
          url: string;
          state: "open" | "draft" | "merged" | "closed" | "unknown";
          branch: string | null;
          author: string | null;
          closes: boolean;
          /** False when only the issue's description links it; its status then stays as it is. */
          moves_status: boolean;
          merged_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          item_id: string;
          repository: string;
          number: number;
          title: string;
          url: string;
          state: "open" | "draft" | "merged" | "closed" | "unknown";
          branch?: string | null;
          author?: string | null;
          closes?: boolean;
          moves_status?: boolean;
          merged_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          url?: string;
          state?: "open" | "draft" | "merged" | "closed" | "unknown";
          branch?: string | null;
          author?: string | null;
          closes?: boolean;
          moves_status?: boolean;
          merged_at?: string | null;
          updated_at?: string;
        };
      };
      github_issues: {
        Row: {
          id: string;
          workspace_id: string;
          item_id: string;
          repository: string;
          number: number;
          url: string;
          created_at: string;
        };
        /** Written only through link_github and unlink_github. */
        Insert: never;
        Update: never;
      };
      workspace_invites: {
        Row: {
          id: string;
          workspace_id: string;
          email: string;
          invited_name: string | null;
          role: "admin" | "member";
          company_id: string | null;
          invited_by: string | null;
          token: string;
          expires_at: string | null;
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          email: string;
          invited_name?: string | null;
          role?: "admin" | "member";
          company_id?: string | null;
          invited_by?: string | null;
          token?: string;
          expires_at?: string | null;
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          email?: string;
          invited_name?: string | null;
          role?: "admin" | "member";
          company_id?: string | null;
          invited_by?: string | null;
          token?: string;
          expires_at?: string | null;
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
        };
      };
      milestones: {
        Row: {
          id: string;
          workspace_id: string;
          project_id: string;
          name: string;
          description: string;
          target_date: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          project_id: string;
          name: string;
          description?: string;
          target_date: string;
        };
        Update: {
          name?: string;
          description?: string;
          target_date?: string;
        };
      };
      projects: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          summary: string | null;
          description: string | null;
          status: ProjectStatus;
          lead_id: string | null;
          start_date: string | null;
          target_date: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name: string;
          summary?: string | null;
          description?: string | null;
          status?: ProjectStatus;
          lead_id?: string | null;
          start_date?: string | null;
          target_date?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          name?: string;
          summary?: string | null;
          description?: string | null;
          status?: ProjectStatus;
          lead_id?: string | null;
          start_date?: string | null;
          target_date?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      project_dependencies: {
        Row: {
          id: string;
          workspace_id: string;
          blocker_project_id: string;
          blocked_project_id: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          blocker_project_id: string;
          blocked_project_id: string;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          blocker_project_id?: string;
          blocked_project_id?: string;
          created_by?: string | null;
          created_at?: string;
        };
      };
      initiatives: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          summary: string | null;
          description: string | null;
          status: InitiativeStatus;
          owner_id: string | null;
          target_date: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name: string;
          summary?: string | null;
          description?: string | null;
          status?: InitiativeStatus;
          owner_id?: string | null;
          target_date?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          name?: string;
          summary?: string | null;
          description?: string | null;
          status?: InitiativeStatus;
          owner_id?: string | null;
          target_date?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      planning_subscriptions: {
        Row: {
          id: string;
          workspace_id: string;
          user_id: string;
          /** Exactly one of these three. */
          document_id: string | null;
          project_id: string | null;
          initiative_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          user_id?: string;
          document_id?: string | null;
          project_id?: string | null;
          initiative_id?: string | null;
          created_at?: string;
        };
        Update: {
          created_at?: string;
        };
      };
      project_contributors: {
        Row: {
          project_id: string;
          user_id: string;
          workspace_id: string;
          created_at: string;
        };
        Insert: {
          project_id: string;
          user_id: string;
          workspace_id: string;
          created_at?: string;
        };
        Update: {
          project_id?: string;
          user_id?: string;
          workspace_id?: string;
          created_at?: string;
        };
      };
      initiative_projects: {
        Row: {
          initiative_id: string;
          project_id: string;
          workspace_id: string;
          created_at: string;
        };
        Insert: {
          initiative_id: string;
          project_id: string;
          workspace_id: string;
          created_at?: string;
        };
        Update: {
          initiative_id?: string;
          project_id?: string;
          workspace_id?: string;
          created_at?: string;
        };
      };
      initiative_items: {
        Row: {
          initiative_id: string;
          item_id: string;
          workspace_id: string;
          created_at: string;
        };
        Insert: {
          initiative_id: string;
          item_id: string;
          workspace_id: string;
          created_at?: string;
        };
        Update: {
          initiative_id?: string;
          item_id?: string;
          workspace_id?: string;
          created_at?: string;
        };
      };
      documents: {
        Row: {
          id: string;
          workspace_id: string;
          project_id: string | null;
          initiative_id: string | null;
          title: string;
          content: string;
          version: number;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          project_id?: string | null;
          initiative_id?: string | null;
          title?: string;
          content?: string;
          version?: number;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          workspace_id?: string;
          project_id?: string | null;
          initiative_id?: string | null;
          title?: string;
          content?: string;
          version?: number;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      api_tokens: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          token_hash: string;
          token_prefix: string;
          created_at: string;
          last_used_at: string | null;
        };
        Insert: never;
        Update: never;
      };
    };
    Views: {};
    Functions: {
      create_api_token: {
        Args: {
          p_name: string;
        };
        Returns: Json;
      };
      use_api_token: {
        Args: {
          p_token_hash: string;
        };
        Returns: string | null;
      };
      link_github: {
        Args: {
          p_item_id: string;
          p_kind: string;
          p_repository: string;
          p_number: number;
        };
        Returns: boolean;
      };
      unlink_github: {
        Args: {
          p_kind: string;
          p_id: string;
        };
        Returns: boolean;
      };
      resolve_company_for_email: {
        Args: {
          p_workspace_id: string;
          p_email: string;
        };
        Returns: string | null;
      };
    };
    Enums: {};
  };
}
