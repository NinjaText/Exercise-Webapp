"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/shared/form-section";
import { FEEDBACK_RATINGS } from "@/lib/utils/constants";
import { submitFeedbackAction } from "@/actions/feedback-actions";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

interface FeedbackFormProps {
  planExerciseId: string;
  exerciseName: string;
  onSuccess?: () => void;
}

export function FeedbackForm({ planExerciseId, exerciseName, onSuccess }: FeedbackFormProps) {
  const [loading, setLoading] = useState(false);
  const [rating, setRating] = useState("");
  const [ratingError, setRatingError] = useState<string | undefined>();
  const ratingRef = useRef<HTMLDivElement>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!rating) {
      setRatingError("Select a rating");
      // Focus the first rating option so keyboard users land on the error.
      ratingRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
      return;
    }

    setLoading(true);
    const formData = new FormData(e.currentTarget);

    const result = await submitFeedbackAction({
      planExerciseId,
      rating,
      comment: (formData.get("comment") as string) || undefined,
    });

    setLoading(false);

    if (result.success) {
      toast.success("Feedback submitted");
      onSuccess?.();
    } else {
      toast.error(result.error);
    }
  }

  const ratingColors: Record<string, string> = {
    FELT_GOOD: "border-success-border bg-success-soft text-success-foreground",
    MILD_DISCOMFORT: "border-warning-border bg-warning-soft text-warning-foreground",
    PAINFUL: "border-danger-border bg-danger-soft text-danger-foreground",
    UNSURE_HOW_TO_PERFORM: "border-brand-border bg-brand-soft text-brand-foreground",
  };

  return (
    <form onSubmit={handleSubmit}>
      <Card>
        <CardHeader>
          <CardTitle className="text-heading">Feedback: {exerciseName}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormField label="How did this exercise feel?" htmlFor="feedback-rating" required error={ratingError}>
            <div
              id="feedback-rating"
              ref={ratingRef}
              role="radiogroup"
              aria-invalid={ratingError ? true : undefined}
              aria-describedby={ratingError ? "feedback-rating-error" : undefined}
              className="grid grid-cols-1 gap-2 sm:grid-cols-2"
            >
              {FEEDBACK_RATINGS.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  role="radio"
                  aria-checked={rating === r.value}
                  onClick={() => {
                    setRating(r.value);
                    setRatingError(undefined);
                  }}
                  className={`min-h-11 rounded-lg border px-3 py-2.5 text-label outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none ${
                    rating === r.value
                      ? ratingColors[r.value]
                      : "border-border bg-surface hover:border-border-strong hover:bg-surface-muted"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </FormField>

          <FormField label="Additional comments" htmlFor="comment">
            <Textarea id="comment" name="comment" rows={2} placeholder="Any additional details..." />
          </FormField>

          <Button type="submit" disabled={loading} className="h-11 w-full sm:h-9">
            {loading && <Loader2 className="mr-2 size-4 animate-spin" />}
            Submit feedback
          </Button>
        </CardContent>
      </Card>
    </form>
  );
}
