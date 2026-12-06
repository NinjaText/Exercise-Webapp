"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { deleteCheckInTemplateAction } from "@/actions/checkin-actions";
import { callAction } from "@/lib/utils/call-action";
import { pluralize } from "@/lib/utils/formatting";

interface TemplateCardMenuProps {
  templateId: string;
  templateName: string;
  assignmentCount: number;
  responseCount: number;
}

/** Edit / delete for one template card on /check-ins. */
export function TemplateCardMenu({ templateId, templateName, assignmentCount, responseCount }: TemplateCardMenuProps) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  function handleDelete() {
    startTransition(async () => {
      const result = await callAction(() => deleteCheckInTemplateAction(templateId));
      if (result.success) {
        toast.success("Template deleted");
        router.refresh();
      } else {
        toast.error(result.error ?? "Failed to delete template");
      }
    });
  }

  const inUse = assignmentCount > 0 || responseCount > 0;
  const description = inUse
    ? `"${templateName}" is assigned to ${pluralize(assignmentCount, "client")} and has ${pluralize(responseCount, "response")}. Deleting it removes those assignments and their answers for good.`
    : `"${templateName}" will be removed. This cannot be undone.`;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${templateName}`} />}
          disabled={isPending}
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => router.push(`/check-ins/templates/${templateId}/edit`)}>
            <Pencil />
            Edit template
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={() => setConfirmOpen(true)}>
            <Trash2 />
            Delete template
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Delete this template?"
        description={description}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </>
  );
}
