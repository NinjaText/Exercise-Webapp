import { requireSuperAdmin } from "@/lib/current-user";
import { CsvImportForm } from "@/components/exercises/csv-import-form";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";

export const metadata = { title: "Import exercises from CSV" };

export default async function AdminCsvImportPage() {
  await requireSuperAdmin();

  return (
    <PageShell width="narrow">
      <PageHeader
        breadcrumb={[
          { label: "Admin", href: "/admin" },
          { label: "Exercises", href: "/admin/exercises" },
          { label: "Import from CSV" },
        ]}
        title="Import exercises from CSV"
        description="Bulk-add exercises to the platform library. Download the template, fill it in with AI, add YouTube URLs, then upload."
      />
      <CsvImportForm />
    </PageShell>
  );
}
