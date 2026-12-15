import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { claimPendingInvites } from "@/lib/invites";
import { AppShell } from "@/components/app-shell";
import { WorkspacesList } from "@/components/workspaces-list";

export default async function WorkspacesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const showAll = (await searchParams).all !== undefined;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Covers sign-ins that don't go through an email link, e.g. password logins.
  await claimPendingInvites(supabase, user);

  const { data: workspaces, error } = await supabase
    .from("workspace_members")
    .select(`
      role,
      workspaces:workspace_id (
        id,
        name,
        created_at,
        created_by
      )
    `)
    .eq("user_id", user.id);

  if (error) {
    console.error(error);
  }

  const formatted = workspaces?.map((w: unknown) => {
    const row = w as { role: string; workspaces: { id: string; name: string; created_at: string; created_by: string } };
    return {
      ...row.workspaces,
      user_role: row.role as "admin" | "member",
    };
  }) ?? [];

  if (formatted.length === 1 && !showAll) {
    redirect(`/workspaces/${formatted[0].id}`);
  }

  return (
    <AppShell>
      <WorkspacesList workspaces={formatted} />
    </AppShell>
  );
}
