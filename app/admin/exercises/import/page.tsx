import { requireSuperAdmin } from "@/lib/current-user";
import { CsvImportForm } from "@/components/exercises/csv-import-form";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";

export const metadata = { title: "Upload a spreadsheet" };

export default async function AdminCsvImportPage() {
  await requireSuperAdmin();

  return (
    <PageShell width="narrow">
      <PageHeader
        breadcrumb={[
          { label: "Admin", href: "/admin" },
          { label: "Exercises", href: "/admin/exercises" },
          { label: "Upload a spreadsheet" },
        ]}
        title="Add exercises from a spreadsheet"
        description="Add many exercises to the platform library from a CSV file. Download the template, fill it in with AI, add YouTube URLs, then upload."
      />
      <CsvImportForm />
    </PageShell>
  );
}
