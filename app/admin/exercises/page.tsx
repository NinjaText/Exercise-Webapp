import { requireSuperAdmin } from "@/lib/current-user";
import { getAllExercises } from "@/lib/services/admin.service";
import { Button } from "@/components/ui/button";
import { Plus, UploadCloud, FileSpreadsheet } from "lucide-react";
import { AdminExercisesGrid } from "@/components/admin/exercises-grid";
import { AdminExerciseFilters } from "@/components/admin/admin-exercise-filters";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { PageToolbar } from "@/components/shared/page-toolbar";
import { pluralize } from "@/lib/utils/formatting";

interface PageProps {
  searchParams: Promise<{ search?: string; bodyRegion?: string; page?: string; kind?: string }>;
}

export const metadata = { title: "Exercises" };

export default async function AdminExercisesPage({ searchParams }: PageProps) {
  // Defense in depth: never rely on the admin layout alone.
  await requireSuperAdmin();
  const params = await searchParams;
  const search = params.search ?? "";
  const bodyRegions = (params.bodyRegion ?? "").split(",").filter(Boolean);
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const activeKind = params.kind === "assessment" ? "assessment" : "training";

  const { items: exercises, total, totalPages } = await getAllExercises({
    page,
    pageSize: 24,
    search,
    bodyRegions,
    isAssessment: activeKind === "assessment",
  });

  const kindTabs = (
    <div className="flex gap-5">
      {(["training", "assessment"] as const).map((k) => {
        const sp = new URLSearchParams();
        if (search) sp.set("search", search);
        if (bodyRegions.length) sp.set("bodyRegion", bodyRegions.join(","));
        if (k === "assessment") sp.set("kind", "assessment");
        const href = sp.toString() ? `/admin/exercises?${sp.toString()}` : "/admin/exercises";
        return (
          <Link
            key={k}
            href={href}
            aria-current={activeKind === k ? "page" : undefined}
            className={cn(
              "relative inline-flex h-10 items-center rounded-sm px-0.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background motion-reduce:transition-none",
              activeKind === k
                ? "text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-primary"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {k === "training" ? "Training" : "Assessment"}
          </Link>
        );
      })}
    </div>
  );

  return (
    <PageShell>
      <PageHeader
        breadcrumb={[{ label: "Admin", href: "/admin" }, { label: "Exercises" }]}
        title="Exercises"
        description={`${pluralize(total, "exercise")} across the platform.`}
        primaryAction={
          <Button asChild>
            <Link href="/admin/exercises/new">
              <Plus className="mr-2 size-4" />
              Add exercise
            </Link>
          </Button>
        }
        secondaryActions={
          <>
            <Button asChild variant="outline">
              <Link href="/admin/exercises/bulk-import">
                <UploadCloud className="mr-2 size-4" />
                Bulk import
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/admin/exercises/import">
                <FileSpreadsheet className="mr-2 size-4" />
                Import CSV
              </Link>
            </Button>
          </>
        }
        tabs={kindTabs}
      />

      <PageToolbar>
        <AdminExerciseFilters search={search} selected={bodyRegions} />
      </PageToolbar>

      <AdminExercisesGrid
        exercises={exercises}
        total={total}
        totalPages={totalPages}
        page={page}
        search={search}
        bodyRegions={bodyRegions}
        kind={activeKind}
      />
    </PageShell>
  );
}
