"use client";

import { useState } from "react";
import { toast } from "sonner";
import { respondToFeedbackAction as respondToFeedback } from "@/actions/feedback-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatFeedbackRating } from "@/lib/utils/formatting";
import { formatRelative } from "@/lib/utils/dates";
import { Loader2, MessageSquare } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";

interface FeedbackItem {
  id: string;
  rating: string;
  comment: string | null;
  trainerResponse: string | null;
  createdAt: Date;
  exerciseName: string;
  clientName?: string;
}

interface FeedbackListProps {
  items: FeedbackItem[];
  isTrainer: boolean;
  /** Overrides the empty-state copy — the default reads oddly in a "pending only" context. */
  emptyMessage?: string;
}

const ratingColors: Record<string, string> = {
  FELT_GOOD: "bg-success-soft text-success-foreground",
  MILD_DISCOMFORT: "bg-warning-soft text-warning-foreground",
  PAINFUL: "bg-danger-soft text-danger-foreground",
  UNSURE_HOW_TO_PERFORM: "bg-brand-soft text-brand-foreground",
};

export function FeedbackList({
  items,
  isTrainer,
  emptyMessage = "No feedback submitted yet",
}: FeedbackListProps) {
  const [respondingTo, setRespondingTo] = useState<string | null>(null);
  const [responseText, setResponseText] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleRespond = async (feedbackId: string) => {
    if (!responseText.trim()) return;
    setIsSubmitting(true);

    const result = await respondToFeedback({
      feedbackId,
      trainerResponse: responseText,
    });

    if (result.success) {
      toast.success("Response sent");
      setRespondingTo(null);
      setResponseText("");
    } else {
      toast.error(result.error ?? "Failed to send response");
    }
    setIsSubmitting(false);
  };

  if (items.length === 0) {
    return (
      <EmptyState icon={MessageSquare} title={emptyMessage} size="compact" />
    );
  }

  return (
    <div className="space-y-3">
      {items.map((item) => (
        <div key={item.id} className="space-y-2 rounded-md border p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-label text-foreground">{item.exerciseName}</p>
              {item.clientName && (
                <p className="text-caption">{item.clientName}</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Badge className={ratingColors[item.rating] ?? ""}>
                {formatFeedbackRating(item.rating)}
              </Badge>
              <span className="text-caption">
                {formatRelative(item.createdAt)}
              </span>
            </div>
          </div>

          {item.comment && (
            <p className="text-body text-muted-foreground">{item.comment}</p>
          )}

          {item.trainerResponse && (
            <div className="rounded bg-muted p-2 text-body">
              <p className="mb-1 text-caption font-medium">Trainer response:</p>
              <p>{item.trainerResponse}</p>
            </div>
          )}

          {isTrainer && !item.trainerResponse && (
            <div>
              {respondingTo === item.id ? (
                <div className="space-y-2">
                  <Textarea
                    placeholder="Write your response..."
                    rows={2}
                    value={responseText}
                    onChange={(e) => setResponseText(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => handleRespond(item.id)}
                      disabled={isSubmitting}
                    >
                      {isSubmitting && <Loader2 className="mr-1 size-3 animate-spin" />}
                      Send
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setRespondingTo(null);
                        setResponseText("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setRespondingTo(item.id)}
                >
                  <MessageSquare className="mr-1 size-3" />
                  Respond
                </Button>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
