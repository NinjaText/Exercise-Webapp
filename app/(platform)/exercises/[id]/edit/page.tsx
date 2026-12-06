import { notFound, redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { getCurrentUser, isSuperAdmin } from "@/lib/current-user";
import { canEditExercise } from "@/components/exercises/exercise-grid";
import { getExerciseById } from "@/lib/services/exercise.service";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { ExerciseEditForm } from "@/components/exercises/exercise-edit-form";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function EditExercisePage({ params }: Props) {
  const { id } = await params;
  const [user, { orgId: sessionOrgId }, admin, exercise] = await Promise.all([
    getCurrentUser(),
    auth(),
    isSuperAdmin(),
    getExerciseById(id),
  ]);
  if (!exercise) notFound();

  // Admins edit anything; a trainer only their own organization's exercises
  // (Universal is admin-curated). The library hides Edit on the same rule.
  const canEdit =
    user.role === "TRAINER" &&
    canEditExercise(exercise, { isSuperAdmin: admin, organizationId: user.clerkOrgId ?? sessionOrgId });
  if (!canEdit) redirect(`/exercises/${id}`);

  return (
    <PageShell width="narrow">
      <PageHeader
        back={{ label: "Back to exercise", href: `/exercises/${id}` }}
        breadcrumb={[
          { label: "Exercises", href: "/exercises" },
          { label: exercise.name, href: `/exercises/${id}` },
          { label: "Edit" },
        ]}
        title={`Edit: ${exercise.name}`}
      />
      <ExerciseEditForm exercise={exercise} />
    </PageShell>
  );
}
