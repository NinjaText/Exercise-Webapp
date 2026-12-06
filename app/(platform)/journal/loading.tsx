import { PageSkeleton } from "@/components/shared/loading-skeleton";
import { PageShell } from "@/components/shared/page-shell";

export default function JournalLoading() {
  return (
    <PageShell>
      <PageSkeleton variant="detail" />
    </PageShell>
  );
}
