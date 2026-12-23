import { redirect } from "next/navigation";
import { getCurrentUser, isSuperAdmin } from "@/lib/current-user";
import { ExerciseForm } from "@/components/exercises/exercise-form";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";

export const metadata = { title: "New exercise" };

/** Trainers add to their organization's library (createExerciseAction scopes it). */
export default async function NewExercisePage() {
  const [user, admin] = await Promise.all([getCurrentUser(), isSuperAdmin()]);
  if (user.role !== "TRAINER" && !admin) redirect("/dashboard");

  return (
    <PageShell width="narrow">
      <PageHeader
        back={{ label: "Back to exercises", href: "/exercises" }}
        breadcrumb={[{ label: "Exercises", href: "/exercises" }, { label: "New exercise" }]}
        title="New exercise"
      />
      <ExerciseForm />
    </PageShell>
  );
}
