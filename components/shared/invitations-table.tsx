"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2, Mail, RotateCw, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataList, type Column } from "@/components/shared/data-list";
import { formatRelative } from "@/lib/utils/dates";
import { EmptyState } from "@/components/shared/empty-state";
import {
  revokeInvitationAction,
  resendInvitationAction,
} from "@/actions/invitation-actions";
import type { InvitationStatus, OrgInvitation } from "@/lib/services/invitation.service";

interface Props {
  invitations: OrgInvitation[];
  clerkOrgId?: string; // present only when rendered from the admin panel
  onChanged?: () => void;
}

const FILTERS: { key: InvitationStatus | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "accepted", label: "Accepted" },
  { key: "expired", label: "Expired" },
  { key: "revoked", label: "Revoked" },
];

const STATUS_ROLE: Record<InvitationStatus, "warning" | "success" | "neutral"> = {
  pending: "warning",
  accepted: "success",
  expired: "neutral",
  revoked: "neutral",
};

export function InvitationsTable({ invitations, clerkOrgId, onChanged }: Props) {
  const [filter, setFilter] = useState<InvitationStatus | "all">("all");
  const [isPending, startTransition] = useTransition();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<OrgInvitation | null>(null);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: invitations.length };
    for (const inv of invitations) c[inv.status] = (c[inv.status] ?? 0) + 1;
    return c;
  }, [invitations]);

  const filtered = filter === "all" ? invitations : invitations.filter((i) => i.status === filter);

  function handleRevoke(invite: OrgInvitation) {
    setPendingId(invite.id);
    startTransition(async () => {
      const result = await revokeInvitationAction(invite.id, invite.email, clerkOrgId);
      if (result.success) {
        toast.success(`Invitation to ${invite.email} revoked`);
        onChanged?.();
      } else {
        toast.error(result.error ?? "Couldn't revoke invitation");
      }
      setPendingId(null);
      setRevokeTarget(null);
    });
  }

  function handleResend(invite: OrgInvitation) {
    setPendingId(invite.id);
    startTransition(async () => {
      const result = await resendInvitationAction(invite.email, clerkOrgId);
      if (result.success) {
        toast.success(`Invitation resent to ${invite.email}`);
        onChanged?.();
      } else {
        toast.error(result.error ?? "Couldn't resend invitation");
      }
      setPendingId(null);
    });
  }

  const columns: Column<OrgInvitation>[] = [
    {
      key: "email",
      header: "Email",
      render: (invite) => <span className="break-all text-foreground">{invite.email}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (invite) => <StatusBadge status={invite.status} role={STATUS_ROLE[invite.status]} size="sm" />,
    },
    {
      key: "sent",
      header: "Sent",
      // Relative text depends on the render time, so server/client differences are expected.
      render: (invite) => (
        <span className="whitespace-nowrap text-caption" suppressHydrationWarning>
          {formatRelative(invite.createdAt)}
        </span>
      ),
    },
    {
      key: "expires",
      header: "Expires",
      className: "hidden sm:table-cell",
      mobile: "hide",
      render: (invite) => (
        <span className="whitespace-nowrap text-caption" suppressHydrationWarning>
          {invite.status === "pending" ? formatRelative(invite.expiresAt) : "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      className: "w-24",
      render: (invite) => {
        const isRowPending = isPending && pendingId === invite.id;
        return (
          <div className="relative z-10 flex justify-end">
            {isRowPending ? (
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            ) : invite.status === "pending" ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => setRevokeTarget(invite)}
              >
                <Ban className="size-3.5" />
                Revoke
              </Button>
            ) : invite.status === "expired" || invite.status === "revoked" ? (
              <Button variant="ghost" size="sm" onClick={() => handleResend(invite)}>
                <RotateCw className="size-3.5" />
                Resend
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  if (invitations.length === 0) {
    return (
      <EmptyState
        icon={Mail}
        title="No invitations yet"
        description="Invitations you send will show up here with their status."
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium sm:py-1 transition-colors ${
              filter === f.key
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:bg-muted/70"
            }`}
          >
            {f.label}
            {counts[f.key] ? ` · ${counts[f.key]}` : ""}
          </button>
        ))}
      </div>

      <DataList
        columns={columns}
        data={filtered}
        keyExtractor={(invite) => invite.id}
        emptyState={<EmptyState size="compact" icon={Mail} title="No invitations match this filter" />}
      />

      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => !open && setRevokeTarget(null)}
        title={`Revoke invitation to ${revokeTarget?.email ?? ""}?`}
        description="They will no longer be able to use this invitation to join. You can send a new one anytime."
        confirmLabel="Revoke invitation"
        pendingLabel="Revoking…"
        variant="destructive"
        pending={isPending}
        onConfirm={() => revokeTarget && handleRevoke(revokeTarget)}
      />
    </div>
  );
}
