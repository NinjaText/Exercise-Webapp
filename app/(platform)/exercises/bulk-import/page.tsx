import { getCurrentUser, isSuperAdmin } from "@/lib/current-user";
import { BulkImportForm } from "@/components/exercises/bulk-import-form";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { PageShell } from "@/components/shared/page-shell";

export const metadata = { title: "Add from YouTube" };

export default async function BulkImportPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const user = await getCurrentUser();
  const admin = await isSuperAdmin();
  if (user.role !== "TRAINER" && !admin) redirect("/dashboard");
  const { mode } = await searchParams;

  return (
    <PageShell width="narrow">
      <PageHeader
        back={{ label: "Back to exercises", href: "/exercises" }}
        breadcrumb={[{ label: "Exercises", href: "/exercises" }, { label: "Add from YouTube" }]}
        title="Add exercises from YouTube"
        description="Add several exercise videos at once. AI fills in the details for each one, and you review them before saving."
      />
      <BulkImportForm initialMode={mode} />
    </PageShell>
  );
}
