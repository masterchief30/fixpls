"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { format, formatDistanceToNowStrict } from "date-fns";
import { AlertTriangle, ChevronDown, KeyRound, Mail, MoreHorizontal, RefreshCw, Search, UserMinus, UserPlus, Users, X } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { escapeLike } from "@/lib/invites";
import { createClient } from "@/lib/supabase/client";
import { personName } from "@/lib/tracker";
import type { WorkspaceInvite } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Avatar } from "./icons";
import { PickerProvider, usePicker } from "./picker";
import { toast } from "./toaster";
import { useTracker, useTrackerActions, type Member } from "./tracker-provider";

type Role = "admin" | "member";

const ROLE_LABEL: Record<Role, string> = { admin: "Admin", member: "Coworker" };
const ROLE_OPTIONS = [
  { value: "admin", label: "Admin", detail: "Members and settings" },
  { value: "member", label: "Coworker", detail: "Works on issues" },
];
const INVITE_DAYS = 14;
const MIGRATION_0020 = "0020_member_management.sql";

function missingFunction(message: string | undefined) {
  return !!message && /(could not find the function|does not exist|schema cache)/i.test(message);
}

function timeAgo(iso: string) {
  return Date.now() - new Date(iso).getTime() < 60_000
    ? "just now"
    : formatDistanceToNowStrict(new Date(iso), { addSuffix: true });
}

function inviteExpiry() {
  return new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

/** Resolves to the error message, or null when the request succeeded. */
async function post(url: string, body?: unknown): Promise<string | null> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.ok) return null;
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    return payload?.error ?? `HTTP ${response.status}`;
  } catch (err) {
    return err instanceof Error ? err.message : "Network error";
  }
}

export function MembersDialog({
  open,
  inviting,
  onOpenChange,
}: {
  open: boolean;
  /** Opens with the invite form showing. */
  inviting: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Popup
          data-tracker-overlay
          className="fixed top-[8vh] left-1/2 z-50 flex max-h-[84vh] w-[calc(100%-1.5rem)] max-w-[680px] -translate-x-1/2 flex-col rounded-xl border border-line-strong bg-overlay text-fg shadow-[0_24px_80px_rgba(0,0,0,0.6)] outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98]"
        >
          <PickerProvider>{open && <Members startInviting={inviting} />}</PickerProvider>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Members({ startInviting }: { startInviting: boolean }) {
  const data = useTracker();
  const [supabase] = useState(() => createClient());
  const workspaceId = data.workspace.id;
  const isAdmin = data.isAdmin;
  const [inviting, setInviting] = useState(startInviting && isAdmin);
  const [query, setQuery] = useState("");
  const [invites, setInvites] = useState<WorkspaceInvite[]>([]);
  const [invitesVersion, setInvitesVersion] = useState(0);
  const [signIns, setSignIns] = useState<Map<string, string | null> | null>(null);
  const [needsMigration, setNeedsMigration] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    void supabase
      .from("workspace_invites")
      .select("*")
      .eq("workspace_id", workspaceId)
      .is("accepted_at", null)
      .order("created_at", { ascending: false })
      .then(({ data: rows, error }: { data: WorkspaceInvite[] | null; error: { message: string } | null }) => {
        if (!cancelled && !error) setInvites(rows ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, workspaceId, isAdmin, invitesVersion]);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    void supabase
      .rpc("workspace_member_sign_ins", { p_workspace_id: workspaceId })
      .then(
        ({
          data: rows,
          error,
        }: {
          data: { user_id: string; last_sign_in_at: string | null }[] | null;
          error: { message: string } | null;
        }) => {
          if (cancelled) return;
          if (error) {
            if (missingFunction(error.message)) setNeedsMigration(true);
            return;
          }
          setSignIns(new Map((rows ?? []).map((row) => [row.user_id, row.last_sign_in_at])));
        }
      );
    return () => {
      cancelled = true;
    };
  }, [supabase, workspaceId, isAdmin, data.members]);

  const sortedMembers = useMemo(
    () => data.members.slice().sort((a, b) => personName(a.profile).localeCompare(personName(b.profile))),
    [data.members]
  );
  const memberEmails = useMemo(
    () => new Set(data.members.map((m) => m.profile?.email?.toLowerCase()).filter((email): email is string => !!email)),
    [data.members]
  );

  const needle = query.trim().toLowerCase();
  const visibleMembers = needle
    ? sortedMembers.filter((m) => `${personName(m.profile)} ${m.profile?.email ?? ""}`.toLowerCase().includes(needle))
    : sortedMembers;
  const visibleInvites = invites.filter(
    (invite) =>
      !memberEmails.has(invite.email.toLowerCase()) &&
      (!needle || `${invite.invited_name ?? ""} ${invite.email}`.toLowerCase().includes(needle))
  );

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line-strong px-4 py-3">
        <Users className="size-4 text-fg-muted" />
        <DialogPrimitive.Title className="text-[13px] font-medium text-fg-strong">Members</DialogPrimitive.Title>
        <span className="text-[12px] text-fg-subtle tabular-nums">{data.members.length}</span>
        <div className="flex-1" />
        <DialogPrimitive.Close
          aria-label="Close"
          className="flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-fg-strong/[0.05] hover:text-fg"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      </div>
      <DialogPrimitive.Description className="px-4 pt-3 text-[12.5px] text-fg-muted">
        Everyone in {data.workspace.name}. Admins manage members and settings; coworkers work on issues.
      </DialogPrimitive.Description>

      <div className="flex items-center gap-2 px-4 pt-3">
        <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-line-strong bg-panel px-2.5 focus-within:border-brand/60">
          <Search className="size-3.5 shrink-0 text-fg-subtle" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name or email"
            aria-label="Search members"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-fg-strong outline-none placeholder:text-fg-subtle"
          />
        </label>
        {isAdmin && !inviting && (
          <button
            type="button"
            onClick={() => setInviting(true)}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-brand px-3 text-[12.5px] font-medium text-white hover:bg-brand-hover"
          >
            <UserPlus className="size-3.5" /> Invite people
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-4">
        {needsMigration && (
          <Notice>
            Run supabase migration {MIGRATION_0020} to add existing accounts straight away, see when people last signed in, and
            make sure a workspace always keeps an admin.
          </Notice>
        )}
        {inviting && (
          <InviteForm onClose={() => setInviting(false)} onInvited={() => setInvitesVersion((v) => v + 1)} />
        )}

        <div className="overflow-hidden rounded-lg border border-line">
          {visibleMembers.map((member) => (
            <MemberRow
              key={member.user_id}
              member={member}
              lastSignIn={signIns ? (signIns.get(member.user_id) ?? null) : undefined}
            />
          ))}
          {visibleMembers.length === 0 && (
            <p className="px-3 py-4 text-center text-[12.5px] text-fg-subtle">No members match “{query.trim()}”.</p>
          )}
        </div>

        {isAdmin && visibleInvites.length > 0 && (
          <section className="mt-5">
            <h3 className="mb-1.5 text-[12px] font-medium text-fg-muted">
              Pending invites <span className="text-fg-subtle tabular-nums">{visibleInvites.length}</span>
            </h3>
            <div className="overflow-hidden rounded-lg border border-line">
              {visibleInvites.map((invite) => (
                <InviteRow key={invite.id} invite={invite} onChanged={() => setInvitesVersion((v) => v + 1)} />
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}

function MemberRow({ member, lastSignIn }: { member: Member; lastSignIn: string | null | undefined }) {
  const data = useTracker();
  const { refetchMembers } = useTrackerActions();
  const { openPicker } = usePicker();
  const [supabase] = useState(() => createClient());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const me = member.user_id === data.currentUser.id;
  const name = personName(member.profile);
  const email = member.profile?.email ?? null;
  const company = member.company_id ? data.companyById.get(member.company_id)?.name : undefined;
  const role = (member.role === "admin" ? "admin" : "member") satisfies Role;
  const canManage = data.isAdmin && !me;
  const workspace = data.workspace;

  const changeRole = async (next: Role) => {
    if (next === role) return;
    setBusy(true);
    const { error } = await supabase
      .from("workspace_members")
      .update({ role: next })
      .eq("workspace_id", workspace.id)
      .eq("user_id", member.user_id);
    if (!error) await refetchMembers();
    setBusy(false);
    if (error) toast.error(`Couldn't change ${name}'s role`, error.message);
    else toast(`${name} is now ${next === "admin" ? "an admin" : "a coworker"}`);
  };

  const remove = async () => {
    setBusy(true);
    const { error } = await supabase
      .from("workspace_members")
      .delete()
      .eq("workspace_id", workspace.id)
      .eq("user_id", member.user_id);
    if (!error) await refetchMembers();
    setBusy(false);
    setConfirming(false);
    if (error) toast.error(`Couldn't remove ${name}`, error.message);
    else toast(`Removed ${name} from ${workspace.name}`);
  };

  const sendEmail = async (kind: "password_reset" | "sign_in") => {
    const error = await post(`/api/members/${member.user_id}/email`, { workspaceId: workspace.id, kind });
    const what = kind === "password_reset" ? "password reset link" : "sign-in link";
    if (error) toast.error(`Couldn't send the ${what}`, error);
    else toast(`Sent ${name} a ${what}`, { description: email ?? undefined });
  };

  if (confirming) {
    return (
      <div className="flex min-h-12 flex-wrap items-center gap-2 border-b border-line bg-[#eb5757]/[0.06] px-3 py-2 last:border-b-0">
        <span className="mr-auto min-w-0 text-[12.5px] text-fg">
          Remove {name}? They lose access to {workspace.name} straight away. Their issues and comments stay.
        </span>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          className="h-7 rounded-md px-2.5 text-[12.5px] text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void remove()}
          className="h-7 rounded-md bg-[#eb5757] px-2.5 text-[12.5px] font-medium text-white hover:bg-[#d94a4a] disabled:opacity-50"
        >
          Remove
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-12 items-center gap-3 border-b border-line px-3 last:border-b-0">
      <Avatar name={name} seed={member.user_id} size={28} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13px] text-fg-strong">{name}</span>
          {me && <span className="shrink-0 rounded bg-fg-strong/[0.07] px-1 text-[10.5px] leading-4 text-fg-muted">You</span>}
        </div>
        <div className="truncate text-[12px] text-fg-subtle">{[email, company].filter(Boolean).join(" · ")}</div>
      </div>
      {lastSignIn !== undefined && <LastSignIn at={lastSignIn} joined={member.created_at} />}
      {canManage ? (
        <button
          type="button"
          disabled={busy}
          aria-label={`Role for ${name}: ${ROLE_LABEL[role]}`}
          onClick={(event) =>
            openPicker({
              anchor: event.currentTarget,
              placeholder: "Change role…",
              options: ROLE_OPTIONS,
              selected: [role],
              width: 260,
              onSelect: (value) => void changeRole(value === "admin" ? "admin" : "member"),
            })
          }
          className="inline-flex h-7 w-[96px] shrink-0 items-center justify-between gap-1 rounded-md border border-line-strong px-2 text-[12.5px] text-fg hover:bg-fg-strong/[0.05] disabled:opacity-50"
        >
          {ROLE_LABEL[role]}
          <ChevronDown className="size-3.5 text-fg-subtle" />
        </button>
      ) : (
        <span
          className="w-[96px] shrink-0 px-2 text-[12.5px] text-fg-muted"
          title={me && data.isAdmin ? "Another admin can change your role" : undefined}
        >
          {ROLE_LABEL[role]}
        </span>
      )}
      {data.isAdmin &&
        (canManage ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`Actions for ${name}`}
              disabled={busy}
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-fg-subtle hover:bg-fg-strong/[0.05] hover:text-fg data-popup-open:bg-fg-strong/[0.06]"
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60 bg-overlay ring-line-strong">
              <DropdownMenuItem className="gap-2 text-[13px]" onClick={() => void sendEmail("password_reset")}>
                <KeyRound className="size-3.5" /> Send password reset
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2 text-[13px]" onClick={() => void sendEmail("sign_in")}>
                <Mail className="size-3.5" /> Email a sign-in link
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" className="gap-2 text-[13px]" onClick={() => setConfirming(true)}>
                <UserMinus className="size-3.5" /> Remove from {workspace.name}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="size-7 shrink-0" />
        ))}
    </div>
  );
}

function LastSignIn({ at, joined }: { at: string | null; joined: string }) {
  return (
    <span
      className="hidden w-[132px] shrink-0 truncate text-right text-[12px] sm:block"
      title={`Joined ${format(new Date(joined), "d MMM yyyy")}`}
      suppressHydrationWarning
    >
      {at ? (
        <span className="text-fg-subtle">Signed in {timeAgo(at)}</span>
      ) : (
        <span className="text-[#f2994a]">Never signed in</span>
      )}
    </span>
  );
}

function InviteRow({ invite, onChanged }: { invite: WorkspaceInvite; onChanged: () => void }) {
  const [supabase] = useState(() => createClient());
  const [busy, setBusy] = useState(false);
  const expired = !!invite.expires_at && new Date(invite.expires_at) < new Date();
  const name = invite.invited_name?.trim();
  const role = invite.role === "admin" ? "admin" : "member";

  const resend = async () => {
    setBusy(true);
    const { error } = await supabase.from("workspace_invites").update({ expires_at: inviteExpiry() }).eq("id", invite.id);
    const sendError = error ? error.message : await post(`/api/invites/${invite.id}/send`);
    setBusy(false);
    onChanged();
    if (sendError) toast.error(`Couldn't resend the invite to ${invite.email}`, sendError);
    else toast(`Sent a new invite to ${invite.email}`, { description: `It's valid for ${INVITE_DAYS} days.` });
  };

  const cancel = async () => {
    setBusy(true);
    const { error } = await supabase.from("workspace_invites").delete().eq("id", invite.id);
    setBusy(false);
    if (error) {
      toast.error("Couldn't cancel the invite", error.message);
      return;
    }
    onChanged();
    toast(`Cancelled the invite to ${invite.email}`);
  };

  return (
    <div className="flex h-12 items-center gap-3 border-b border-line px-3 last:border-b-0">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong text-fg-subtle">
        <Mail className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] text-fg">{name || invite.email}</div>
        <div className="truncate text-[12px] text-fg-subtle" suppressHydrationWarning>
          {name && `${invite.email} · `}
          {expired ? (
            <span className="text-[#eb5757]">Expired, resend to renew it</span>
          ) : (
            `Invited ${timeAgo(invite.created_at)}`
          )}
        </div>
      </div>
      <span className="w-[96px] shrink-0 px-2 text-[12.5px] text-fg-muted">{ROLE_LABEL[role]}</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => void resend()}
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-line-strong px-2 text-[12.5px] text-fg-muted hover:bg-fg-strong/[0.05] hover:text-fg disabled:opacity-50"
      >
        <RefreshCw className="size-3.5" /> Resend
      </button>
      <button
        type="button"
        disabled={busy}
        aria-label={`Cancel the invite to ${invite.email}`}
        title="Cancel invite"
        onClick={() => void cancel()}
        className="flex size-7 shrink-0 items-center justify-center rounded-md text-fg-subtle hover:bg-fg-strong/[0.05] hover:text-fg disabled:opacity-50"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

function InviteForm({ onClose, onInvited }: { onClose: () => void; onInvited: () => void }) {
  const data = useTracker();
  const { refetchMembers, refetchCompanyDomains } = useTrackerActions();
  const { openPicker } = usePicker();
  const [supabase] = useState(() => createClient());
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [companyId, setCompanyId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const workspace = data.workspace;
  const address = email.trim().toLowerCase();
  const domain = address.includes("@") ? address.split("@")[1] : "";
  const domainCompanyId = domain
    ? data.companyDomains.find((d) => d.domain.toLowerCase() === domain)?.company_id
    : undefined;
  const effectiveCompanyId = companyId || domainCompanyId || null;
  const companyName = effectiveCompanyId ? data.companyById.get(effectiveCompanyId)?.name : undefined;

  const pickCompany = (anchor: HTMLElement) =>
    openPicker({
      anchor,
      placeholder: "Company…",
      options: [
        { value: "", label: domainCompanyId ? "From the email domain" : "No company", detail: domainCompanyId ? data.companyById.get(domainCompanyId)?.name : undefined },
        ...data.companies.map((c) => ({ value: c.id, label: c.name })),
      ],
      selected: [companyId],
      width: 280,
      onSelect: setCompanyId,
    });

  const linkDomain = async () => {
    if (!companyId || !domain) return;
    await supabase
      .from("company_domains")
      .upsert({ workspace_id: workspace.id, company_id: companyId, domain }, { onConflict: "workspace_id,domain" });
    await refetchCompanyDomains();
  };

  const finish = () => {
    setEmail("");
    setName("");
    setRole("member");
    setCompanyId("");
    onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError("Enter a valid email address.");
      return;
    }
    if (data.members.some((m) => m.profile?.email?.toLowerCase() === address)) {
      setError(`${address} is already in ${workspace.name}.`);
      return;
    }
    setBusy(true);
    setError(null);

    const { data: outcome, error: addError } = await supabase.rpc("add_existing_workspace_member", {
      p_workspace_id: workspace.id,
      p_email: address,
      p_role: role,
      p_company_id: effectiveCompanyId,
    });
    // Before migration 0020 everyone goes through the email invite.
    if (addError && !missingFunction(addError.message)) {
      setBusy(false);
      setError(addError.message);
      return;
    }
    const result = (addError ? null : outcome) as { status?: string; user_id?: string } | null;
    if (result?.status === "already_member") {
      setBusy(false);
      setError(`${address} is already in ${workspace.name}.`);
      return;
    }
    if (result?.status === "added" && result.user_id) {
      await Promise.all([refetchMembers(), linkDomain()]);
      const mailError = await post(`/api/members/${result.user_id}/email`, { workspaceId: workspace.id, kind: "sign_in" });
      setBusy(false);
      if (mailError) toast.error(`Added ${address}, but the sign-in email failed`, mailError);
      else toast(`${address} already had an account, so they're in ${workspace.name} now`, { description: "We emailed them a sign-in link." });
      finish();
      return;
    }

    const payload = {
      workspace_id: workspace.id,
      email: address,
      invited_name: name.trim() || null,
      role,
      company_id: effectiveCompanyId,
      invited_by: data.currentUser.id,
      expires_at: inviteExpiry(),
      accepted_at: null,
      accepted_by: null,
    };
    const { data: existing, error: findError } = await supabase
      .from("workspace_invites")
      .select("id")
      .eq("workspace_id", workspace.id)
      .ilike("email", escapeLike(address))
      .is("accepted_at", null)
      .maybeSingle();
    let inviteId = (existing as { id: string } | null)?.id;
    let saveError = findError?.message;
    if (!saveError && inviteId) {
      const { error: updateError } = await supabase.from("workspace_invites").update(payload).eq("id", inviteId);
      saveError = updateError?.message;
    } else if (!saveError) {
      const { data: inserted, error: insertError } = await supabase
        .from("workspace_invites")
        .insert(payload)
        .select("id")
        .single();
      inviteId = (inserted as { id: string } | null)?.id;
      saveError = insertError?.message ?? (inviteId ? undefined : "Couldn't save the invite.");
    }
    if (saveError || !inviteId) {
      setBusy(false);
      setError(saveError ?? "Couldn't save the invite.");
      return;
    }

    await linkDomain();
    const mailError = await post(`/api/invites/${inviteId}/send`);
    setBusy(false);
    onInvited();
    if (mailError) {
      setError(`The invite is saved, but the email couldn't be sent: ${mailError}`);
      return;
    }
    toast(`Invited ${address}`, { description: `The invite is valid for ${INVITE_DAYS} days.` });
    finish();
  };

  return (
    <form onSubmit={submit} className="mb-4 rounded-lg border border-line-strong bg-fg-strong/[0.02] p-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[13px] font-medium text-fg-strong">Invite people</h3>
        <button
          type="button"
          aria-label="Close the invite form"
          onClick={onClose}
          className="flex size-6 items-center justify-center rounded text-fg-subtle hover:bg-fg-strong/[0.06] hover:text-fg"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          autoFocus
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="name@company.com"
          aria-label="Email"
          className="h-8 w-full rounded-md border border-line-strong bg-panel px-2.5 text-[13px] text-fg-strong outline-none placeholder:text-fg-subtle focus:border-brand/60"
        />
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Name (optional)"
          aria-label="Name"
          maxLength={80}
          className="h-8 w-full rounded-md border border-line-strong bg-panel px-2.5 text-[13px] text-fg-strong outline-none placeholder:text-fg-subtle focus:border-brand/60"
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Role" className="inline-flex h-8 rounded-md border border-line-strong p-0.5">
          {(["member", "admin"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={role === value}
              onClick={() => setRole(value)}
              className={cn(
                "rounded px-2.5 text-[12.5px]",
                role === value ? "bg-fg-strong/[0.09] text-fg-strong" : "text-fg-muted hover:text-fg"
              )}
            >
              {ROLE_LABEL[value]}
            </button>
          ))}
        </div>
        {data.companies.length > 0 && (
          <button
            type="button"
            onClick={(event) => pickCompany(event.currentTarget)}
            className="inline-flex h-8 max-w-[220px] items-center gap-1.5 rounded-md border border-line-strong px-2.5 text-[12.5px] text-fg hover:bg-fg-strong/[0.05]"
          >
            <span className="text-fg-subtle">Company</span>
            <span className="truncate">{companyName ?? "None"}</span>
            <ChevronDown className="size-3.5 shrink-0 text-fg-subtle" />
          </button>
        )}
        <div className="flex-1" />
        <button
          type="submit"
          disabled={busy || !address}
          className="h-8 rounded-md bg-brand px-3 text-[12.5px] font-medium text-white hover:bg-brand-hover disabled:opacity-50"
        >
          {busy ? "Sending…" : "Send invite"}
        </button>
      </div>
      {error && <p className="mt-2 text-[12.5px] text-[#eb5757]">{error}</p>}
      <p className="mt-2 text-[12px] text-fg-subtle">
        People who already have a plsfix account join straight away and get a sign-in link. Everyone else gets an email invite
        that&apos;s valid for {INVITE_DAYS} days.
      </p>
    </form>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="mb-3 flex items-start gap-2 rounded-lg border border-[#f2994a]/30 bg-[#f2994a]/[0.08] px-3 py-2 text-[12.5px] text-fg-muted">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-[#f2994a]" />
      <span>{children}</span>
    </p>
  );
}
