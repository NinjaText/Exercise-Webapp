"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormField } from "@/components/shared/form-section";
import { toast } from "sonner";
import { assignCheckInAction } from "@/actions/checkin-actions";
import { callAction } from "@/lib/utils/call-action";
import { UserPlus } from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Client {
  id: string;
  firstName: string;
  lastName: string;
}

interface Props {
  templateId: string;
  templateName: string;
  clients: Client[];
}

// ─── Component ────────────────────────────────────────────────────────────────

export function AssignCheckInDialog({
  templateId,
  templateName,
  clients,
}: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [clientId, setClientId] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);

  async function handleAssign() {
    if (!clientId) {
      setClientError("Select a client");
      document.getElementById("client-select")?.focus();
      return;
    }

    setAssigning(true);
    try {
      const result = await callAction(() => assignCheckInAction(templateId, clientId));
      if (result.success) {
        toast.success("Check-in assigned");
        setOpen(false);
        setClientId("");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setAssigning(false);
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => setOpen(true)}
        className="min-w-0 flex-1 gap-2"
      >
        <UserPlus className="size-4" />
        Assign to client
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign check-in to client</DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="rounded-lg border border-border bg-surface-muted px-4 py-3">
              <p className="text-caption">Template</p>
              <p className="mt-0.5 font-semibold">{templateName}</p>
            </div>

            <FormField label="Client" htmlFor="client-select" error={clientError ?? undefined}>
              {clients.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No clients linked to your account yet.
                </p>
              ) : (
                <Select
                  value={clientId}
                  onValueChange={(v) => {
                    setClientId(v ?? "");
                    setClientError(null);
                  }}
                >
                  <SelectTrigger
                    id="client-select"
                    aria-invalid={clientError ? true : undefined}
                    aria-describedby={clientError ? "client-select-error" : undefined}
                  >
                    <SelectValue placeholder="Choose a client...">
                      {(value: string | null) => {
                        const client = clients.find((c) => c.id === value);
                        return client ? `${client.firstName} ${client.lastName}` : "Choose a client...";
                      }}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {clients.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.firstName} {p.lastName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setOpen(false);
                setClientId("");
                setClientError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={handleAssign}
              disabled={assigning || clients.length === 0}
              className="gap-2"
            >
              <UserPlus className="size-4" />
              {assigning ? "Assigning..." : "Assign check-in"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
