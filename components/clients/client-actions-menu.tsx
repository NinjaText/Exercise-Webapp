"use client";

import { useState, useTransition } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { MoreHorizontal, Archive, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { archiveClientAction, restoreClientAction } from "@/actions/client-actions";
import { callAction } from "@/lib/utils/call-action";

interface ClientActionsMenuProps {
  clientId: string;
  isActive: boolean;
}

export function ClientActionsMenu({ clientId, isActive }: ClientActionsMenuProps) {
  const [isPending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);

  function handleArchive() {
    setConfirmOpen(false);
    startTransition(async () => {
      const result = await callAction(() => archiveClientAction(clientId));
      if (result.success) toast.success("Client marked inactive");
      else toast.error(result.error ?? "Couldn't mark the client inactive");
    });
  }

  function handleRestore() {
    startTransition(async () => {
      const result = await callAction(() => restoreClientAction(clientId));
      if (result.success) toast.success("Client marked active");
      else toast.error(result.error ?? "Couldn't mark the client active");
    });
  }

  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" className="size-10 sm:size-8" aria-label="Client actions" />}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        disabled={isPending}
      >
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="bottom"
        align="end"
        className="w-44"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {isActive ? (
          <DropdownMenuItem onClick={() => setConfirmOpen(true)} className="gap-2">
            <Archive className="size-4" />
            Mark inactive
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onClick={handleRestore} className="gap-2">
            <RotateCcw className="size-4" />
            Mark active
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
    <ConfirmDialog
      open={confirmOpen}
      onOpenChange={setConfirmOpen}
      title="Mark client inactive?"
      description="They move to the inactive list and any club coaching subscription is cancelled. You can mark them active again later."
      confirmLabel="Mark inactive"
      variant="destructive"
      onConfirm={handleArchive}
    />
    </>
  );
}
