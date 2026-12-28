import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * The plsfix agent skill, as Markdown. `fixpls install-skill` fetches it and writes it into a skills folder.
 * The site's address is filled in, so setup commands in the skill point at this deployment.
 */

export const dynamic = "force-dynamic";

function siteOrigin(request: Request) {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (configured) return /^https?:\/\//i.test(configured) ? configured : `https://${configured}`;
  return new URL(request.url).origin;
}

export async function GET(request: Request) {
  const raw = await readFile(join(process.cwd(), "skills", "plsfix", "SKILL.md"), "utf8");
  const body = raw.replace(/https:\/\/your-site/g, siteOrigin(request));
  return new Response(body, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
