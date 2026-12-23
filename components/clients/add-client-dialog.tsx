"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { inviteClientAction } from "@/actions/invite-client-action";
import { bulkInviteAction, type InviteEmailResult } from "@/actions/bulk-invite-action";
import {
  getAssignableProgramsAction,
  type AssignableProgramOption,
} from "@/actions/program-actions";
import { Button, buttonVariants, type ButtonProps } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/form-section";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BulkInviteTab } from "@/components/shared/bulk-invite-tab";
import { AssignProgramDialog } from "@/components/programs/assign-program-dialog";
import { toast } from "sonner";
import { CircleCheck, Loader2, UserPlus } from "lucide-react";
import { cn } from "@/lib/utils";
import { callAction } from "@/lib/utils/call-action";

/** The invitee, as captured by this dialog, once the invitation has been sent. */
interface InvitedClient {
  email: string;
  firstName: string;
  lastName: string;
}

const EMPTY_FORM = { firstName: "", lastName: "", email: "", phone: "" };

type FormErrors = Partial<Record<"firstName" | "email", string>>;
/** Input ids per validated field, so the first invalid one can take focus on submit. */
const FIELD_IDS = { firstName: "client-first-name", email: "client-email" } as const;

export function AddClientDialog({
  triggerClassName,
  triggerVariant = "default",
}: {
  triggerClassName?: string;
  triggerVariant?: ButtonProps["variant"];
} = {}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [invited, setInvited] = useState<InvitedClient | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [programs, setPrograms] = useState<AssignableProgramOption[]>([]);
  const [loadingPrograms, setLoadingPrograms] = useState(false);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function updateField(field: keyof typeof EMPTY_FORM, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => (field in prev ? { ...prev, [field]: undefined } : prev));
  }

  function resetAndClose() {
    setOpen(false);
    setForm(EMPTY_FORM);
    setErrors({});
    setInvited(null);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const email = form.email.trim();
    const firstName = form.firstName.trim();
    const found: FormErrors = {};
    if (!firstName) found.firstName = "Enter the client's first name";
    if (!email) found.email = "Enter the client's email address";
    setErrors(found);
    const first = (Object.keys(FIELD_IDS) as (keyof typeof FIELD_IDS)[]).find((key) => found[key]);
    if (first) {
      document.getElementById(FIELD_IDS[first])?.focus();
      return;
    }

    startTransition(async () => {
      // A thrown action (expired session, dropped connection) must land in
      // the toast below, not the route error boundary — the form stays up.
      const result = await callAction(() =>
        inviteClientAction({
          email,
          firstName,
          lastName: form.lastName,
          phone: form.phone,
        }),
      );

      if (result.success) {
        toast.success(
          "Invitation sent"
        );
        // Stay open on a success panel so the trainer can immediately queue a
        // program for the invitee without re-finding them later.
        setInvited({ email, firstName, lastName: form.lastName.trim() });
      } else if ("code" in result && result.code === "client_limit") {
        const upgradeHref = result.upgradeHref;
        toast.error(result.error, {
          duration: 10_000,
          action: { label: "Upgrade plan", onClick: () => router.push(upgradeHref) },
        });
      } else {
        toast.error(result.error ?? "Couldn't send the invitation");
      }
    });
  }

  async function handleOpenAssign() {
    setLoadingPrograms(true);
    const result = await callAction(() => getAssignableProgramsAction());
    setLoadingPrograms(false);

    if (!result.success) {
      toast.error(result.error ?? "Failed to load your programs");
      return;
    }
    if (result.data.length === 0) {
      toast.error("You don't have any programs to assign yet");
      return;
    }
    setPrograms(result.data);
    setAssignOpen(true);
  }

  async function handleBulkInvite(emails: string[]): Promise<InviteEmailResult[]> {
    const result = await callAction(() => bulkInviteAction(emails));
    if (!result.success) {
      toast.error(result.error ?? "Couldn't send the invites");
      return emails.map((e) => ({ email: e, success: false, error: result.error }));
    }
    return result.results;
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : resetAndClose())}>
        <DialogTrigger className={cn(buttonVariants({ variant: triggerVariant }), triggerClassName)}>
          <UserPlus className="size-4" />
          Invite client
        </DialogTrigger>
        <DialogContent className="sm:max-w-lg">
          {invited ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <CircleCheck className="size-5 text-success" />
                  Invitation sent
                </DialogTitle>
                <DialogDescription>
                  {invited.firstName} will get an email at {invited.email} to join your
                  organization.
                </DialogDescription>
              </DialogHeader>
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={resetAndClose}>
                  Done
                </Button>
                <Button onClick={handleOpenAssign} disabled={loadingPrograms}>
                  {loadingPrograms && <Loader2 className="mr-2 size-4 animate-spin" />}
                  Assign a program
                </Button>
              </div>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Invite clients</DialogTitle>
                <DialogDescription>
                  Invite one client by email, or upload a CSV to invite many at once.
                </DialogDescription>
              </DialogHeader>
              <Tabs defaultValue="single" className="mt-2">
                <TabsList className="w-full">
                  <TabsTrigger value="single" className="flex-1">
                    One client
                  </TabsTrigger>
                  <TabsTrigger value="bulk" className="flex-1">
                    Upload a list
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="single">
                  <form onSubmit={handleSubmit} noValidate>
                    <div className="mt-4 space-y-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormField label="First name" htmlFor="client-first-name" required error={errors.firstName}>
                          <Input
                            id="client-first-name"
                            placeholder="Jane"
                            value={form.firstName}
                            onChange={(e) => updateField("firstName", e.target.value)}
                            autoFocus
                            disabled={isPending}
                            aria-invalid={errors.firstName ? true : undefined}
                            aria-describedby={errors.firstName ? "client-first-name-error" : undefined}
                          />
                        </FormField>
                        <FormField label="Last name (optional)" htmlFor="client-last-name">
                          <Input
                            id="client-last-name"
                            placeholder="Doe"
                            value={form.lastName}
                            onChange={(e) => updateField("lastName", e.target.value)}
                            disabled={isPending}
                          />
                        </FormField>
                      </div>
                      <FormField label="Client email" htmlFor="client-email" required error={errors.email}>
                        <Input
                          id="client-email"
                          type="email"
                          placeholder="client@example.com"
                          value={form.email}
                          onChange={(e) => updateField("email", e.target.value)}
                          disabled={isPending}
                          aria-invalid={errors.email ? true : undefined}
                          aria-describedby={errors.email ? "client-email-error" : undefined}
                        />
                      </FormField>
                      <FormField label="Phone (optional)" htmlFor="client-phone">
                        <Input
                          id="client-phone"
                          type="tel"
                          placeholder="+1 555 123 4567"
                          value={form.phone}
                          onChange={(e) => updateField("phone", e.target.value)}
                          disabled={isPending}
                        />
                      </FormField>
                    </div>
                    <div className="mt-4 flex justify-end">
                      <Button type="submit" disabled={isPending}>
                        {isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
                        Send invitation
                      </Button>
                    </div>
                  </form>
                </TabsContent>
                <TabsContent value="bulk" className="mt-4">
                  <BulkInviteTab onInvite={handleBulkInvite} onDone={resetAndClose} />
                </TabsContent>
              </Tabs>
            </>
          )}
        </DialogContent>
      </Dialog>

      {invited && (
        <AssignProgramDialog
          open={assignOpen}
          onOpenChange={setAssignOpen}
          clients={[]}
          programs={programs}
          lockedClient={{
            firstName: invited.firstName,
            lastName: invited.lastName,
            pendingEmail: invited.email,
          }}
          onAssigned={resetAndClose}
        />
      )}
    </>
  );
}
