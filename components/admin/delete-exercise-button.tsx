"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { deleteExerciseAction } from "@/actions/exercise-actions";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";

export function DeleteExerciseButton({ exerciseId, exerciseName }: { exerciseId: string; exerciseName: string }) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function handleConfirm() {
    startTransition(async () => {
      const result = await deleteExerciseAction(exerciseId);
      if (result.success) {
        toast.success(`"${exerciseName}" deleted`);
        setOpen(false);
        router.refresh();
      } else {
        toast.error(result.error);
        setOpen(false);
      }
    });
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Trash2 className="size-3" />
        Delete
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete "${exerciseName}"?`}
        description="This removes it from the exercise library platform-wide."
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        variant="destructive"
        pending={isPending}
        onConfirm={handleConfirm}
      />
    </>
  );
}
