import { requireSuperAdmin } from "@/lib/current-user";
import { BulkImportForm } from "@/components/exercises/bulk-import-form";
import { PageHeader } from "@/components/shared/page-header";
import { PageShell } from "@/components/shared/page-shell";

/**
 * Admin "Add from YouTube": publishes to the Universal library and checks duplicates
 * against every active exercise. The trainer route (/exercises/bulk-import)
 * scopes both to the caller's organization.
 */
export const metadata = { title: "Add from YouTube" };

export default async function AdminBulkImportPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  await requireSuperAdmin();
  const { mode } = await searchParams;

  return (
    <PageShell width="narrow">
      <PageHeader
        breadcrumb={[
          { label: "Admin", href: "/admin" },
          { label: "Exercises", href: "/admin/exercises" },
          { label: "Add from YouTube" },
        ]}
        title="Add Universal exercises from YouTube"
        description="Add several exercise videos at once. AI fills in the details for each one, and saved exercises go to the Universal library every organization sees."
      />
      <BulkImportForm scope="universal" initialMode={mode} />
    </PageShell>
  );
}
