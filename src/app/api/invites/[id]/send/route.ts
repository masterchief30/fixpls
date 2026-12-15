import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getAuthCallbackUrl } from "@/lib/auth-redirect";
import { supabaseEnv } from "@/lib/supabase/client";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Emails a pending invite its sign-in link. Only admins of the invite's workspace may send it. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const env = supabaseEnv();
  if (!env) return Response.json({ ok: true });

  const { id } = await params;
  if (!UUID.test(id)) return Response.json({ error: "Invalid invite" }, { status: 400 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { data: invite } = await supabase
    .from("workspace_invites")
    .select("id, workspace_id, email, invited_name, accepted_at")
    .eq("id", id)
    .maybeSingle();
  if (!invite) return Response.json({ error: "Invite not found" }, { status: 404 });

  // Invitees can read their own invite too, so check the role explicitly.
  const { data: membership } = await supabase
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", invite.workspace_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membership?.role !== "admin") {
    return Response.json({ error: "Only workspace admins can send invites" }, { status: 403 });
  }
  if (invite.accepted_at) return Response.json({ error: "This invite was already accepted" }, { status: 409 });

  // Without PKCE the link signs in on whichever device opens it. A PKCE link only works in the
  // browser that requested it, which for invites is the admin's, not the invitee's.
  const mailer = createSupabaseClient(env.url, env.key, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await mailer.auth.signInWithOtp({
    email: invite.email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: getAuthCallbackUrl(undefined, new URL(request.url).origin),
      data: invite.invited_name?.trim() ? { full_name: invite.invited_name.trim() } : undefined,
    },
  });
  if (error) return Response.json({ error: error.message }, { status: 502 });

  return Response.json({ ok: true });
}
