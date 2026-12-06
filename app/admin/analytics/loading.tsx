import { PageSkeleton } from "@/components/shared/loading-skeleton";
import { PageShell } from "@/components/shared/page-shell";

export default function AdminAnalyticsLoading() {
  return (
    <PageShell>
      <PageSkeleton variant="dashboard" action={false} />
    </PageShell>
  );
}
