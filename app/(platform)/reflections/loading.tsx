import { PageSkeleton } from "@/components/shared/loading-skeleton";
import { PageShell } from "@/components/shared/page-shell";

export default function ReflectionsLoading() {
  return (
    <PageShell>
      <PageSkeleton variant="grid" />
    </PageShell>
  );
}
