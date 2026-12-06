import { requireSuperAdmin } from "@/lib/current-user";
import { ExerciseForm } from "@/components/exercises/exercise-form";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";

export const metadata = { title: "Add exercise" };

export default async function AdminNewExercisePage() {
  await requireSuperAdmin();

  return (
    <PageShell width="narrow">
      <PageHeader
        breadcrumb={[
          { label: "Admin", href: "/admin" },
          { label: "Exercises", href: "/admin/exercises" },
          { label: "Add exercise" },
        ]}
        title="Add exercise"
        description="Add a new exercise to the platform library. All trainers can use it in programs."
      />
      <ExerciseForm scope="universal" />
    </PageShell>
  );
}
