import { auth } from "@clerk/nextjs/server";
import { requireRole } from "@/lib/current-user";
import { getExercises, getExerciseUsageForTrainer, rankExercisesByUsage } from "@/lib/services/exercise.service";
import { listCollections } from "@/lib/services/collection.service";
import { getOrganizationProfile } from "@/actions/organization-actions";
import { ProgramEditor } from "@/components/programs/program-editor";
import { BreadcrumbRegistrar } from "@/components/layout/breadcrumb-context";
import { PageShell } from "@/components/shared/page-shell";

export default async function NewProgramPage({
  searchParams,
}: {
  searchParams: Promise<{ clientId?: string }>;
}) {
  const { clientId } = await searchParams;
  const [user, { orgId: sessionOrgId }, organizationProfile] = await Promise.all([
    requireRole("TRAINER"),
    auth(),
    getOrganizationProfile().catch(() => null),
  ]);
  const organizationOrgId = user.clerkOrgId ?? sessionOrgId ?? undefined;
  const [exercises, usage, collections] = await Promise.all([
    // UNIVERSAL plus this org's own library — never another org's exercises.
    getExercises({ visibleToOrganizationId: organizationOrgId ?? null }),
    getExerciseUsageForTrainer(user.id),
    listCollections(user.id),
  ]);
  const rankedExercises = rankExercisesByUsage(exercises, usage);

  return (
    <PageShell>
      <BreadcrumbRegistrar crumbs={[{ label: "Programs", href: "/programs" }, { label: "Create program" }]} />
      <ProgramEditor
        title="New program"
        backHref="/programs"
        exercises={rankedExercises}
        organizationOrganizationId={organizationOrgId}
        exerciseSourcePreference={organizationProfile?.exerciseSourcePreference}
        collections={collections}
        assignClientId={clientId}
      />
    </PageShell>
  );
}
