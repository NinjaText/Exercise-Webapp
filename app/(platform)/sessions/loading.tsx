import { PageSkeleton } from "@/components/shared/loading-skeleton";
import { PageShell } from "@/components/shared/page-shell";

export default function SessionLoading() {
  return (
    <PageShell>
      <PageSkeleton variant="detail" action={false} />
    </PageShell>
  );
}
