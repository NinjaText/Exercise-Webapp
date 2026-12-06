"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { FormField } from "@/components/shared/form-section";
import { StatusBadge } from "@/components/shared/status-badge";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { createCheckInTemplateAction, updateCheckInTemplateAction } from "@/actions/checkin-actions";
import { callAction } from "@/lib/utils/call-action";
import {
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  Sparkles,
} from "lucide-react";
import Link from "next/link";

// ─── Types ────────────────────────────────────────────────────────────────────

type QuestionType = "TEXT" | "SCALE" | "BOOLEAN" | "MULTIPLE_CHOICE";
type Frequency = "WEEKLY" | "BIWEEKLY" | "MONTHLY";

// `items` gives SelectValue the label for the selected key (otherwise Base UI prints "WEEKLY").
const FREQUENCY_ITEMS: Record<Frequency, string> = {
  WEEKLY: "Weekly",
  BIWEEKLY: "Bi-weekly",
  MONTHLY: "Monthly",
};
const QUESTION_TYPE_ITEMS: Record<QuestionType, string> = {
  TEXT: "Text answer",
  SCALE: "1-10 scale",
  BOOLEAN: "Yes / No",
  MULTIPLE_CHOICE: "Multiple choice",
};

interface QuestionDraft {
  id: string; // local UI key only
  /** Set when editing a saved template: the persisted question this row is. */
  questionId?: string;
  questionText: string;
  questionType: QuestionType;
  options: string[];
  isRequired: boolean;
}

// ─── Pre-built suggestions ────────────────────────────────────────────────────

interface Suggestion {
  questionText: string;
  questionType: QuestionType;
  options?: string[];
}

const SUGGESTIONS: Suggestion[] = [
  {
    questionText: "How is your overall pain level? (1-10)",
    questionType: "SCALE",
  },
  {
    questionText: "How did you feel during your exercises this week?",
    questionType: "TEXT",
  },
  {
    questionText: "Did you complete all your sessions?",
    questionType: "BOOLEAN",
  },
  {
    questionText: "Are you experiencing any new symptoms?",
    questionType: "BOOLEAN",
  },
  {
    questionText: "How is your sleep quality? (1-10)",
    questionType: "SCALE",
  },
  {
    questionText: "Energy levels this week? (1-10)",
    questionType: "SCALE",
  },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function questionTypeLabel(type: QuestionType): string {
  return QUESTION_TYPE_ITEMS[type];
}

function emptyQuestion(): QuestionDraft {
  return {
    id: uid(),
    questionText: "",
    questionType: "TEXT",
    options: [],
    isRequired: true,
  };
}

/** The blank row the builder starts with, before anyone has typed in it. */
function isUntouched(q: QuestionDraft): boolean {
  return !q.questionId && !q.questionText.trim() && q.questionType === "TEXT" && q.options.length === 0;
}

/** A saved template, as the edit page loads it. */
export interface TemplateInitial {
  id: string;
  name: string;
  description: string | null;
  frequency: Frequency;
  questions: {
    id: string;
    questionText: string;
    questionType: QuestionType;
    options: string[];
    isRequired: boolean;
  }[];
}

function toDrafts(initial: TemplateInitial): QuestionDraft[] {
  return initial.questions.map((q) => ({
    id: uid(),
    questionId: q.id,
    questionText: q.questionText,
    questionType: q.questionType,
    options: q.options,
    isRequired: q.isRequired,
  }));
}

// ─── Component ────────────────────────────────────────────────────────────────

/**
 * The check-in template builder, for /check-ins/new (no `initial`) and
 * /check-ins/templates/[id]/edit (with it). Both pages are trainer-only
 * server components that render this.
 */
export function TemplateBuilder({ initial }: { initial?: TemplateInitial }) {
  const router = useRouter();
  const editing = Boolean(initial);

  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [frequency, setFrequency] = useState<Frequency>(initial?.frequency ?? "WEEKLY");
  const [questions, setQuestions] = useState<QuestionDraft[]>(() =>
    initial ? toDrafts(initial) : [emptyQuestion()]
  );
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; questions?: string }>({});

  // ── Question mutation helpers ──

  function addQuestion() {
    setQuestions((prev) => [...prev, emptyQuestion()]);
  }

  function removeQuestion(id: string) {
    setQuestions((prev) => prev.filter((q) => q.id !== id));
  }

  function updateQuestion(id: string, patch: Partial<QuestionDraft>) {
    setQuestions((prev) =>
      prev.map((q) => (q.id === id ? { ...q, ...patch } : q))
    );
  }

  function moveQuestion(index: number, direction: "up" | "down") {
    const next = [...questions];
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setQuestions(next);
  }

  function addOption(questionId: string) {
    setQuestions((prev) =>
      prev.map((q) =>
        q.id === questionId ? { ...q, options: [...q.options, ""] } : q
      )
    );
  }

  function updateOption(questionId: string, optionIdx: number, value: string) {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== questionId) return q;
        const options = [...q.options];
        options[optionIdx] = value;
        return { ...q, options };
      })
    );
  }

  function removeOption(questionId: string, optionIdx: number) {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== questionId) return q;
        return { ...q, options: q.options.filter((_, i) => i !== optionIdx) };
      })
    );
  }

  function addSuggestion(suggestion: Suggestion) {
    const q: QuestionDraft = {
      id: uid(),
      questionText: suggestion.questionText,
      questionType: suggestion.questionType,
      options: suggestion.options ?? [],
      isRequired: true,
    };
    // The starter row is a prompt to type, not a question: a suggestion
    // takes its place rather than leaving a blank card above itself.
    setQuestions((prev) => [...prev.filter((existing) => !isUntouched(existing)), q]);
    setErrors((prev) => ({ ...prev, questions: undefined }));
  }

  // ── Save ──

  async function handleSave() {
    const validQuestions = questions.filter((q) => q.questionText.trim());
    const found: { name?: string; questions?: string } = {};
    if (!name.trim()) found.name = "Enter a template name";
    if (validQuestions.length === 0) found.questions = "Add at least one question";
    setErrors(found);
    if (found.name) {
      document.getElementById("name")?.focus();
      return;
    }
    if (found.questions) {
      const first = questions[0];
      document.getElementById(first ? `question-${first.id}` : "add-question")?.focus();
      return;
    }

    const payload = {
      name: name.trim(),
      description: description.trim() || undefined,
      frequency,
      questions: validQuestions.map((q, i) => ({
        ...(q.questionId ? { id: q.questionId } : {}),
        questionText: q.questionText.trim(),
        questionType: q.questionType,
        options: q.options.filter((o) => o.trim()),
        isRequired: q.isRequired,
        orderIndex: i,
      })),
    };

    setSaving(true);
    try {
      const result = await callAction(() =>
        initial ? updateCheckInTemplateAction(initial.id, payload) : createCheckInTemplateAction(payload)
      );

      if (result.success) {
        toast.success(editing ? "Template saved" : "Template created");
        router.push("/check-ins");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setSaving(false);
    }
  }

  // ── Render ──

  return (
    <PageShell width="narrow">
      <PageHeader
        title={editing ? "Edit check-in template" : "New check-in template"}
        description={
          editing
            ? "Changes apply to every client this template is assigned to. Past answers stay with their questions."
            : "Build a reusable questionnaire to send to clients on a schedule."
        }
        breadcrumb={[
          { label: "Check-ins", href: "/check-ins" },
          { label: editing ? "Edit template" : "New template" },
        ]}
      />

      {/* Template info */}
      <SectionCard title="Template details">
        <div className="flex flex-col gap-4">
          <FormField label="Template name" htmlFor="name" error={errors.name}>
            <Input
              id="name"
              placeholder="e.g. Weekly pain & recovery check-in"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
              }}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? "name-error" : undefined}
            />
          </FormField>

          <FormField label="Description (optional)" htmlFor="description">
            <Textarea
              id="description"
              placeholder="Briefly describe the purpose of this check-in..."
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </FormField>

          <FormField label="Frequency" htmlFor="frequency">
            <Select
              value={frequency}
              onValueChange={(v) => setFrequency(v as Frequency)}
              items={FREQUENCY_ITEMS}
            >
              <SelectTrigger id="frequency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="WEEKLY">Weekly</SelectItem>
                <SelectItem value="BIWEEKLY">Bi-weekly</SelectItem>
                <SelectItem value="MONTHLY">Monthly</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
        </div>
      </SectionCard>

      {/* Quick suggestions */}
      <SectionCard title="Quick add suggestions" icon={Sparkles}>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s.questionText}
                type="button"
                onClick={() => addSuggestion(s)}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-caption font-medium text-foreground outline-none transition-colors hover:border-border-strong hover:bg-surface-muted focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none"
              >
                <Plus className="size-3 shrink-0" aria-hidden />
                {s.questionText}
              </button>
            ))}
          </div>
      </SectionCard>

      {/* Questions */}
      <section aria-labelledby="checkin-questions" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="checkin-questions" className="text-heading text-foreground">
            Questions{" "}
            <span className="text-body font-normal text-muted-foreground tabular-nums">
              ({questions.filter((q) => q.questionText.trim()).length})
            </span>
          </h2>
          <Button type="button" variant="outline" size="sm" onClick={addQuestion}>
            <Plus />
            Add question
          </Button>
        </div>
        {errors.questions && (
          <p id="checkin-questions-error" role="alert" className="-mt-2 text-caption text-danger-foreground">
            {errors.questions}
          </p>
        )}

        <div className="flex flex-col gap-3">
          {questions.map((q, idx) => (
            <Card key={q.id} size="sm" className="gap-0 py-0">
              <CardContent className="flex flex-col gap-4 p-4">
                {/* Row: order controls + type badge + delete */}
                <div className="flex items-center gap-2">
                  <div className="flex flex-col">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => moveQuestion(idx, "up")}
                      disabled={idx === 0}
                      aria-label="Move question up"
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <ChevronUp className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => moveQuestion(idx, "down")}
                      disabled={idx === questions.length - 1}
                      aria-label="Move question down"
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <ChevronDown className="size-3.5" />
                    </Button>
                  </div>

                  <span className="w-4 text-center text-caption tabular-nums">
                    {idx + 1}
                  </span>

                  <StatusBadge
                    status={q.questionType}
                    label={questionTypeLabel(q.questionType)}
                    role="neutral"
                    dot={false}
                    size="sm"
                    className="ml-1"
                  />

                  <div className="ml-auto flex items-center gap-3">
                    <div className="flex items-center gap-2">
                      <Switch
                        id={`required-${q.id}`}
                        checked={q.isRequired}
                        onCheckedChange={(v) =>
                          updateQuestion(q.id, { isRequired: v })
                        }
                      />
                      <Label
                        htmlFor={`required-${q.id}`}
                        className="cursor-pointer text-caption"
                      >
                        Required
                      </Label>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => removeQuestion(q.id)}
                      aria-label="Remove question"
                      className="size-10 text-muted-foreground hover:text-destructive sm:size-8"
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>

                {/* Question text */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`question-${q.id}`}>Question</Label>
                  <Input
                    id={`question-${q.id}`}
                    placeholder="Enter your question..."
                    value={q.questionText}
                    onChange={(e) => {
                      updateQuestion(q.id, { questionText: e.target.value });
                      if (errors.questions) setErrors((prev) => ({ ...prev, questions: undefined }));
                    }}
                    aria-invalid={errors.questions && idx === 0 ? true : undefined}
                    aria-describedby={errors.questions && idx === 0 ? "checkin-questions-error" : undefined}
                  />
                </div>

                {/* Question type */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`type-${q.id}`}>Answer type</Label>
                  <Select
                    value={q.questionType}
                    items={QUESTION_TYPE_ITEMS}
                    onValueChange={(v) =>
                      updateQuestion(q.id, {
                        questionType: v as QuestionType,
                        // Clear options if switching away from MC
                        options: v === "MULTIPLE_CHOICE" ? q.options : [],
                      })
                    }
                  >
                    <SelectTrigger id={`type-${q.id}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="TEXT">Text answer</SelectItem>
                      <SelectItem value="SCALE">1-10 scale</SelectItem>
                      <SelectItem value="BOOLEAN">Yes / No</SelectItem>
                      <SelectItem value="MULTIPLE_CHOICE">
                        Multiple choice
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Multiple choice options */}
                {q.questionType === "MULTIPLE_CHOICE" && (
                  <div className="flex flex-col gap-1.5">
                    <Label>Options</Label>
                    <div className="flex flex-col gap-2">
                      {q.options.map((opt, oi) => (
                        <div key={oi} className="flex items-center gap-2">
                          <Input
                            aria-label={`Option ${oi + 1}`}
                            placeholder={`Option ${oi + 1}`}
                            value={opt}
                            onChange={(e) =>
                              updateOption(q.id, oi, e.target.value)
                            }
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => removeOption(q.id, oi)}
                            aria-label={`Remove option ${oi + 1}`}
                            className="shrink-0 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => addOption(q.id)}
                        className="w-fit text-muted-foreground hover:text-foreground"
                      >
                        <Plus />
                        Add option
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>

        <Button
          id="add-question"
          type="button"
          variant="outline"
          className="w-full border-dashed"
          onClick={addQuestion}
        >
          <Plus />
          Add another question
        </Button>
      </section>

      {/* Footer actions */}
      <div className="flex items-center justify-end gap-2 border-t border-border pt-6 max-sm:[&>*]:flex-1">
        <Button variant="outline" asChild>
          <Link href="/check-ins">Cancel</Link>
        </Button>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? "Saving..." : editing ? "Save changes" : "Save template"}
        </Button>
      </div>
    </PageShell>
  );
}
