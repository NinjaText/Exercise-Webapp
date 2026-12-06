"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormField } from "@/components/shared/form-section";
import { deleteAssessmentAction, updateAssessmentAction } from "@/actions/assessment-actions";
import { assessmentValueError, assessmentValueRange } from "@/lib/validators/assessment";
import { callAction } from "@/lib/utils/call-action";

export interface AssessmentRowActionsProps {
  assessment: {
    id: string;
    assessmentType: string;
    /** Display label for the type, e.g. "Pain Level". */
    typeLabel: string;
    value: number;
    unit: string;
    notes: string | null;
  };
}

/**
 * The "…" menu on an assessment row: edit the measurement and notes in a
 * dialog, or delete the row after a confirm. The type and client stay fixed —
 * a wrong type is a new record, not an edit.
 */
export function AssessmentRowActions({ assessment }: AssessmentRowActionsProps) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [value, setValue] = useState(String(assessment.value));
  const [notes, setNotes] = useState(assessment.notes ?? "");
  const [missingValue, setMissingValue] = useState(false);
  const [isPending, startTransition] = useTransition();

  const range = assessmentValueRange(assessment.assessmentType);
  const parsedValue = value === "" ? null : Number(value);
  const valueError = parsedValue === null ? null : assessmentValueError(assessment.assessmentType, parsedValue);

  function openEdit() {
    setValue(String(assessment.value));
    setNotes(assessment.notes ?? "");
    setMissingValue(false);
    setEditOpen(true);
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const fieldId = `assessment-value-${assessment.id}`;
    if (parsedValue === null) {
      setMissingValue(true);
      document.getElementById(fieldId)?.focus();
      return;
    }
    if (valueError) {
      document.getElementById(fieldId)?.focus();
      return;
    }
    startTransition(async () => {
      const result = await callAction(() =>
        updateAssessmentAction(assessment.id, { value: parsedValue, notes: notes || undefined })
      );
      if (result.success) {
        toast.success("Assessment updated");
        setEditOpen(false);
        router.refresh();
      } else {
        toast.error(result.error ?? "Couldn't update the assessment");
      }
    });
  }

  function handleDelete() {
    startTransition(async () => {
      const result = await callAction(() => deleteAssessmentAction(assessment.id));
      if (result.success) {
        toast.success("Assessment deleted");
        router.refresh();
      } else {
        toast.error(result.error ?? "Couldn't delete the assessment");
      }
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="relative z-10"
              aria-label={`Actions for ${assessment.typeLabel}`}
            />
          }
          disabled={isPending}
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={openEdit}>
            <Pencil />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={() => setConfirmOpen(true)}>
            <Trash2 />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSave} noValidate>
            <DialogHeader>
              <DialogTitle>Edit {assessment.typeLabel.toLowerCase()}</DialogTitle>
              <DialogDescription>Correct the measurement or its notes. The type can&rsquo;t change.</DialogDescription>
            </DialogHeader>
            <div className="mt-4 flex flex-col gap-4">
              <FormField
                label={`Value${assessment.unit ? ` (${assessment.unit})` : ""}`}
                htmlFor={`assessment-value-${assessment.id}`}
                required
                error={(missingValue ? "Enter a value" : valueError) ?? undefined}
                hint={range.max !== null ? `${range.min} to ${range.max}` : undefined}
              >
                <Input
                  id={`assessment-value-${assessment.id}`}
                  type="number"
                  step="0.01"
                  min={range.min}
                  max={range.max ?? undefined}
                  value={value}
                  onChange={(e) => {
                    setValue(e.target.value);
                    setMissingValue(false);
                  }}
                  aria-invalid={missingValue || valueError ? true : undefined}
                  aria-describedby={missingValue || valueError ? `assessment-value-${assessment.id}-error` : undefined}
                  autoFocus
                />
              </FormField>
              <FormField label="Notes (optional)" htmlFor={`assessment-notes-${assessment.id}`}>
                <Textarea
                  id={`assessment-notes-${assessment.id}`}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                />
              </FormField>
            </div>
            <DialogFooter className="mt-6">
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)} disabled={isPending}>
                Cancel
              </Button>
              <Button type="submit" disabled={isPending || Boolean(valueError)}>
                {isPending && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />}
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Delete this assessment?"
        description={`The ${assessment.typeLabel.toLowerCase()} reading of ${assessment.value}${assessment.unit} will be removed from the progress history. This cannot be undone.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </>
  );
}
