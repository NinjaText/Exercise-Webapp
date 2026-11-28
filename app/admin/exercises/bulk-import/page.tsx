import { requireSuperAdmin } from "@/lib/current-user";
import { BulkImportForm } from "@/components/exercises/bulk-import-form";
import { PageHeader } from "@/components/shared/page-header";
import { PageShell } from "@/components/shared/page-shell";

/**
 * Admin bulk import: publishes to the Universal library and checks duplicates
 * against every active exercise. The trainer route (/exercises/bulk-import)
 * scopes both to the caller's organization.
 */
export default async function AdminBulkImportPage() {
  await requireSuperAdmin();

  return (
    <PageShell width="narrow">
      <PageHeader
        back={{ label: "Back to exercises", href: "/admin/exercises" }}
        breadcrumb={[
          { label: "Admin", href: "/admin" },
          { label: "Exercise Library", href: "/admin/exercises" },
          { label: "Bulk import" },
        ]}
        title="Bulk Import Universal Exercises"
        description="Upload multiple exercise videos at once, then use AI to generate metadata for each one. Published exercises go to the Universal library every organization sees."
      />
      <BulkImportForm scope="universal" />
    </PageShell>
  );
}
