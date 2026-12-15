import { createClient } from "@supabase/supabase-js";

/**
 * Service-role client for server code that runs without a signed-in user, like webhooks.
 * It bypasses row level security, so never use it with input that hasn't been authenticated.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
