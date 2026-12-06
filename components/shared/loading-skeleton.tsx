import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

// Spec §2.3: skeletons match the final layout dimensions — Card / SectionCard
// padding (20), DataList (muted 40px header, 44px rows) and StatCard.

export function CardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-4 w-full mb-2" />
        <Skeleton className="h-4 w-2/3" />
      </CardContent>
    </Card>
  );
}

export function TableRowSkeleton({ columns = 4 }: { columns?: number }) {
  return (
    <div className="flex h-11 items-center gap-4 border-b border-border px-4 last:border-b-0">
      {Array.from({ length: columns }).map((_, i) => (
        <Skeleton key={i} className="h-4 flex-1" />
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div className="overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-border">
      <div className="flex h-10 items-center gap-4 border-b border-border bg-surface-muted px-4">
        {Array.from({ length: columns }).map((_, i) => (
          <Skeleton key={i} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <TableRowSkeleton key={i} columns={columns} />
      ))}
    </div>
  );
}

/** Mirrors the default StatCard: caption label + icon badge, then the title-size value. */
function StatCardSkeleton() {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <Skeleton className="mt-1.5 h-3 w-24" />
          <Skeleton className="size-8 rounded-lg" />
        </div>
        <Skeleton className="mt-1 h-7 w-16" />
      </CardContent>
    </Card>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <StatCardSkeleton key={i} />
        ))}
      </div>
      <div className="grid gap-4 grid-cols-1 xl:grid-cols-2">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}

export function GridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid gap-4 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: count }).map((_, i) => (
        <CardSkeleton key={i} />
      ))}
    </div>
  );
}

/** PageHeader placeholder: title + description, optional action button on the right. */
export function PageHeaderSkeleton({ action = true }: { action?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <Skeleton className="h-7 w-44" />
        <Skeleton className="mt-2 h-4 w-72 max-w-full" />
      </div>
      {action && <Skeleton className="h-9 w-32 shrink-0" />}
    </div>
  );
}

export type PageSkeletonVariant = "table" | "grid" | "dashboard" | "detail" | "calendar" | "form";

/**
 * Generic route-level loading state (UI standard 10): a PageHeader placeholder
 * plus a body shaped like the page. Use it in a section's loading.tsx inside
 * <PageShell> when the page has no bespoke skeleton:
 *
 *   export default function Loading() {
 *     return <PageShell><PageSkeleton variant="table" /></PageShell>;
 *   }
 */
export function PageSkeleton({
  variant = "table",
  action = true,
}: {
  variant?: PageSkeletonVariant;
  action?: boolean;
}) {
  return (
    <>
      <PageHeaderSkeleton action={action} />
      {variant === "table" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 max-w-sm flex-1" />
            <Skeleton className="h-9 w-40" />
          </div>
          <TableSkeleton rows={6} columns={4} />
        </div>
      )}
      {variant === "grid" && <GridSkeleton />}
      {variant === "dashboard" && <DashboardSkeleton />}
      {variant === "detail" && (
        <div className="flex flex-col gap-4">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      )}
      {variant === "calendar" && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-9 w-48" />
            <Skeleton className="h-9 w-40" />
          </div>
          <Skeleton className="h-[480px] w-full rounded-xl" />
        </div>
      )}
      {variant === "form" && (
        <Card>
          <CardContent className="flex flex-col gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex flex-col gap-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-9 w-full" />
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </>
  );
}
