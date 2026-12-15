import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGNED_URL_SECONDS = 60 * 60;

/** Sends workspace members to a short-lived signed URL for the attachment's file. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse("Not found", { status: 404 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Sign in to view this file", { status: 401 });

  // Row-level security only returns attachments from the user's own workspaces.
  const { data: attachment } = await supabase.from("attachments").select("path, name").eq("id", id).maybeSingle();
  if (!attachment) return new NextResponse("Not found", { status: 404 });

  const download = request.nextUrl.searchParams.has("download");
  const { data, error } = await supabase.storage
    .from("attachments")
    .createSignedUrl(attachment.path, SIGNED_URL_SECONDS, download ? { download: attachment.name } : undefined);
  if (error || !data?.signedUrl) return new NextResponse("Not found", { status: 404 });

  const response = NextResponse.redirect(data.signedUrl, 302);
  // Shorter than the signed URL's lifetime, so a cached redirect never points at an expired link.
  response.headers.set("Cache-Control", "private, max-age=1800");
  return response;
}
