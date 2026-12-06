import { PageSkeleton } from "@/components/shared/loading-skeleton";
import { PageShell } from "@/components/shared/page-shell";

export default function StoreLoading() {
  return (
    <PageShell>
      <PageSkeleton variant="grid" action={false} />
    </PageShell>
  );
}
