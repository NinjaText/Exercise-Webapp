"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { sendBroadcastMessageAction } from "@/actions/message-actions";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { FormField } from "@/components/shared/form-section";
import { Checkbox } from "@/components/ui/checkbox";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Megaphone, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { pluralize } from "@/lib/utils/formatting";

interface Contact {
  id: string;
  firstName: string;
  lastName: string;
  imageUrl?: string | null;
  role: string;
}

interface BroadcastMessageDialogProps {
  contacts: Contact[];
}

export function BroadcastMessageDialog({ contacts }: BroadcastMessageDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<{ recipients?: string; content?: string }>({});

  const allSelected = contacts.length > 0 && selectedIds.size === contacts.length;

  function toggleContact(id: string) {
    setErrors((prev) => ({ ...prev, recipients: undefined }));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setErrors((prev) => ({ ...prev, recipients: undefined }));
    setSelectedIds((prev) =>
      prev.size === contacts.length ? new Set() : new Set(contacts.map((c) => c.id)),
    );
  }

  function reset() {
    setContent("");
    setSelectedIds(new Set());
    setErrors({});
  }

  async function handleSend() {
    const found: { recipients?: string; content?: string } = {};
    if (selectedIds.size === 0) found.recipients = "Select at least one recipient";
    if (!content.trim()) found.content = "Write a message";
    setErrors(found);
    if (found.recipients || found.content) {
      document.getElementById(found.recipients ? "broadcast-recipients" : "broadcast-content")?.focus();
      return;
    }

    setLoading(true);
    const result = await sendBroadcastMessageAction(
      allSelected
        ? { sendToAll: true, content: content.trim() }
        : { recipientIds: Array.from(selectedIds), content: content.trim() },
    );
    setLoading(false);

    if (result.success) {
      toast.success(
        `Message sent to ${pluralize(result.sentCount, "client")}`,
      );
      setOpen(false);
      reset();
      router.refresh();
    } else {
      toast.error(result.error ?? "Failed to send broadcast");
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setErrors({});
      }}
    >
      <DialogTrigger
        className={cn(buttonVariants({ variant: "outline" }), "gap-1.5 px-2.5 sm:px-3")}
        aria-label="Broadcast message"
      >
        <Megaphone className="size-4" />
        <span className="hidden sm:inline">Broadcast</span>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Broadcast message</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 pt-2">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="broadcast-recipients">Recipients</Label>
              {contacts.length > 0 && (
                <label className="flex cursor-pointer items-center gap-2 text-body text-muted-foreground">
                  <Checkbox checked={allSelected} onCheckedChange={toggleAll} />
                  Select all
                </label>
              )}
            </div>
            {contacts.length === 0 ? (
              <p className="text-body text-muted-foreground">
                No clients available. Clients need to be linked first.
              </p>
            ) : (
              <div
                id="broadcast-recipients"
                tabIndex={-1}
                role="group"
                aria-describedby={errors.recipients ? "broadcast-recipients-error" : undefined}
                className={cn(
                  "max-h-48 space-y-1 overflow-y-auto rounded-lg border border-input p-1 outline-none",
                  errors.recipients && "border-destructive",
                )}
              >
                {contacts.map((contact) => (
                  <label
                    key={contact.id}
                    className="flex w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-left text-body transition-colors hover:bg-muted"
                  >
                    <Checkbox
                      checked={selectedIds.has(contact.id)}
                      onCheckedChange={() => toggleContact(contact.id)}
                    />
                    <UserAvatar imageUrl={contact.imageUrl} firstName={contact.firstName} lastName={contact.lastName} />
                    <div className="min-w-0">
                      <p className="font-medium">
                        {contact.firstName} {contact.lastName}
                      </p>
                      <p className="text-caption capitalize text-muted-foreground">
                        {contact.role.toLowerCase()}
                      </p>
                    </div>
                  </label>
                ))}
              </div>
            )}
            {errors.recipients && (
              <p id="broadcast-recipients-error" role="alert" className="text-caption text-danger-foreground">
                {errors.recipients}
              </p>
            )}
          </div>

          <FormField label="Message" htmlFor="broadcast-content" error={errors.content}>
            <Textarea
              id="broadcast-content"
              value={content}
              aria-invalid={errors.content ? true : undefined}
              aria-describedby={errors.content ? "broadcast-content-error" : undefined}
              onChange={(e) => {
                setContent(e.target.value);
                if (errors.content) setErrors((prev) => ({ ...prev, content: undefined }));
              }}
              placeholder="Write a message to your clients..."
              rows={4}
              className="resize-none"
            />
          </FormField>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSend}
              disabled={loading || contacts.length === 0}
            >
              {loading && <Loader2 className="mr-2 size-4 animate-spin" />}
              Send to {selectedIds.size || 0}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
