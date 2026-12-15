import { createBrowserClient } from "@supabase/ssr";
import { getMockClient } from "./mock-client";

export function supabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? { url, key } : null;
}

/** True in demo mode, where data lives in the browser instead of Supabase. */
export function usingDemoData() {
  return supabaseEnv() === null;
}

export function createClient() {
  const env = supabaseEnv();
  if (!env) {
    return getMockClient() as unknown as ReturnType<typeof createBrowserClient>;
  }

  return createBrowserClient(env.url, env.key);
}
