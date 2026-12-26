import { createHash, createHmac } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * API tokens (migration 0021) let agents and the command line tool act as the person who
 * created the token. Requests then run through Supabase as that person, so row level
 * security and the database triggers apply exactly as they do in the browser.
 */

export const API_TOKEN_PREFIX = "fpk_";

export type ApiAuth =
  | { ok: true; userId: string; supabase: SupabaseClient }
  | { ok: false; status: 401 | 503; message: string };

interface AccessToken {
  token: string;
  /** Milliseconds since the epoch. */
  expiresAt: number;
}

const accessTokens = new Map<string, AccessToken>();
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

function base64url(value: string | Buffer) {
  return Buffer.from(value).toString("base64url");
}

/** A Supabase access token signed with the project's (legacy) JWT secret. */
function signAccessToken(secret: string, url: string, userId: string): AccessToken {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + 60 * 60;
  const head = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64url(
    JSON.stringify({
      iss: `${url.replace(/\/+$/, "")}/auth/v1`,
      sub: userId,
      aud: "authenticated",
      role: "authenticated",
      iat: now,
      exp: expiresAt,
    })
  );
  const signature = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return { token: `${head}.${body}.${signature}`, expiresAt: expiresAt * 1000 };
}

/**
 * Without the JWT secret, Supabase Auth issues the access token: the server creates a one-time
 * sign-in link for the person and redeems it straight away. No email is sent.
 */
async function issueAccessToken(admin: SupabaseClient, url: string, key: string, userId: string): Promise<AccessToken> {
  const { data: found, error: userError } = await admin.auth.admin.getUserById(userId);
  const email = found?.user?.email;
  if (userError || !email) throw new Error(userError?.message ?? "The token's owner no longer exists");

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) throw new Error(linkError?.message ?? "Couldn't start a session");

  const anon = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await anon.auth.verifyOtp({ token_hash: tokenHash, type: "email" });
  if (error || !data.session) throw new Error(error?.message ?? "Couldn't start a session");
  return {
    token: data.session.access_token,
    expiresAt: data.session.expires_at ? data.session.expires_at * 1000 : Date.now() + 10 * 60 * 1000,
  };
}

async function accessTokenFor(admin: SupabaseClient, url: string, key: string, userId: string) {
  const cached = accessTokens.get(userId);
  if (cached && cached.expiresAt - Date.now() > REFRESH_MARGIN_MS) return cached.token;
  const secret = process.env.SUPABASE_JWT_SECRET;
  const fresh = secret ? signAccessToken(secret, url, userId) : await issueAccessToken(admin, url, key, userId);
  accessTokens.set(userId, fresh);
  return fresh.token;
}

/** The API token a request carries: "Authorization: Bearer fpk_…" or "X-API-Key: fpk_…". */
export function tokenFromRequest(request: Request) {
  const header = request.headers.get("authorization");
  const bearer = header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  return bearer || request.headers.get("x-api-key")?.trim() || null;
}

export async function authenticate(request: Request): Promise<ApiAuth> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const admin = createAdminClient();
  if (!url || !key || !admin) {
    return { ok: false, status: 503, message: "The API isn't set up on this server: SUPABASE_SECRET_KEY is missing" };
  }

  const token = tokenFromRequest(request);
  if (!token) {
    return { ok: false, status: 401, message: "Send an API token: Authorization: Bearer fpk_…" };
  }
  if (!token.startsWith(API_TOKEN_PREFIX)) {
    return { ok: false, status: 401, message: "That isn't an API token. Tokens start with fpk_." };
  }

  const hash = createHash("sha256").update(token).digest("hex");
  const { data: userId, error } = await admin.rpc("use_api_token", { p_token_hash: hash });
  if (error) {
    const missing = /(could not find the function|does not exist|schema cache)/i.test(error.message);
    return {
      ok: false,
      status: 503,
      message: missing ? "Run supabase migration 0021_api_tokens.sql to turn the API on" : error.message,
    };
  }
  if (typeof userId !== "string") {
    return { ok: false, status: 401, message: "Unknown or revoked API token" };
  }

  let accessToken: string;
  try {
    accessToken = await accessTokenFor(admin, url, key, userId);
  } catch (cause) {
    return { ok: false, status: 503, message: cause instanceof Error ? cause.message : "Couldn't start a session" };
  }

  const supabase = createClient(url, key, {
    accessToken: async () => accessToken,
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return { ok: true, userId, supabase };
}
