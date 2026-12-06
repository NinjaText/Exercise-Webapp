"use client";

import { useState, useTransition } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { MoreHorizontal, Archive, RotateCcw, Trash2, Gift, CircleSlash } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import {
  archiveUserAction,
  restoreUserAction,
  deleteUserAction,
  grantFreeAccessAction,
  revokeFreeAccessAction,
} from "@/actions/admin-actions";

interface UserActionsMenuProps {
  userId: string;
  isActive: boolean;
  userName: string;
  /**
   * "granted" = given from this menu (removable here); "env" = set by the
   * BILLING_EXEMPT_EMAILS / SUPER_ADMIN_EMAILS settings (not removable here).
   */
  freeAccess: "none" | "granted" | "env";
}

/**
 * Shows the server's message when it is a readable sentence (e.g. the house
 * coach refusal) and the fallback when it is a raw exception string.
 */
function readableError(error: string | undefined, fallback: string): string {
  if (!error || /^\w*Error\b|NEXT_/.test(error)) return fallback;
  return error;
}

type Dialog = "archive" | "delete" | "grant" | "revoke" | null;

export function UserActionsMenu({ userId, isActive, userName, freeAccess }: UserActionsMenuProps) {
  const [isPending, startTransition] = useTransition();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [note, setNote] = useState("");

  function closeDialog(open: boolean) {
    if (!open) setDialog(null);
  }

  function handleGrantFreeAccess() {
    startTransition(async () => {
      const result = await grantFreeAccessAction(userId, note);
      if (result.success) {
        toast.success(
          result.stoppedSubscriptions > 0
            ? `Free access given to ${userName}. Their subscription won't renew`
            : `Free access given to ${userName}`
        );
        setDialog(null);
        setNote("");
      } else toast.error(result.error);
    });
  }

  function handleRevokeFreeAccess() {
    startTransition(async () => {
      const result = await revokeFreeAccessAction(userId);
      if (result.success) toast.success(`Free access removed for ${userName}`);
      else toast.error("Couldn't remove free access");
      setDialog(null);
    });
  }

  function handleArchive() {
    startTransition(async () => {
      const result = await archiveUserAction(userId);
      if (result.success) toast.success("User archived");
      else toast.error(readableError(result.error, "Couldn't archive user"));
      setDialog(null);
    });
  }

  function handleRestore() {
    startTransition(async () => {
      const result = await restoreUserAction(userId);
      if (result.success) toast.success("User restored");
      else toast.error("Couldn't restore user");
    });
  }

  function handleDelete() {
    startTransition(async () => {
      const result = await deleteUserAction(userId);
      if (result.success) toast.success("User deleted");
      else toast.error(readableError((result as { success: false; error: string }).error, "Couldn't delete user"));
      setDialog(null);
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label="User actions" />}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          disabled={isPending}
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="bottom"
          align="end"
          className="w-48"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {isActive ? (
            <DropdownMenuItem onClick={() => setDialog("archive")} className="gap-2">
              <Archive className="size-4" />
              Archive
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={handleRestore} className="gap-2">
              <RotateCcw className="size-4" />
              Restore
            </DropdownMenuItem>
          )}
          {freeAccess === "none" && (
            <DropdownMenuItem onClick={() => setDialog("grant")} className="gap-2">
              <Gift className="size-4" />
              Give free access
            </DropdownMenuItem>
          )}
          {freeAccess === "granted" && (
            <DropdownMenuItem onClick={() => setDialog("revoke")} className="gap-2">
              <CircleSlash className="size-4" />
              Remove free access
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          {/* Delete is offered regardless of active state — deleteUserAction
              still refuses (with a friendly error) when related data exists,
              so there's no need to force an archive step first. */}
          <DropdownMenuItem onClick={() => setDialog("delete")} variant="destructive" className="gap-2">
            <Trash2 className="size-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmDialog
        open={dialog === "archive"}
        onOpenChange={closeDialog}
        title={`Archive ${userName}?`}
        description="They're signed out and can't use the app until you restore them. Their data is kept."
        confirmLabel="Archive"
        pendingLabel="Archiving…"
        variant="destructive"
        pending={isPending}
        onConfirm={handleArchive}
      />

      <ConfirmDialog
        open={dialog === "grant"}
        onOpenChange={closeDialog}
        title={`Give ${userName} free access?`}
        description={
          "They keep full access without paying MIA. If they're on a free trial or a subscription, it won't renew, " +
          "so they won't be charged again. Programs or coaching they bought from a coach aren't affected."
        }
        confirmLabel="Give free access"
        pendingLabel="Saving…"
        pending={isPending}
        onConfirm={handleGrantFreeAccess}
      >
        <div className="space-y-1.5">
          <Label htmlFor={`free-access-note-${userId}`}>Note (optional)</Label>
          <Input
            id={`free-access-note-${userId}`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={200}
            placeholder="e.g. Partner clinic, comped for 2027"
          />
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === "revoke"}
        onOpenChange={closeDialog}
        title={`Remove free access for ${userName}?`}
        description="They'll go back to normal billing and be asked to subscribe to keep using MIA. Their free trial isn't repeated."
        confirmLabel="Remove free access"
        pendingLabel="Removing…"
        variant="destructive"
        pending={isPending}
        onConfirm={handleRevokeFreeAccess}
      />

      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={closeDialog}
        title={`Delete ${userName}?`}
        description="This permanently deletes the user and all their data. This cannot be undone."
        confirmLabel="Delete permanently"
        pendingLabel="Deleting…"
        variant="destructive"
        pending={isPending}
        onConfirm={handleDelete}
      />
    </>
  );
}
