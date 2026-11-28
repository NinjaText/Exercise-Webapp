"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ChevronDown, Layers, ListOrdered, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { FormField } from "@/components/shared/form-section";
import { SectionCard } from "@/components/shared/section-card";
import { parseDollarsToCents } from "@/lib/utils/money";
import { createClubAction, updateClubAction } from "@/actions/admin-club-actions";

export type ClubFormValues = {
  name: string;
  joinSlug: string;
  joinCode: string;
  trialDays: number;
  /** USD per month, e.g. "14.99". We create the Stripe price. */
  membershipAmount: string;
  /** USD per month; empty = coaching not offered (unless `priceNotes.coaching` is set, then empty = keep). */
  coachingAmount: string;
  starterProgramIds: string[];
  /** Resources (on-demand); unordered, every member gets all of them at once. */
  resourceProgramIds: string[];
  /** Trial runs inside Stripe Checkout with a card; no access before checkout. */
  trialRequiresCard: boolean;
  /** /join/<slug> works without an access code. */
  openJoin: boolean;
};

/**
 * Edit only: set for a price the form couldn't pre-fill (Stripe unreadable,
 * or not a USD monthly price). That field starts empty, and empty then means
 * "keep the current price", never "remove".
 */
export type ClubPriceNotes = { membership?: string; coaching?: string };

type Props = {
  /** Scheduled programs for the starter picker. */
  globalPrograms: { id: string; name: string }[];
  /** Resources (on-demand) for the resource picker. */
  resourcePrograms: { id: string; name: string }[];
} & (
  | { mode: "create" }
  | { mode: "edit"; clerkOrgId: string; initial: ClubFormValues; priceNotes?: ClubPriceNotes }
);

/** What the actions receive: the form values plus keep flags. */
export function clubFormPayload(values: ClubFormValues, notes: ClubPriceNotes) {
  const free = /^\$?0+(\.0{1,2})?$/.test(values.membershipAmount.trim());
  return {
    ...values,
    trialRequiresCard: values.trialRequiresCard && !free,
    keepMembershipPrice: Boolean(notes.membership) && !values.membershipAmount.trim(),
    keepCoachingPrice: Boolean(notes.coaching) && !values.coachingAmount.trim(),
  };
}

export type ClubFormErrors = Partial<Record<keyof ClubFormValues, string>>;

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CODE_RE = /^[A-Z0-9-]{4,32}$/;
const MIN_CENTS = 100;
const MAX_CENTS = 1_000_000;

function amountError(raw: string, label: string): string | undefined {
  const cents = parseDollarsToCents(raw);
  if (cents === null) return `${label} must be a dollar amount like 14.99.`;
  if (cents < MIN_CENTS || cents > MAX_CENTS) return `${label} must be between $1 and $10,000.`;
  return undefined;
}

/**
 * The same rules lib/services/club.service.ts enforces, checked before submit
 * so each problem shows under its own field instead of as one toast. The
 * server still validates; this only decides what the admin sees first.
 */
export function validateClubForm(values: ClubFormValues, notes: ClubPriceNotes = {}): ClubFormErrors {
  const errors: ClubFormErrors = {};
  const name = values.name.trim();
  if (!name) errors.name = "Name is required.";
  else if (name.length > 120) errors.name = "Name can be at most 120 characters.";

  const slug = values.joinSlug.trim().toLowerCase();
  if (!slug) errors.joinSlug = "Join link is required.";
  else if (!SLUG_RE.test(slug) || slug.length > 60)
    errors.joinSlug = "Use lowercase letters, numbers and single dashes (max 60).";

  const code = values.joinCode.trim().toUpperCase();
  if (!code) errors.joinCode = "Access code is required.";
  else if (!CODE_RE.test(code)) errors.joinCode = "Access code must be 4–32 letters, numbers or dashes.";

  const membership = values.membershipAmount.trim();
  const free = /^\$?0+(\.0{1,2})?$/.test(membership);
  if (!membership) {
    if (!notes.membership) errors.membershipAmount = "Membership price is required (enter 0 for a free club).";
  } else if (!free) {
    const err = amountError(membership, "Membership price");
    if (err) errors.membershipAmount = err;
  }

  const coaching = values.coachingAmount.trim();
  if (coaching) {
    const err = amountError(coaching, "Coaching price");
    if (err) errors.coachingAmount = err;
  }

  if (!free && (!Number.isInteger(values.trialDays) || values.trialDays < 1 || values.trialDays > 365))
    errors.trialDays = "Trial must be 1–365 days.";

  if (values.starterProgramIds.length === 0) errors.starterProgramIds = "Pick at least one starter program.";

  return errors;
}

/** Input ids per field, so the first invalid one can take focus on submit. */
const FIELD_IDS: Partial<Record<keyof ClubFormValues, string>> = {
  name: "club-name",
  joinSlug: "club-slug",
  joinCode: "club-code",
  membershipAmount: "club-membership-amount",
  coachingAmount: "club-coaching-amount",
  trialDays: "club-trial",
};

const EMPTY: ClubFormValues = {
  name: "",
  joinSlug: "",
  joinCode: "",
  trialDays: 7,
  membershipAmount: "",
  coachingAmount: "",
  starterProgramIds: [],
  resourceProgramIds: [],
  trialRequiresCard: false,
  openJoin: false,
};

/** A labelled on/off setting with a one-line explanation. */
function ToggleRow({
  id, label, hint, checked, disabled, onChange,
}: { id: string; label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-3 sm:col-span-2">
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} className="mt-0.5" />
      <div className="flex flex-col gap-0.5">
        <Label htmlFor={id} className="text-body">{label}</Label>
        <p className="text-caption">{hint}</p>
      </div>
    </div>
  );
}

/** An input with a fixed prefix and/or suffix, styled like the plain Input. */
function AffixInput({
  prefix,
  suffix,
  ...props
}: { prefix?: string; suffix?: string } & React.ComponentProps<"input">) {
  return (
    <InputGroup className="rounded-md bg-surface shadow-xs hover:border-border-strong">
      {prefix && (
        <InputGroupAddon>
          <InputGroupText>{prefix}</InputGroupText>
        </InputGroupAddon>
      )}
      <InputGroupInput {...props} />
      {suffix && (
        <InputGroupAddon align="inline-end">
          <InputGroupText>{suffix}</InputGroupText>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}

/**
 * Searchable multi-select for programs. Stays open while ticking so several
 * can be added in one go; ticking appends (keeps the starter order), unticking
 * removes.
 */
function ProgramPicker({
  label,
  placeholder,
  emptyLabel,
  programs,
  selected,
  onChange,
}: {
  label: string;
  placeholder: string;
  /** Shown (disabled) when there is nothing to pick from; says what to create first. */
  emptyLabel: string;
  programs: { id: string; name: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={programs.length === 0}
        render={
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-label={label}
            className="w-full justify-between font-normal text-muted-foreground"
          />
        }
      >
        <span className="truncate">{programs.length === 0 ? emptyLabel : placeholder}</span>
        <ChevronDown className="size-4 shrink-0 opacity-50" />
      </PopoverTrigger>
      <PopoverContent className="w-(--anchor-width) min-w-72 p-0" align="start">
        <Command>
          <CommandInput placeholder="Search programs…" />
          <CommandList>
            <CommandEmpty>No programs found.</CommandEmpty>
            <CommandGroup>
              {programs.map((p) => (
                <CommandItem
                  key={p.id}
                  value={`${p.name} ${p.id}`}
                  data-checked={selected.includes(p.id)}
                  onSelect={() => toggle(p.id)}
                >
                  <span className="truncate">{p.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function ClubForm(props: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const initial = props.mode === "edit" ? props.initial : EMPTY;
  const [values, setValues] = useState<ClubFormValues>(initial);
  const [errors, setErrors] = useState<ClubFormErrors>({});
  const { globalPrograms, resourcePrograms } = props;
  const notes: ClubPriceNotes = props.mode === "edit" ? (props.priceNotes ?? {}) : {};
  const dirty = props.mode === "edit" && JSON.stringify(values) !== JSON.stringify(initial);
  const isFree = /^\$?0+(\.0{1,2})?$/.test(values.membershipAmount.trim());

  // Editing a field clears its error; the next submit re-checks everything.
  const set = <K extends keyof ClubFormValues>(key: K, v: ClubFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: v }));
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };
  const invalid = (key: keyof ClubFormValues) => (errors[key] ? { "aria-invalid": true as const } : {});

  const nameOf = (id: string) => globalPrograms.find((p) => p.id === id)?.name ?? id;
  const resourceNameOf = (id: string) => resourcePrograms.find((p) => p.id === id)?.name ?? id;

  const move = (index: number, delta: -1 | 1) => {
    const next = [...values.starterProgramIds];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    set("starterProgramIds", next);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const found = validateClubForm(values, notes);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      const first = Object.keys(found)[0];
      document.getElementById(FIELD_IDS[first as keyof ClubFormValues] ?? "")?.focus();
      return;
    }
    startTransition(async () => {
      const payload = clubFormPayload(values, notes);
      const res =
        props.mode === "edit"
          ? await updateClubAction(props.clerkOrgId, payload)
          : await createClubAction(payload);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(props.mode === "edit" ? "Club updated" : "Club created");
      if (props.mode === "create" && "clerkOrgId" in res) router.push(`/admin/clubs/${res.clerkOrgId}`);
      else router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <SectionCard title="Club details" description="How members find and join the club.">
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label="Name" htmlFor="club-name" className="sm:col-span-2" required error={errors.name}>
            <Input
              id="club-name"
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
              maxLength={120}
              {...invalid("name")}
            />
          </FormField>
          <FormField
            label="Join link"
            htmlFor="club-slug"
            hint="Lowercase letters, numbers and dashes."
            required
            error={errors.joinSlug}
          >
            <AffixInput
              id="club-slug"
              prefix="/join/"
              value={values.joinSlug}
              onChange={(e) => set("joinSlug", e.target.value)}
              maxLength={60}
              {...invalid("joinSlug")}
            />
          </FormField>
          <ToggleRow
            id="club-open-join"
            label="Open join (no access code)"
            hint="Anyone with the join link can sign up. The access code below is then not asked for."
            checked={values.openJoin}
            onChange={(v) => set("openJoin", v)}
          />
          <FormField
            label="Access code"
            htmlFor="club-code"
            hint="Members type this on the join page."
            required
            error={errors.joinCode}
          >
            <Input
              id="club-code"
              value={values.joinCode}
              onChange={(e) => set("joinCode", e.target.value)}
              maxLength={32}
              className="tracking-wide"
              {...invalid("joinCode")}
            />
          </FormField>
        </div>
      </SectionCard>

      <SectionCard title="Trial and pricing" description="Prices are in USD. We create the Stripe prices for you.">
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            label="Membership price"
            htmlFor="club-membership-amount"
            hint={notes.membership ?? (isFree ? "Free club: members join with no trial and no billing." : "Charged monthly after the trial. $1 to $10,000, or 0 for a free club.")}
            required={!notes.membership}
            error={errors.membershipAmount}
          >
            <AffixInput
              id="club-membership-amount"
              prefix="$"
              suffix="/ month"
              inputMode="decimal"
              placeholder="14.99"
              value={values.membershipAmount}
              onChange={(e) => set("membershipAmount", e.target.value)}
              {...invalid("membershipAmount")}
            />
          </FormField>
          <FormField
            label="Coaching price"
            htmlFor="club-coaching-amount"
            hint={notes.coaching ?? "Optional paid add-on. Leave empty to not offer coaching."}
            error={errors.coachingAmount}
          >
            <AffixInput
              id="club-coaching-amount"
              prefix="$"
              suffix="/ month"
              inputMode="decimal"
              placeholder="30.00"
              value={values.coachingAmount}
              onChange={(e) => set("coachingAmount", e.target.value)}
              {...invalid("coachingAmount")}
            />
          </FormField>
          <FormField
            label="Free trial"
            htmlFor="club-trial"
            hint={isFree ? "Not used while membership is free." : "Days before the first charge."}
            required={!isFree}
            error={errors.trialDays}
          >
            <AffixInput
              id="club-trial"
              type="number"
              suffix="days"
              min={1}
              max={365}
              disabled={isFree}
              value={values.trialDays}
              onChange={(e) => set("trialDays", Number(e.target.value))}
              {...invalid("trialDays")}
            />
          </FormField>
          <ToggleRow
            id="club-trial-card"
            label="Require a card to start the trial"
            hint={
              isFree
                ? "Not used while membership is free."
                : "Members start the trial in Stripe Checkout with a card and are billed automatically when it ends. No access until checkout is done."
            }
            checked={values.trialRequiresCard && !isFree}
            disabled={isFree}
            onChange={(v) => set("trialRequiresCard", v)}
          />
        </div>
      </SectionCard>

      <SectionCard
        title="Starter programs"
        count={values.starterProgramIds.length}
        description="Members receive these in order, one after another. Scheduled programs only. At least one is required."
      >
        <div className="flex flex-col gap-3">
          {errors.starterProgramIds && (
            <p id="club-starters-error" role="alert" className="text-caption text-danger-foreground">
              {errors.starterProgramIds}
            </p>
          )}
          {values.starterProgramIds.length > 0 ? (
            <ol className="divide-y divide-border overflow-hidden rounded-lg border border-border">
              {values.starterProgramIds.map((id, i) => (
                <li key={id} className="flex items-center gap-3 bg-surface py-2 pr-2 pl-3">
                  <span
                    aria-hidden
                    className="flex size-6 shrink-0 items-center justify-center rounded-full bg-neutral-soft text-caption font-medium tabular-nums text-neutral-foreground"
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-body text-foreground">{nameOf(id)}</span>
                  <div className="flex shrink-0 items-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Move up"
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Move down"
                      disabled={i === values.starterProgramIds.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Remove"
                      className="text-muted-foreground hover:text-danger-foreground"
                      onClick={() => set("starterProgramIds", values.starterProgramIds.filter((x) => x !== id))}
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <div className="flex items-center gap-3 rounded-lg border border-dashed border-border px-4 py-5">
              <ListOrdered className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <p className="text-body text-muted-foreground">No starter programs yet. Add one below.</p>
            </div>
          )}
          <ProgramPicker
            label="Add starter programs"
            placeholder="Add programs…"
            emptyLabel="No scheduled Global Programs yet — publish one first"
            programs={globalPrograms}
            selected={values.starterProgramIds}
            onChange={(ids) => set("starterProgramIds", ids)}
          />
        </div>
      </SectionCard>

      <SectionCard
        title="Resources"
        count={values.resourceProgramIds.length}
        description="Anytime routines like warm-ups, mobility and recovery. Every member gets all of these as soon as they join, alongside their starter programs. Optional."
      >
        <div className="flex flex-col gap-3">
          {values.resourceProgramIds.length > 0 ? (
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
              {values.resourceProgramIds.map((id) => (
                <li key={id} className="flex items-center gap-3 bg-surface py-2 pr-2 pl-3">
                  <Layers className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-body text-foreground">{resourceNameOf(id)}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove"
                    className="shrink-0 text-muted-foreground hover:text-danger-foreground"
                    onClick={() => set("resourceProgramIds", values.resourceProgramIds.filter((x) => x !== id))}
                  >
                    <X className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex items-center gap-3 rounded-lg border border-dashed border-border px-4 py-5">
              <Layers className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <p className="text-body text-muted-foreground">No resources yet.</p>
            </div>
          )}
          <ProgramPicker
            label="Add resources"
            placeholder="Add resources…"
            emptyLabel="No on-demand Global Programs yet — publish one first"
            programs={resourcePrograms}
            selected={values.resourceProgramIds}
            onChange={(ids) => set("resourceProgramIds", ids)}
          />
        </div>
      </SectionCard>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
        {dirty && <p className="text-caption sm:mr-auto">You have unsaved changes.</p>}
        {dirty && (
          <Button type="button" variant="outline" disabled={pending} onClick={() => setValues(initial)}>
            Discard
          </Button>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : props.mode === "edit" ? "Save changes" : "Create club"}
        </Button>
      </div>
    </form>
  );
}
