const DEFAULT_LOCAL_CALLBACK = "http://localhost:3000/auth/callback";

function normalizeSiteUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  return withProtocol.replace(/\/+$/, "");
}

function getBaseCallbackUrl(origin?: string): string {
  const configured = normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL ?? "");
  if (configured) {
    return `${configured}/auth/callback`;
  }

  if (origin) {
    return `${origin}/auth/callback`;
  }

  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}/auth/callback`;
  }

  return DEFAULT_LOCAL_CALLBACK;
}

/** The site's public address: NEXT_PUBLIC_SITE_URL, else the browser's current origin. */
export function siteOrigin(): string {
  const configured = normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL ?? "");
  if (configured) return configured;
  return typeof window !== "undefined" ? window.location.origin : "";
}

/** `origin` is needed on the server, where there's no window to read it from. */
export function getAuthCallbackUrl(next?: string, origin?: string): string {
  const base = getBaseCallbackUrl(origin);
  return next ? `${base}?next=${encodeURIComponent(next)}` : base;
}

/** Keeps post-login redirects on this site. */
export function safeNextPath(next: string | null | undefined, fallback = "/workspaces") {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
}

/** `?error=` codes the login page explains. */
export type LoginLinkError = "link_failed" | "link_expired";

export function linkErrorFromParams(params: URLSearchParams): LoginLinkError | null {
  if (!params.get("error") && !params.get("error_code")) return null;
  return params.get("error_code") === "otp_expired" ? "link_expired" : "link_failed";
}
