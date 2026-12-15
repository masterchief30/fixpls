import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getAuthCallbackUrl } from "@/lib/auth-redirect";
import { supabaseEnv } from "@/lib/supabase/client";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Emails a workspace member a password reset or sign-in link. Only that workspace's admins may send it. */
export async function POST(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const env = supabaseEnv();
  if (!env) return Response.json({ ok: true });

  const { userId } = await params;
  const body = (await request.json().catch(() => null)) as { workspaceId?: unknown; kind?: unknown } | null;
  const workspaceId = typeof body?.workspaceId === "string" ? body.workspaceId : "";
  const kind = body?.kind;
  if (!UUID.test(userId) || !UUID.test(workspaceId) || (kind !== "password_reset" && kind !== "sign_in")) {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { data: memberships } = await supabase
    .from("workspace_members")
    .select("user_id, role")
    .eq("workspace_id", workspaceId)
    .in("user_id", [user.id, userId]);
  const rows = (memberships ?? []) as { user_id: string; role: string }[];
  if (rows.find((row) => row.user_id === user.id)?.role !== "admin") {
    return Response.json({ error: "Only workspace admins can do this" }, { status: 403 });
  }
  if (!rows.some((row) => row.user_id === userId)) {
    return Response.json({ error: "That person isn't in this workspace" }, { status: 404 });
  }

  const { data: profile } = await supabase.from("profiles").select("email").eq("id", userId).maybeSingle();
  const email = (profile as { email: string | null } | null)?.email;
  if (!email) return Response.json({ error: "That person has no email address" }, { status: 404 });

  // Without PKCE the link signs in on whichever device opens it, not only in the admin's browser.
  const mailer = createSupabaseClient(env.url, env.key, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const origin = new URL(request.url).origin;
  const { error } =
    kind === "password_reset"
      ? await mailer.auth.resetPasswordForEmail(email, { redirectTo: getAuthCallbackUrl("/reset-password", origin) })
      : await mailer.auth.signInWithOtp({
          email,
          options: { shouldCreateUser: false, emailRedirectTo: getAuthCallbackUrl(`/workspaces/${workspaceId}`, origin) },
        });
  if (error) return Response.json({ error: error.message }, { status: 502 });

  return Response.json({ ok: true });
}
