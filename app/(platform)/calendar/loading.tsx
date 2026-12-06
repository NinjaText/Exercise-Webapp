import { PageSkeleton } from "@/components/shared/loading-skeleton";
import { PageShell } from "@/components/shared/page-shell";

export default function CalendarLoading() {
  return (
    <PageShell>
      <PageSkeleton variant="calendar" />
    </PageShell>
  );
}
