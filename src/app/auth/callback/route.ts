import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import { linkErrorFromParams, safeNextPath } from "@/lib/auth-redirect";
import { claimPendingInvites } from "@/lib/invites";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  const linkError = linkErrorFromParams(searchParams);
  if (linkError) {
    return NextResponse.redirect(`${origin}/login?error=${linkError}`);
  }

  if (!code) {
    // Invite links carry the session in the URL fragment, which only the browser can read.
    // Browsers keep the fragment across this redirect.
    return NextResponse.redirect(`${origin}/auth/confirm?next=${encodeURIComponent(next)}`);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    // Usually the link was opened in a different browser from the one that requested it.
    console.error("Auth code exchange failed:", error.message);
    return NextResponse.redirect(`${origin}/login?error=link_failed`);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) await claimPendingInvites(supabase, user);

  return NextResponse.redirect(`${origin}${next}`);
}
