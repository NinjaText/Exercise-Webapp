import { requireSuperAdmin } from "@/lib/current-user";
import { getAllPrograms } from "@/lib/services/admin.service";
import { LocalDate } from "@/components/shared/local-date";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Library, Search } from "lucide-react";
import { ProgramActionsMenu } from "@/components/admin/program-actions-menu";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { PageToolbar } from "@/components/shared/page-toolbar";
import { PaginationBar } from "@/components/shared/pagination-bar";
import { DataList, type Column } from "@/components/shared/data-list";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { pluralize } from "@/lib/utils/formatting";

const STATUS_ITEMS = {
  ALL: "All statuses",
  DRAFT: "Draft",
  ACTIVE: "Active",
  PAUSED: "Paused",
  COMPLETED: "Completed",
  ARCHIVED: "Archived",
};
const VISIBILITY_ITEMS = { ALL: "All programs", UNIVERSAL: "Universal only" };

interface PageProps {
  searchParams: Promise<{ search?: string; status?: string; visibility?: string; page?: string }>;
}

type ProgramRow = Awaited<ReturnType<typeof getAllPrograms>>["items"][number];

const columns: Column<ProgramRow>[] = [
  {
    key: "program",
    header: "Program",
    render: (prog) => (
      <div>
        <p className="font-medium text-foreground">{prog.name}</p>
        {prog.description && (
          <p className="mt-0.5 max-w-xs truncate text-caption">{prog.description}</p>
        )}
        {(prog.isPublic || prog.tags.length > 0) && (
          <div className="mt-1 flex flex-wrap gap-1">
            {prog.isPublic && (
              <span className="inline-flex items-center rounded-full bg-primary/10 px-1.5 py-0.5 text-label font-medium text-primary">
                Universal
              </span>
            )}
            {prog.tags.slice(0, 3).map((tag) => (
              <span key={tag} className="rounded-full bg-muted px-1.5 py-0.5 text-caption">
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    ),
  },
  {
    key: "status",
    header: "Status",
    render: (prog) => <StatusBadge status={prog.status} size="sm" />,
  },
  {
    key: "trainer",
    header: "Trainer",
    className: "hidden md:table-cell",
    render: (prog) =>
      prog.trainer ? (
        <>
          <p className="text-label text-foreground">{prog.trainer.firstName} {prog.trainer.lastName}</p>
          <p className="text-caption">{prog.trainer.email}</p>
        </>
      ) : prog.isPublic ? (
        <>
          <p className="text-caption">Shared by</p>
          <p className="text-label text-foreground">
            {prog.sharedBy ? `${prog.sharedBy.firstName} ${prog.sharedBy.lastName}` : "Unknown trainer"}
          </p>
        </>
      ) : (
        <span className="text-caption">Global</span>
      ),
  },
  {
    key: "client",
    header: "Client",
    className: "hidden lg:table-cell",
    render: (prog) =>
      prog.client ? (
        <div>
          <p className="text-label text-foreground">{prog.client.firstName} {prog.client.lastName}</p>
          <p className="text-caption">{prog.client.email}</p>
        </div>
      ) : (
        <StatusBadge status="TEMPLATE" dot={false} size="sm" />
      ),
  },
  {
    key: "duration",
    header: "Duration",
    className: "hidden xl:table-cell",
    render: (prog) => (
      <span className="text-caption">
        {prog.durationWeeks ? `${prog.durationWeeks}w` : "—"}
        {prog.daysPerWeek ? ` · ${prog.daysPerWeek}d/wk` : ""}
      </span>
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
    // Global (admin-curated) programs are managed from their own section.
    render: (prog) =>
      prog.trainer || prog.isPublic ? (
        <div className="relative z-10 flex justify-end">
          <ProgramActionsMenu programId={prog.id} programName={prog.name} isPublic={prog.isPublic} />
        </div>
      ) : null,
  },
];

export const metadata = { title: "All programs" };

export default async function AdminProgramsPage({ searchParams }: PageProps) {
  // Defense in depth: never rely on the admin layout alone.
  await requireSuperAdmin();
  const params = await searchParams;
  const search = params.search ?? "";
  const status = params.status ?? "ALL";
  const visibility = params.visibility ?? "ALL";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const { items: programs, total, totalPages } = await getAllPrograms({ page, pageSize: 25, search, status, visibility });
  const filtered = Boolean(search) || status !== "ALL" || visibility !== "ALL";

  return (
    <PageShell>
      <PageHeader
        breadcrumb={[{ label: "Admin", href: "/admin" }, { label: "All programs" }]}
        title="All programs"
        description={
          filtered
            ? `${pluralize(total, "program")} ${total === 1 ? "matches" : "match"} the current filters.`
            : `${pluralize(total, "program")} created across the platform.`
        }
      />

      <PageToolbar>
        <form method="GET" className="flex w-full flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-auto">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input name="search" defaultValue={search} placeholder="Search programs…" className="h-10 w-full pl-9 sm:h-9 sm:w-64" />
          </div>
          {/* `items` gives SelectValue the label for the selected key (otherwise Base UI prints "ALL"). */}
          <Select name="status" defaultValue={status} items={STATUS_ITEMS}>
            <SelectTrigger className="h-10 w-full sm:h-9 sm:w-36">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All statuses</SelectItem>
              <SelectItem value="DRAFT">Draft</SelectItem>
              <SelectItem value="ACTIVE">Active</SelectItem>
              <SelectItem value="PAUSED">Paused</SelectItem>
              <SelectItem value="COMPLETED">Completed</SelectItem>
              <SelectItem value="ARCHIVED">Archived</SelectItem>
            </SelectContent>
          </Select>
          <Select name="visibility" defaultValue={visibility} items={VISIBILITY_ITEMS}>
            <SelectTrigger className="h-10 w-full sm:h-9 sm:w-40">
              <SelectValue placeholder="All programs" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All programs</SelectItem>
              <SelectItem value="UNIVERSAL">Universal only</SelectItem>
            </SelectContent>
          </Select>
          <Button type="submit" variant="outline" className="h-10 w-full sm:h-9 sm:w-auto">
            Filter
          </Button>
        </form>
      </PageToolbar>

      <DataList
        columns={columns}
        data={programs}
        keyExtractor={(prog) => prog.id}
        rowHref={(prog) => `/admin/programs/${prog.id}`}
        emptyState={<EmptyState size="compact" icon={Library} title="No programs found" />}
      />

      {totalPages > 1 && (
        <PaginationBar
          page={page}
          pageSize={25}
          total={total}
          itemLabel="programs"
          buildHref={(p) => `?${new URLSearchParams({ search, status, visibility, page: String(p) }).toString()}`}
        />
      )}
    </PageShell>
  );
}
