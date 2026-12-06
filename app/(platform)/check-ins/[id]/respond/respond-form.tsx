"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { submitCheckInResponseAction } from "@/actions/checkin-actions";
import { Send } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Question {
  id: string;
  orderIndex: number;
  questionText: string;
  questionType: string;
  options: string[];
  isRequired: boolean;
}

interface Props {
  assignment: {
    id: string;
    templateName: string;
    frequency: string;
  };
  questions: Question[];
}

// ─── Scale button row ─────────────────────────────────────────────────────────

function ScaleSelector({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (v: number) => void;
}) {
  return (
    // Phones: an even 5×2 keypad instead of a ragged wrap.
    <div className="grid grid-cols-5 gap-2 sm:flex sm:flex-wrap">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          aria-pressed={value === n}
          className={cn(
            "h-11 w-full rounded-lg border text-label tabular-nums sm:size-10 outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none",
            value === n
              ? "border-transparent bg-primary text-primary-foreground shadow-none"
              : "border-input bg-surface text-foreground hover:border-border-strong hover:bg-surface-muted"
          )}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

// ─── Boolean toggle ───────────────────────────────────────────────────────────

function BooleanSelector({
  value,
  onChange,
}: {
  value: boolean | null;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex gap-3">
      {[
        { label: "Yes", val: true },
        { label: "No", val: false },
      ].map(({ label, val }) => (
        <button
          key={label}
          type="button"
          onClick={() => onChange(val)}
          aria-pressed={value === val}
          className={cn(
            "h-10 min-w-20 rounded-lg border px-5 text-label outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none",
            value === val
              ? "border-transparent bg-primary text-primary-foreground shadow-none"
              : "border-input bg-surface text-foreground hover:border-border-strong hover:bg-surface-muted"
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// ─── Multiple choice ──────────────────────────────────────────────────────────

function MultipleChoiceSelector({
  options,
  value,
  onChange,
}: {
  options: string[];
  value: string | null;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((opt) => (
        <button
          key={opt}
          type="button"
          onClick={() => onChange(opt)}
          aria-pressed={value === opt}
          className={cn(
            "min-h-10 rounded-lg border px-4 py-2 text-label outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none",
            value === opt
              ? "border-transparent bg-primary text-primary-foreground shadow-none"
              : "border-input bg-surface text-foreground hover:border-border-strong hover:bg-surface-muted"
          )}
        >
          {opt}
        </button>
      ))}
    </div>
  );
}

// ─── Main form component ──────────────────────────────────────────────────────

export function RespondForm({ assignment, questions }: Props) {
  const router = useRouter();

  // answers keyed by question id
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [submitting, setSubmitting] = useState(false);
  const [missing, setMissing] = useState<Set<string>>(new Set());

  function setAnswer(questionId: string, value: unknown) {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
    setMissing((prev) => {
      if (!prev.has(questionId)) return prev;
      const next = new Set(prev);
      next.delete(questionId);
      return next;
    });
  }

  function frequencyLabel(frequency: string): string {
    const map: Record<string, string> = {
      WEEKLY: "Weekly check-in",
      BIWEEKLY: "Bi-weekly check-in",
      MONTHLY: "Monthly check-in",
    };
    return map[frequency] ?? "Check-in";
  }

  function validateAnswers(): boolean {
    const unanswered = questions.filter((q) => {
      if (!q.isRequired) return false;
      const answer = answers[q.id];
      return answer === undefined || answer === null || answer === "";
    });
    setMissing(new Set(unanswered.map((q) => q.id)));
    if (unanswered.length > 0) {
      document.getElementById(`question-${unanswered[0].id}`)?.focus();
      return false;
    }
    return true;
  }

  async function handleSubmit() {
    if (!validateAnswers()) return;

    setSubmitting(true);
    try {
      const result = await submitCheckInResponseAction(
        assignment.id,
        answers
      );
      if (result.success) {
        toast.success("Check-in submitted");
        router.push("/check-ins");
      } else {
        toast.error(result.error);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PageShell width="narrow">
      <PageHeader
        title={assignment.templateName}
        description="Answer each question as honestly as you can."
        breadcrumb={[{ label: "Check-ins", href: "/check-ins" }, { label: assignment.templateName }]}
        meta={
          <StatusBadge
            status={assignment.frequency}
            label={frequencyLabel(assignment.frequency)}
            role="neutral"
            dot={false}
          />
        }
      />

      {/* Questions */}
      <div className="flex flex-col gap-4">
        {questions.map((q, idx) => (
          <Card
            key={q.id}
            id={`question-${q.id}`}
            tabIndex={-1}
            aria-describedby={missing.has(q.id) ? `question-${q.id}-error` : undefined}
            className={cn("outline-none", missing.has(q.id) && "ring-danger-border")}
          >
            <CardHeader>
              <CardTitle className="flex items-start gap-2 text-heading">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-muted text-caption font-semibold tabular-nums text-foreground ring-1 ring-border">
                  {idx + 1}
                </span>
                <span>{q.questionText}</span>
                {q.isRequired && (
                  <span className="ml-auto shrink-0 text-body font-normal text-danger-foreground">
                    *<span className="sr-only">Required</span>
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {q.questionType === "TEXT" && (
                <Textarea
                  aria-label={q.questionText}
                  placeholder="Type your answer here..."
                  rows={3}
                  value={(answers[q.id] as string) ?? ""}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                />
              )}

              {q.questionType === "SCALE" && (
                <div className="flex flex-col gap-2">
                  <ScaleSelector
                    value={(answers[q.id] as number | null) ?? null}
                    onChange={(v) => setAnswer(q.id, v)}
                  />
                  {answers[q.id] !== undefined && (
                    <p className="text-body text-muted-foreground">
                      Selected:{" "}
                      <span className="font-semibold text-foreground">
                        {String(answers[q.id])} / 10
                      </span>
                    </p>
                  )}
                </div>
              )}

              {q.questionType === "BOOLEAN" && (
                <BooleanSelector
                  value={
                    answers[q.id] !== undefined
                      ? (answers[q.id] as boolean)
                      : null
                  }
                  onChange={(v) => setAnswer(q.id, v)}
                />
              )}

              {q.questionType === "MULTIPLE_CHOICE" && (
                <MultipleChoiceSelector
                  options={q.options}
                  value={(answers[q.id] as string | null) ?? null}
                  onChange={(v) => setAnswer(q.id, v)}
                />
              )}

              {missing.has(q.id) && (
                <p id={`question-${q.id}-error`} role="alert" className="mt-2 text-caption text-danger-foreground">
                  Answer this question
                </p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Submit */}
      <div className="grid grid-cols-2 gap-2 border-t border-border pt-6 sm:flex sm:items-center sm:justify-end">
        <Button variant="outline" className="h-11 sm:h-9" asChild>
          <Link href="/check-ins">Cancel</Link>
        </Button>
        <Button onClick={handleSubmit} disabled={submitting} className="h-11 sm:h-9">
          <Send />
          {submitting ? "Submitting..." : "Submit check-in"}
        </Button>
      </div>
    </PageShell>
  );
}
