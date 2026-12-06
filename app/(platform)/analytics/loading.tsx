import { PageSkeleton } from "@/components/shared/loading-skeleton";
import { PageShell } from "@/components/shared/page-shell";

export default function AnalyticsLoading() {
  return (
    <PageShell>
      <PageSkeleton variant="dashboard" />
    </PageShell>
  );
}
