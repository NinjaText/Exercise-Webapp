"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MoreVertical, Pencil, Send, Trash2, Building2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
  pushGlobalProgramUpdateAction,
  deleteGlobalProgramAction,
} from "@/actions/global-program-actions";
import { AssignClinicsDialog } from "./assign-clinics-dialog";

interface Props {
  programId: string;
  programName: string;
  clinics: { id: string; name: string }[];
  currentOrganizationIds: string[];
}

export function GlobalProgramActions({
  programId,
  programName,
  clinics,
  currentOrganizationIds,
}: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  // Both are in-app confirmations: a push notifies every organization that
  // has the program, and Archive removes it from their libraries.
  const [pushConfirmOpen, setPushConfirmOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  async function handlePushUpdate() {
    setLoading(true);
    try {
      const result = await pushGlobalProgramUpdateAction(programId);
      if (result.success) {
        toast.success(`Update pushed for "${programName}"`);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    setLoading(true);
    try {
      const result = await deleteGlobalProgramAction(programId);
      if (result.success) {
        toast.success("Program archived");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label="Global program actions" />}
          disabled={loading}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <MoreVertical className="h-4 w-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => router.push(`/admin/global-programs/${programId}/edit`)} className="flex items-center gap-2">
            <Pencil className="h-4 w-4" />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setAssignOpen(true)} className="flex items-center gap-2">
            <Building2 className="h-4 w-4" />
            Assign to Organizations
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setPushConfirmOpen(true)} className="flex items-center gap-2">
            <Send className="h-4 w-4" />
            Push Update Notification
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => setArchiveConfirmOpen(true)}
            className="flex items-center gap-2 text-destructive focus:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
            Archive
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AssignClinicsDialog
        programId={programId}
        clinics={clinics}
        currentOrganizationIds={currentOrganizationIds}
        open={assignOpen}
        onOpenChange={setAssignOpen}
      />
      <ConfirmDialog
        open={pushConfirmOpen}
        onOpenChange={setPushConfirmOpen}
        title={`Push an update for "${programName}"?`}
        description="Every organization that has this program will be told a new version is available. Do this after you've finished editing, not for every small change."
        confirmLabel="Push update"
        onConfirm={() => {
          setPushConfirmOpen(false);
          void handlePushUpdate();
        }}
      />
      <ConfirmDialog
        open={archiveConfirmOpen}
        onOpenChange={setArchiveConfirmOpen}
        title={`Archive "${programName}"?`}
        description="It will no longer appear in any organization's library. Copies that trainers already made are unaffected."
        confirmLabel="Archive"
        variant="destructive"
        onConfirm={() => {
          setArchiveConfirmOpen(false);
          void handleDelete();
        }}
      />
    </>
  );
}
