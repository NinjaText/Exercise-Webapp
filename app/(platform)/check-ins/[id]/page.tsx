import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/current-user";
import * as checkinService from "@/lib/services/checkin.service";
import { ReviewClient } from "./review-client";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function ResponseReviewPage({ params }: Props) {
  const { id } = await params;
  const user = await getCurrentUser();

  const response = await checkinService.getResponseById(id);
  if (!response) notFound();

  // A trainer reviews responses to their own assignments; a client can read
  // back (not change) their own submission and the coach's notes on it.
  const isOwnerTrainer = user.role === "TRAINER" && response.assignment.trainerId === user.id;
  const isOwnResponse = user.role === "CLIENT" && response.clientId === user.id;
  if (!isOwnerTrainer && !isOwnResponse) redirect("/check-ins");

  const questions = response.assignment.template.questions;

  // Safely parse answers from Json to a record
  const answers =
    typeof response.answers === "object" && response.answers !== null
      ? (response.answers as Record<string, unknown>)
      : {};

  return (
    <ReviewClient
      viewer={isOwnerTrainer ? "trainer" : "client"}
      response={{
        id: response.id,
        submittedAt: response.submittedAt.toISOString(),
        isReviewed: response.isReviewed,
        reviewedAt: response.reviewedAt?.toISOString() ?? null,
        coachNotes: response.coachNotes ?? "",
        clientName: `${response.client.firstName} ${response.client.lastName}`,
        templateName: response.assignment.template.name,
        frequency: response.assignment.template.frequency,
      }}
      questions={questions}
      answers={answers}
    />
  );
}
