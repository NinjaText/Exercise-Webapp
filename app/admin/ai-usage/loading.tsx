import { PageSkeleton } from "@/components/shared/loading-skeleton";
import { PageShell } from "@/components/shared/page-shell";

export default function AdminAiUsageLoading() {
  return (
    <PageShell>
      <PageSkeleton variant="table" action={false} />
    </PageShell>
  );
}
