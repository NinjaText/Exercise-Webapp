"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "default" | "destructive";
  onConfirm: () => void;
  /**
   * While the confirmed action runs: both buttons are disabled, the confirm
   * button shows `pendingLabel` (when given), and the dialog can't be
   * dismissed. The caller closes it when the action settles.
   */
  pending?: boolean;
  pendingLabel?: string;
  /** Keeps the confirm button disabled, e.g. until a type-to-confirm phrase matches. */
  confirmDisabled?: boolean;
  /** Extra content between the description and the buttons (e.g. a note field). */
  children?: React.ReactNode;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "default",
  onConfirm,
  pending = false,
  pendingLabel,
  confirmDisabled = false,
  children,
}: ConfirmDialogProps) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending && !next) return;
        onOpenChange(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{cancelLabel}</AlertDialogCancel>
          {/* The Button destructive variant: the old override used a
              text-destructive-foreground token that does not exist. */}
          <AlertDialogAction
            onClick={onConfirm}
            disabled={pending || confirmDisabled}
            variant={variant === "destructive" ? "destructive" : "default"}
          >
            {pending && pendingLabel ? pendingLabel : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
