"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { UserAvatar } from "@/components/shared/user-avatar";
import { FormField } from "@/components/shared/form-section";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { assignProgramAction } from "@/actions/program-actions";
import { queuePendingProgramAssignmentAction } from "@/actions/pending-program-assignment-actions";
import { format } from "date-fns";
import { getProgramSchedulingType } from "@/lib/utils/program-scheduling";
import { getDisplayName } from "@/lib/utils/display-name";
import {
  ASSIGN_KIND_COPY,
  AssignKindSelector,
  ProgramPicker,
  ProgramTile,
  SchedulingPill,
  type AssignKind,
  type PickerProgram,
  type PickerSort,
} from "@/components/programs/program-picker";

export type AssignProgramOption = PickerProgram;

/**
 * An invited-but-not-yet-registered client. No `User` row exists for them yet,
 * so the assignment is queued against their email and applied when they join.
 */
export interface LockedClient {
  firstName: string;
  lastName?: string;
  pendingEmail: string;
}

/** A real, registered client the dialog assigns to straight away. */
export interface TargetClient {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  imageUrl?: string | null;
}

interface Props {
  /** The program being assigned. Omit in the two modes where the user picks one. */
  programId?: string;
  /** Display name for `programId`, so the dialog can name what it is assigning. */
  programName?: string;
  clients: { id: string; firstName: string; lastName: string }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * The target program's scheduling type, in `programId` mode. On-Demand
   * ("Resource") programs have no schedule, so the Start Date field is hidden
   * and no date is submitted. Undefined/null is treated as SCHEDULED (see
   * getProgramSchedulingType).
   */
  schedulingType?: string | null;
  /**
   * Deferred-assignment mode: the client is fixed and display-only (they don't
   * exist yet), and a program picker replaces the client picker. Requires
   * `programs`. Submitting queues the assignment instead of applying it.
   */
  lockedClient?: LockedClient;
  /**
   * Client-targeted mode: an existing client is fixed and the trainer picks a
   * program for them. Requires `programs`. Submitting assigns immediately.
   */
  targetClient?: TargetClient;
  /** Programs offered by the picker in `lockedClient` / `targetClient` mode. */
  programs?: AssignProgramOption[];
  assignAction?: (input: {
    programId: string;
    clientId: string;
    startDate?: string | null;
  }) => Promise<{ success: boolean; error?: string; data?: unknown }>;
  /** Called after a successful assign/queue, in addition to closing the dialog. */
  onAssigned?: () => void;
  /** Pre-selects a client, e.g. when arriving from that client's profile. */
  initialClientId?: string;
}

export function AssignProgramDialog({
  programId,
  programName,
  clients,
  open,
  onOpenChange,
  schedulingType,
  lockedClient,
  targetClient,
  programs = [],
  assignAction,
  onAssigned,
  initialClientId,
}: Props) {
  const router = useRouter();
  const [clientId, setClientId] = useState(initialClientId ?? "");
  const [selectedProgramId, setSelectedProgramId] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ program?: string; client?: string }>({});
  const [startDate, setStartDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [saving, setSaving] = useState(false);

  // Picker state. Kept here rather than inside ProgramPicker so switching the
  // assign kind can clear the search and chip along with the selection.
  const [kind, setKind] = useState<AssignKind>("SCHEDULED");
  const [search, setSearch] = useState("");
  const [facet, setFacet] = useState<string | null>(null);
  const [sort, setSort] = useState<PickerSort>("recent");

  const isDeferred = Boolean(lockedClient);
  const picksProgram = isDeferred || Boolean(targetClient);

  const effectiveProgramId = picksProgram ? selectedProgramId : programId ?? "";

  // In the picker modes the tab *is* the scheduling type, so a selection can
  // never disagree with it; otherwise it comes from the fixed program.
  const isOnDemand = picksProgram
    ? kind === "ON_DEMAND"
    : getProgramSchedulingType({ schedulingType }) === "ON_DEMAND";

  const counts = useMemo(
    () =>
      programs.reduce(
        (acc, program) => {
          acc[getProgramSchedulingType(program)] += 1;
          return acc;
        },
        { SCHEDULED: 0, ON_DEMAND: 0 } as Record<AssignKind, number>
      ),
    [programs]
  );

  const person = lockedClient
    ? {
        firstName: lockedClient.firstName,
        lastName: lockedClient.lastName ?? null,
        email: lockedClient.pendingEmail,
        imageUrl: null,
      }
    : targetClient
      ? {
          firstName: targetClient.firstName ?? null,
          lastName: targetClient.lastName ?? null,
          email: targetClient.email ?? null,
          imageUrl: targetClient.imageUrl ?? null,
        }
      : null;
  const personName = person ? getDisplayName(person) : "";

  // Reopening the dialog for a different client or program must not inherit the
  // previous run's picker state.
  useEffect(() => {
    if (!open) return;
    setSelectedProgramId("");
    setSearch("");
    setFacet(null);
    setClientId(initialClientId ?? "");
  }, [open, initialClientId]);

  function handleKindChange(next: AssignKind) {
    setKind(next);
    setSelectedProgramId("");
    setSearch("");
    setFacet(null);
  }

  async function handleAssign() {
    if (!effectiveProgramId && !picksProgram) {
      // The program is fixed by the caller, so this is not a field the user can fix.
      toast.error("No program selected");
      return;
    }
    const nextErrors: { program?: string; client?: string } = {};
    if (!effectiveProgramId) nextErrors.program = isOnDemand ? "Select a resource" : "Select a program";
    if (!picksProgram && !clientId) nextErrors.client = "Select a client";
    setFieldErrors(nextErrors);
    if (nextErrors.program || nextErrors.client) {
      document.getElementById(nextErrors.program ? "assign-program-error" : "assign-client")?.focus();
      return;
    }

    setSaving(true);
    try {
      const isoStartDate = isOnDemand ? null : new Date(startDate).toISOString();

      const result = isDeferred
        ? await queuePendingProgramAssignmentAction({
            invitedEmail: lockedClient!.pendingEmail,
            programId: effectiveProgramId,
            startDate: isoStartDate,
          })
        : await (assignAction ?? assignProgramAction)({
            programId: effectiveProgramId,
            clientId: targetClient ? targetClient.id : clientId,
            startDate: isoStartDate,
          });

      if (result.success) {
        if (isDeferred) {
          toast.success(`Program queued — it'll be assigned once ${personName} joins`);
        } else {
          toast.success(
            isOnDemand
              ? "Resource assigned — available to client now"
              : "Program assigned and sessions scheduled"
          );
        }
        onOpenChange(false);
        onAssigned?.();
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setSaving(false);
    }
  }

  const title = person
    ? `Assign to ${personName}`
    : isOnDemand
      ? "Assign resource to client"
      : "Assign program to client";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-h-[90dvh] sm:max-w-2xl">
        <DialogHeader className="shrink-0 border-b border-border px-4 pt-5 pb-4 sm:px-6 sm:pt-6">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        {/* Header and footer stay pinned; only this body scrolls, so the title
            and the Assign button are always on screen. min-w-0 stops the
            picker's min-content width stretching past max-w-2xl. */}
        <div className="min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">
          {person && (
            <div className="flex items-center gap-3">
              <UserAvatar
                imageUrl={person.imageUrl}
                firstName={person.firstName}
                lastName={person.lastName}
                email={person.email}
                size="md"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{personName}</p>
                {person.email && person.email !== personName && (
                  <p className="truncate text-xs text-muted-foreground">{person.email}</p>
                )}
              </div>
            </div>
          )}

          {isDeferred && (
            <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
              They haven&apos;t joined yet — this is queued and applied automatically the
              moment their account is created.
            </p>
          )}

          {picksProgram ? (
            <>
              <div className="space-y-2">
                <p className="text-sm font-medium">What would you like to assign?</p>
                <AssignKindSelector value={kind} onChange={handleKindChange} counts={counts} />
              </div>

              <ProgramPicker
                programs={programs}
                kind={kind}
                selectedId={selectedProgramId}
                onSelect={(id) => {
                  setSelectedProgramId(id);
                  setFieldErrors((prev) => ({ ...prev, program: undefined }));
                }}
                search={search}
                onSearchChange={setSearch}
                facet={facet}
                onFacetChange={setFacet}
                sort={sort}
                onSortChange={setSort}
              />
              {fieldErrors.program && (
                <p id="assign-program-error" role="alert" tabIndex={-1} className="text-caption text-danger-foreground outline-none">
                  {fieldErrors.program}
                </p>
              )}
            </>
          ) : (
            <>
              {/* The program is already chosen here, so it is stated rather than
                  picked — the trainer still needs to see which kind it is. */}
              <div className="space-y-2">
                <Label>Assigning</Label>
                <div className="flex items-center gap-3 rounded-md border border-border px-3 py-3">
                  <ProgramTile kind={isOnDemand ? "ON_DEMAND" : "SCHEDULED"} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">
                      {programName ?? ASSIGN_KIND_COPY[isOnDemand ? "ON_DEMAND" : "SCHEDULED"].title}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {ASSIGN_KIND_COPY[isOnDemand ? "ON_DEMAND" : "SCHEDULED"].blurb}
                    </p>
                  </div>
                  <SchedulingPill kind={isOnDemand ? "ON_DEMAND" : "SCHEDULED"} />
                </div>
              </div>

              <FormField label="Client" htmlFor="assign-client" error={fieldErrors.client}>
                <Select
                  value={clientId}
                  onValueChange={(v) => {
                    setClientId(v ?? "");
                    setFieldErrors((prev) => ({ ...prev, client: undefined }));
                  }}
                >
                  <SelectTrigger
                    id="assign-client"
                    aria-invalid={!!fieldErrors.client}
                    aria-describedby={fieldErrors.client ? "assign-client-error" : undefined}
                  >
                    <SelectValue placeholder="Select a client">
                      {(value: string | null) => {
                        const client = clients.find((c) => c.id === value);
                        return client
                          ? `${client.firstName} ${client.lastName}`
                          : "Select a client";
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
              </FormField>
            </>
          )}

          {isOnDemand ? (
            <p className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">
              This is a resource — it has no schedule. Once assigned it&apos;s available
              to the client to use any time, and it never counts toward adherence.
            </p>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="assign-start-date">Start date</Label>
              <Input
                id="assign-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="sm:max-w-xs"
              />
              {isDeferred && (
                <p className="text-xs text-muted-foreground">
                  If this date has passed by the time they join, their program starts that
                  day instead.
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 border-t border-border px-4 py-4 sm:px-6">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleAssign}
            disabled={saving || (picksProgram && !selectedProgramId)}
          >
            {saving
              ? isDeferred
                ? "Saving..."
                : "Assigning..."
              : isDeferred
                ? isOnDemand
                  ? "Queue resource"
                  : "Queue program"
                : isOnDemand
                  ? "Assign resource"
                  : "Assign program"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
