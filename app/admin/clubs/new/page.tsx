import { requireSuperAdmin } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { resourceOptions, starterOptions } from "../[orgId]/starter-options";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { ClubForm } from "../club-form";

export const metadata = { title: "New club" };

export default async function NewClubPage() {
  // Defense in depth: never rely on the admin layout alone.
  await requireSuperAdmin();
  const programs = await prisma.program.findMany({
    where: { isGlobal: true },
    select: { id: true, name: true, schedulingType: true, isGlobal: true },
    orderBy: { name: "asc" },
  });
  const globalPrograms = starterOptions(programs, []);
  const resourcePrograms = resourceOptions(programs, []);

  return (
    <PageShell width="narrow">
      <PageHeader
        breadcrumb={[{ label: "Admin", href: "/admin" }, { label: "Clubs", href: "/admin/clubs" }, { label: "New" }]}
        title="New club"
      />
      <ClubForm mode="create" globalPrograms={globalPrograms} resourcePrograms={resourcePrograms} />
      <p className="text-body text-muted-foreground">The club name is used as its brand automatically. The club&apos;s house coach account is created automatically; admins manage the club through it.</p>
    </PageShell>
  );
}
