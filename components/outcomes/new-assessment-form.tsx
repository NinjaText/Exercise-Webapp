"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createAssessmentAction } from "@/actions/assessment-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { FormField } from "@/components/shared/form-section";
import { ASSESSMENT_TYPES } from "@/lib/utils/constants";
import { assessmentValueError, assessmentValueRange } from "@/lib/validators/assessment";
import { callAction } from "@/lib/utils/call-action";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";

interface Props {
  role: string;
  selfClientId?: string;
  clients: { id: string; firstName: string; lastName: string }[];
}

const TYPE_ITEMS: Record<string, string> = Object.fromEntries(ASSESSMENT_TYPES.map((t) => [t.value, t.label]));

type FormErrors = Partial<Record<"clientId" | "assessmentType" | "value", string>>;
/** Control ids per field, so the first invalid one can take focus on submit. */
const FIELD_IDS = { clientId: "assessment-client", assessmentType: "assessment-type", value: "assessment-value" } as const;

export function NewAssessmentForm({ role, selfClientId, clients }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [clientId, setClientId] = useState(selfClientId ?? "");
  const [assessmentType, setAssessmentType] = useState("");
  const [value, setValue] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const clientItems: Record<string, string> = Object.fromEntries(
    clients.map((p) => [p.id, `${p.firstName} ${p.lastName}`]),
  );

  function clearError(key: keyof FormErrors) {
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  }

  const selectedType = ASSESSMENT_TYPES.find((t) => t.value === assessmentType);
  const range = assessmentValueRange(assessmentType);
  const parsedValue = value === "" ? null : Number(value);
  // Shown under the field as soon as the number leaves the scale; the server
  // enforces the same bounds (lib/validators/assessment.ts).
  const valueError = parsedValue === null ? null : assessmentValueError(assessmentType, parsedValue);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const found: FormErrors = {};
    if (role === "TRAINER" && !clientId) found.clientId = "Select a client";
    if (!assessmentType) found.assessmentType = "Select an assessment type";
    if (!value) found.value = "Enter a value";
    setErrors(found);
    const first = (Object.keys(FIELD_IDS) as (keyof typeof FIELD_IDS)[]).find((key) => found[key]);
    if (first) {
      document.getElementById(FIELD_IDS[first])?.focus();
      return;
    }
    if (valueError) {
      document.getElementById(FIELD_IDS.value)?.focus();
      return;
    }

    setLoading(true);
    const result = await callAction(() =>
      createAssessmentAction({
        clientId: role === "CLIENT" ? undefined : clientId,
        assessmentType,
        value: parseFloat(value),
        unit: selectedType?.unit ?? "",
        notes: notes || undefined,
      })
    );
    setLoading(false);

    if (result.success) {
      toast.success("Assessment recorded");
      router.push("/assessments");
    } else {
      toast.error(result.error ?? "Couldn't record the assessment");
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Card>
        <CardContent className="flex flex-col gap-4">
          {/* Client selector — trainers only */}
          {role === "TRAINER" && (
            <FormField label="Client" htmlFor="assessment-client" required error={errors.clientId}>
              {clients.length === 0 ? (
                <p className="text-body text-muted-foreground">
                  No linked clients. Add clients from the Clients page first.
                </p>
              ) : (
                <Select
                  items={clientItems}
                  value={clientId || null}
                  onValueChange={(v) => {
                    setClientId((v as string | null) ?? "");
                    clearError("clientId");
                  }}
                >
                  <SelectTrigger
                    id="assessment-client"
                    className="h-10 w-full sm:h-9"
                    aria-invalid={errors.clientId ? true : undefined}
                    aria-describedby={errors.clientId ? "assessment-client-error" : undefined}
                  >
                    <SelectValue placeholder="Select a client" />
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
          )}

          <FormField label="Assessment type" htmlFor="assessment-type" required error={errors.assessmentType}>
            <Select
              items={TYPE_ITEMS}
              value={assessmentType || null}
              onValueChange={(v) => {
                setAssessmentType((v as string | null) ?? "");
                clearError("assessmentType");
              }}
            >
              <SelectTrigger
                id="assessment-type"
                className="h-10 w-full sm:h-9"
                aria-invalid={errors.assessmentType ? true : undefined}
                aria-describedby={errors.assessmentType ? "assessment-type-error" : undefined}
              >
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                {ASSESSMENT_TYPES.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label="Value"
              htmlFor="assessment-value"
              required
              error={errors.value ?? valueError ?? undefined}
              hint={range.max !== null ? `${range.min} to ${range.max}` : undefined}
            >
              <Input
                id="assessment-value"
                type="number"
                step="0.01"
                min={range.min}
                max={range.max ?? undefined}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  clearError("value");
                }}
                placeholder={range.max !== null ? `${range.min}–${range.max}` : "Enter measurement"}
                aria-invalid={errors.value || valueError ? true : undefined}
                aria-describedby={errors.value || valueError ? "assessment-value-error" : undefined}
              />
            </FormField>
            <FormField label="Unit" htmlFor="assessment-unit">
              <Input
                id="assessment-unit"
                value={selectedType?.unit ?? "—"}
                readOnly
                className="bg-surface-muted text-muted-foreground"
              />
            </FormField>
          </div>

          <FormField label="Notes (optional)" htmlFor="assessment-notes">
            <Textarea
              id="assessment-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Any additional observations..."
            />
          </FormField>
        </CardContent>
        <CardFooter className="justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => router.back()}>
            Cancel
          </Button>
          <Button type="submit" disabled={loading}>
            {loading && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />}
            Record assessment
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}
