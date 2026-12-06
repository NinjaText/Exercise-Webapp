"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { sendMessageAction } from "@/actions/message-actions";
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
import { FormField } from "@/components/shared/form-section";
import { UserAvatar } from "@/components/shared/user-avatar";
import { PenSquare, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { callAction } from "@/lib/utils/call-action";

interface Contact {
  id: string;
  firstName: string;
  lastName: string;
  imageUrl?: string | null;
  role: string;
}

interface NewMessageDialogProps {
  contacts: Contact[];
}

export function NewMessageDialog({ contacts }: NewMessageDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // A client has exactly one trainer to write to: pre-selected, so the message
  // can be typed and sent without first clicking the only card there is.
  const onlyContact = contacts.length === 1 ? contacts[0] : null;
  const [selectedContact, setSelectedContact] = useState<Contact | null>(onlyContact);
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<{ recipient?: string; content?: string }>({});

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setContent("");
      setSelectedContact(onlyContact);
      setErrors({});
    }
  }

  async function handleSend() {
    const found: { recipient?: string; content?: string } = {};
    if (!selectedContact) found.recipient = "Select a recipient";
    if (!content.trim()) found.content = "Write a message";
    setErrors(found);
    if (!selectedContact || found.content) {
      document.getElementById(found.recipient ? "new-message-to" : "new-message-content")?.focus();
      return;
    }

    setLoading(true);
    const result = await callAction(() =>
      sendMessageAction({
        recipientId: selectedContact.id,
        content: content.trim(),
      }),
    );
    setLoading(false);

    if (result.success) {
      toast.success("Message sent");
      handleOpenChange(false);
      // Land in the thread, and re-render the inbox list behind it so the new
      // thread (or the bumped preview) shows without a manual reload.
      router.push(`/messages/${selectedContact.id}`);
      router.refresh();
    } else {
      toast.error(result.error ?? "Failed to send message");
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger className={cn(buttonVariants(), "gap-1.5 px-2.5 sm:px-3")} aria-label="New message">
        <PenSquare className="size-4" />
        <span className="hidden sm:inline">New message</span>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New message</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 pt-2">
          {/* Contact list */}
          <FormField label="To" htmlFor="new-message-to" error={errors.recipient}>
            {contacts.length === 0 ? (
              <p className="text-body text-muted-foreground">
                No contacts available. Clients need to be linked first.
              </p>
            ) : (
              <div
                id="new-message-to"
                tabIndex={-1}
                role="group"
                aria-describedby={errors.recipient ? "new-message-to-error" : undefined}
                className={cn(
                  "max-h-48 space-y-1 overflow-y-auto rounded-lg border border-input p-1 outline-none",
                  errors.recipient && "border-destructive",
                )}
              >
                {contacts.map((contact) => (
                  <button
                    key={contact.id}
                    type="button"
                    onClick={() => {
                      setSelectedContact(contact);
                      setErrors((prev) => ({ ...prev, recipient: undefined }));
                    }}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-body transition-colors",
                      selectedContact?.id === contact.id
                        ? "bg-primary text-primary-foreground"
                        : "hover:bg-muted"
                    )}
                  >
                    <UserAvatar imageUrl={contact.imageUrl} firstName={contact.firstName} lastName={contact.lastName} />
                    <div className="min-w-0">
                      <p className="font-medium">
                        {contact.firstName} {contact.lastName}
                      </p>
                      <p className={cn(
                        "text-caption capitalize",
                        selectedContact?.id === contact.id
                          ? "text-primary-foreground/70"
                          : "text-muted-foreground"
                      )}>
                        {contact.role.toLowerCase()}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </FormField>

          {/* Message textarea */}
          <FormField label="Message" htmlFor="new-message-content" error={errors.content}>
            <Textarea
              id="new-message-content"
              value={content}
              aria-invalid={errors.content ? true : undefined}
              aria-describedby={errors.content ? "new-message-content-error" : undefined}
              onChange={(e) => {
                setContent(e.target.value);
                if (errors.content) setErrors((prev) => ({ ...prev, content: undefined }));
              }}
              placeholder="Write your message..."
              rows={4}
              className="resize-none"
            />
          </FormField>

          <DialogFooter>
            <Button variant="outline" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSend}
              disabled={loading || contacts.length === 0}
            >
              {loading && <Loader2 className="mr-2 size-4 animate-spin" />}
              Send
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
