import type { User } from "@supabase/supabase-js";
import type { createClient } from "@/lib/supabase/server";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Turns the signed-in user's pending workspace invites into memberships.
 * Safe to call on every request: it does nothing when there's nothing pending.
 * Returns the ids of the workspaces the user just joined.
 */
export async function claimPendingInvites(supabase: ServerClient, user: Pick<User, "id" | "email">) {
  const email = user.email?.trim();
  if (!email) return [];

  const { data: invites, error } = await supabase
    .from("workspace_invites")
    .select("id, workspace_id, role, company_id, invited_name, expires_at")
    .ilike("email", escapeLike(email))
    .is("accepted_at", null);
  if (error) {
    console.error("Couldn't load pending invites:", error.message);
    return [];
  }

  const joined: string[] = [];
  for (const invite of invites ?? []) {
    if (invite.expires_at && new Date(invite.expires_at) < new Date()) continue;

    let companyId = invite.company_id;
    if (!companyId) {
      const { data } = await supabase.rpc("resolve_company_for_email", {
        p_workspace_id: invite.workspace_id,
        p_email: email,
      });
      companyId = typeof data === "string" ? data : null;
    }

    const { error: memberError } = await supabase.from("workspace_members").insert({
      workspace_id: invite.workspace_id,
      user_id: user.id,
      role: invite.role,
      company_id: companyId,
    });
    // 23505: already a member, so the invite only needs marking as accepted.
    if (memberError && memberError.code !== "23505") {
      console.error("Couldn't accept workspace invite:", memberError.message);
      continue;
    }

    await supabase
      .from("workspace_invites")
      .update({ accepted_at: new Date().toISOString(), accepted_by: user.id, company_id: companyId })
      .eq("id", invite.id);

    if (invite.invited_name?.trim()) {
      await supabase
        .from("profiles")
        .update({ full_name: invite.invited_name.trim() })
        .eq("id", user.id)
        .is("full_name", null);
    }
    joined.push(invite.workspace_id);
  }
  return joined;
}
