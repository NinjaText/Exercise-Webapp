import { PageSkeleton } from "@/components/shared/loading-skeleton";
import { PageShell } from "@/components/shared/page-shell";

export default function AdminGlobalProgramsLoading() {
  return (
    <PageShell>
      <PageSkeleton variant="table" />
    </PageShell>
  );
}
