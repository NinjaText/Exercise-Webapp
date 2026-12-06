"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FormField } from "@/components/shared/form-section";
import { pluralize } from "@/lib/utils/formatting";
import { extendMemberTrialAction } from "@/actions/admin-club-actions";

export function ExtendTrialButton({ userId, disabled }: { userId: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(7);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const confirm = () => {
    if (!Number.isInteger(days) || days < 1 || days > 90) {
      setError("Enter a whole number of days from 1 to 90");
      document.getElementById(`extend-days-${userId}`)?.focus();
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await extendMemberTrialAction(userId, days);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Trial extended by ${pluralize(days, "day")}`);
      setOpen(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <DialogTrigger render={<Button variant="outline" size="sm" disabled={disabled} />}>Extend trial</DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Extend trial</DialogTitle>
          <DialogDescription>Adds days to the later of today and the current trial end.</DialogDescription>
        </DialogHeader>
        <FormField label="Days to extend" htmlFor={`extend-days-${userId}`} error={error ?? undefined}>
          <Input
            id={`extend-days-${userId}`}
            type="number"
            min={1}
            max={90}
            value={days}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `extend-days-${userId}-error` : undefined}
            onChange={(e) => {
              setDays(Number(e.target.value));
              setError(null);
            }}
          />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={confirm} disabled={pending}>
            {pending ? "Extending…" : "Extend"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
