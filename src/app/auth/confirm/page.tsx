"use client";

import { useEffect } from "react";
import type { EmailOtpType } from "@supabase/supabase-js";
import { AuthBackground } from "@/components/auth-background";
import { linkErrorFromParams, safeNextPath } from "@/lib/auth-redirect";
import { createClient } from "@/lib/supabase/client";

/** Signs in from an emailed link that doesn't depend on the browser that requested it. */
async function completeSignIn(): Promise<string> {
  const query = new URLSearchParams(window.location.search);
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const next = safeNextPath(query.get("next"));

  const linkError = linkErrorFromParams(fragment) ?? linkErrorFromParams(query);
  if (linkError) return `/login?error=${linkError}`;

  const supabase = createClient();
  const tokenHash = query.get("token_hash");
  const type = query.get("type") as EmailOtpType | null;
  const accessToken = fragment.get("access_token");
  const refreshToken = fragment.get("refresh_token");

  const { error } =
    tokenHash && type
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : accessToken && refreshToken
        ? await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
        : { error: new Error("The link has no sign-in details") };
  if (error) {
    console.error("Email link sign-in failed:", error.message);
    return "/login?error=link_failed";
  }
  return next;
}

export default function ConfirmPage() {
  useEffect(() => {
    void completeSignIn()
      .catch((err: unknown) => {
        console.error("Email link sign-in failed:", err);
        return "/login?error=link_failed";
      })
      .then((url) => window.location.replace(url));
  }, []);

  return (
    <AuthBackground>
      <p className="text-sm text-zinc-300">Signing you in…</p>
    </AuthBackground>
  );
}
