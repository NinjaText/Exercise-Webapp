import { requireSuperAdmin } from "@/lib/current-user";
import { getAdminGlobalPrograms, listClerkOrganizations } from "@/lib/services/admin.service";
import { LocalDate } from "@/components/shared/local-date";
import { pluralize } from "@/lib/utils/formatting";
import { Globe, Plus, Search, Sparkles } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { GlobalProgramActions } from "./global-program-actions";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { PageToolbar } from "@/components/shared/page-toolbar";
import { PaginationBar } from "@/components/shared/pagination-bar";
import { DataList, type Column } from "@/components/shared/data-list";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";

interface PageProps {
  searchParams: Promise<{ search?: string; page?: string }>;
}

type GlobalProgramRow = Awaited<ReturnType<typeof getAdminGlobalPrograms>>["items"][number];
type Clinic = Awaited<ReturnType<typeof listClerkOrganizations>>;

function buildColumns(clinics: Clinic): Column<GlobalProgramRow>[] {
  return [
    {
      key: "program",
      header: "Program",
      render: (prog) => (
        <div>
          <p className="font-medium text-foreground">{prog.name}</p>
          {prog.description && (
            <p className="mt-0.5 max-w-xs truncate text-caption">{prog.description}</p>
          )}
          {prog.tags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {prog.tags.slice(0, 4).map((tag) => (
                <span key={tag} className="rounded-full bg-primary/10 px-1.5 py-0.5 text-label text-primary">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "visibility",
      header: "Visibility",
      render: (prog) => (
        <StatusBadge
          status={prog.organizationIds.length === 0 ? "PUBLIC" : "PRIVATE"}
          dot={false}
          size="sm"
        />
      ),
    },
    {
      key: "workouts",
      header: "Workouts",
      align: "right",
      className: "hidden md:table-cell",
      render: (prog) => <span className="text-caption">{prog._count.workouts}</span>,
    },
    {
      key: "lastPushed",
      header: "Last pushed",
      className: "hidden lg:table-cell",
      render: (prog) => (
        <LocalDate value={prog.globalUpdatedAt} className="text-caption" />
      ),
    },
    {
      key: "created",
      header: "Created",
      render: (prog) => (
        <LocalDate value={prog.createdAt} className="text-caption" />
      ),
    },
    {
      key: "actions",
      header: "",
      className: "w-12",
      render: (prog) => (
        <div className="relative z-10 flex justify-end">
          <GlobalProgramActions
            programId={prog.id}
            programName={prog.name}
            clinics={clinics}
            currentOrganizationIds={prog.organizationIds}
          />
        </div>
      ),
    },
  ];
}

export const metadata = { title: "Global programs" };

export default async function AdminGlobalProgramsPage({ searchParams }: PageProps) {
  await requireSuperAdmin();
  const params = await searchParams;
  const search = params.search ?? "";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const [{ items: programs, total, totalPages }, clinics] = await Promise.all([
    getAdminGlobalPrograms({ page, pageSize: 25, search }),
    listClerkOrganizations(),
  ]);

  const columns = buildColumns(clinics);

  return (
    <PageShell>
      <PageHeader
        breadcrumb={[{ label: "Admin", href: "/admin" }, { label: "Global programs" }]}
        title="Global programs"
        description={`${pluralize(total, "master program")} available to all organizations.`}
        primaryAction={
          <Button asChild>
            <Link href="/admin/global-programs/new">
              <Plus className="size-4" />
              New program
            </Link>
          </Button>
        }
        secondaryActions={
          <Button asChild variant="outline">
            <Link href="/admin/global-programs/generate">
              <Sparkles className="size-4" />
              Generate with AI
            </Link>
          </Button>
        }
      />

      <PageToolbar>
        <form method="GET" className="flex w-full items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:flex-none">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input name="search" defaultValue={search} placeholder="Search global programs…" className="h-10 w-full pl-9 sm:h-9 sm:w-64" />
          </div>
          <Button type="submit" variant="outline" className="h-10 sm:h-9">
            Search
          </Button>
        </form>
      </PageToolbar>

      <DataList
        columns={columns}
        data={programs}
        keyExtractor={(prog) => prog.id}
        rowHref={(prog) => `/admin/global-programs/${prog.id}/edit`}
        emptyState={
          <EmptyState
            size="compact"
            icon={Globe}
            title="No global programs yet"
            actionLabel="Create the first one"
            actionHref="/admin/global-programs/new"
          />
        }
      />

      {totalPages > 1 && (
        <PaginationBar
          page={page}
          pageSize={25}
          total={total}
          itemLabel="programs"
          buildHref={(p) => `?${new URLSearchParams({ search, page: String(p) }).toString()}`}
        />
      )}
    </PageShell>
  );
}
