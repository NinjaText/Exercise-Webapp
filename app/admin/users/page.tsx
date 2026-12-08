import { requireSuperAdmin } from "@/lib/current-user";
import { getAllUsers, getTrainersForOrgFilter, getTrainersWithClients } from "@/lib/services/admin.service";
import { UserAvatar } from "@/components/shared/user-avatar";
import { LocalDate } from "@/components/shared/local-date";
import { pluralize } from "@/lib/utils/formatting";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Search, Users } from "lucide-react";
import { UserActionsMenu } from "@/components/admin/user-actions-menu";
import { TrainersWithClientsTable } from "@/components/admin/trainers-with-clients-table";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { PageToolbar } from "@/components/shared/page-toolbar";
import { PaginationBar } from "@/components/shared/pagination-bar";
import { cn } from "@/lib/utils";
import { DataList, type Column } from "@/components/shared/data-list";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { freeAccessKind, isBillingExempt } from "@/lib/billing/exempt";
import { LastActive } from "@/components/activity/last-active";

interface PageProps {
  searchParams: Promise<{
    search?: string;
    role?: string;
    page?: string;
    view?: string;
    archived?: string;
    org?: string;
    sort?: string;
  }>;
}

type UserRow = Awaited<ReturnType<typeof getAllUsers>>["items"][number];

const ROLE_ITEMS = { ALL: "All roles", TRAINER: "Trainer", CLIENT: "Client" };
const SORT_ITEMS = { joined: "Newest first", active: "Recently active" };

const userColumns: Column<UserRow>[] = [
  {
    key: "user",
    header: "User",
    render: (u) => (
      <div className="flex w-full min-w-0 items-center gap-3">
        <UserAvatar imageUrl={u.imageUrl} firstName={u.firstName} lastName={u.lastName} email={u.email} />
        <div className="min-w-0">
          <p className={`font-medium truncate ${u.isActive === false ? "italic text-muted-foreground" : "text-foreground"}`}>
            {u.firstName} {u.lastName}
          </p>
          <p className="text-caption truncate">{u.email}</p>
        </div>
      </div>
    ),
  },
  {
    key: "role",
    header: "Role",
    render: (u) => <StatusBadge status={u.role} size="sm" />,
  },
  {
    key: "organization",
    header: "Organization",
    className: "hidden md:table-cell",
    render: (u) => u.orgName ?? <span className="italic text-caption">—</span>,
  },
  {
    key: "connections",
    header: "Connections",
    className: "hidden md:table-cell",
    render: (u) => (
      <span className="text-caption">
        {u.role === "TRAINER"
          ? pluralize(u.connectionCount, "client")
          : pluralize(u.connectionCount, "trainer")}
      </span>
    ),
  },
  {
    key: "status",
    header: "Status",
    className: "hidden lg:table-cell",
    render: (u) => (
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge status={u.isActive === false ? "ARCHIVED" : u.onboarded ? "ACTIVE" : "ONBOARDING"} size="sm" />
        {isBillingExempt(u) && (
          <span title={u.billingExemptNote ?? undefined}>
            <StatusBadge status="FREE_ACCESS" label="Free access" role="info" size="sm" />
          </span>
        )}
      </div>
    ),
  },
  {
    key: "lastActive",
    header: "Last active",
    render: (u) => <LastActive at={u.lastActiveAt} />,
  },
  {
    key: "joined",
    header: "Joined",
    align: "right",
    className: "hidden md:table-cell",
    render: (u) => (
      <LocalDate value={u.createdAt} className="text-caption tabular-nums" />
    ),
  },
  {
    key: "actions",
    header: "",
    className: "w-10",
    render: (u) => (
      <div className="relative z-10 flex justify-end">
        <UserActionsMenu
          userId={u.id}
          isActive={u.isActive}
          userName={`${u.firstName} ${u.lastName}`}
          freeAccess={freeAccessKind(u)}
        />
      </div>
    ),
  },
];

export const metadata = { title: "Users" };

/** Query string for this page's links; values are URL-encoded (search can hold "+", "&", "#"). */
function usersHref(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
  return `?${qs.toString()}`;
}

export default async function AdminUsersPage({ searchParams }: PageProps) {
  // Defense in depth: never rely on the admin layout alone.
  await requireSuperAdmin();
  const params = await searchParams;
  const search = params.search ?? "";
  const role = (params.role as "TRAINER" | "CLIENT" | "ALL") ?? "ALL";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const view = params.view === "orgs" ? "orgs" : "all";
  const archivedOnly = params.archived === "1";
  const orgId = params.org && params.org !== "ALL" ? params.org : "";
  const sort = params.sort === "active" ? "active" : "joined";

  const [allUsersData, trainersData, trainersForFilter] = await Promise.all([
    view === "all"
      ? getAllUsers({ page, pageSize: 25, search, role, archivedOnly, orgId: orgId || undefined, sort })
      : Promise.resolve(null),
    view === "orgs" ? getTrainersWithClients() : Promise.resolve(null),
    view === "all" ? getTrainersForOrgFilter() : Promise.resolve([]),
  ]);

  const users = allUsersData?.items ?? [];
  const total = allUsersData?.total ?? 0;
  const totalPages = allUsersData?.totalPages ?? 0;

  const selectedOrgTrainer = orgId
    ? (trainersForFilter ?? []).find((t) => t.clerkOrgId === orgId)
    : undefined;
  const selectedOrgLabel = selectedOrgTrainer
    ? `${selectedOrgTrainer.firstName} ${selectedOrgTrainer.lastName}`
    : "All organizations";

  const viewTabs = (
    <div className="flex gap-5">
      {([["all", "All users"], ["orgs", "By organization"]] as const).map(([v, label]) => (
        <a
          key={v}
          href={`?view=${v}`}
          aria-current={view === v ? "page" : undefined}
          className={cn(
            "relative inline-flex h-10 items-center rounded-sm px-0.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background motion-reduce:transition-none",
              view === v
                ? "text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-primary"
                : "text-muted-foreground hover:text-foreground"
          )}
        >
          {label}
        </a>
      ))}
    </div>
  );

  return (
    <PageShell>
      <PageHeader
        breadcrumb={[{ label: "Admin", href: "/admin" }, { label: "Users" }]}
        title="Users"
        description="Manage trainers and clients on the platform."
        tabs={viewTabs}
      />

      {/* All Users view */}
      {view === "all" && (
        <>
          <PageToolbar
            // Phones: the filter form fills the row, so the archived link sits under it.
            className="max-sm:flex-col max-sm:items-stretch"
            end={
              <a
                href={usersHref({ view: "all", search, role, org: orgId, sort, archived: archivedOnly ? undefined : "1" })}
                className="text-body text-muted-foreground hover:text-foreground transition-colors whitespace-nowrap"
              >
                {archivedOnly ? "Back to active users" : "Archived only"}
              </a>
            }
          >
            <form method="GET" className="flex w-full flex-wrap items-center gap-2">
              <input type="hidden" name="view" value="all" />
              <div className="relative w-full sm:w-auto sm:min-w-[200px] sm:max-w-sm sm:flex-1">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  name="search"
                  defaultValue={search}
                  placeholder="Search name or email…"
                  className="h-10 pl-9 sm:h-9"
                />
              </div>
              {/* `items` gives SelectValue the label for the selected key (otherwise
                  Base UI prints the raw value, e.g. "ALL"). Phones stack the
                  selects full-width instead of sharing one row. */}
              <Select name="role" defaultValue={role} items={ROLE_ITEMS}>
                <SelectTrigger className="h-10 w-full sm:h-9 sm:w-36">
                  <SelectValue placeholder="All roles" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All roles</SelectItem>
                  <SelectItem value="TRAINER">Trainer</SelectItem>
                  <SelectItem value="CLIENT">Client</SelectItem>
                </SelectContent>
              </Select>
              <Select name="org" defaultValue={orgId || "ALL"}>
                <SelectTrigger className="h-10 w-full sm:h-9 sm:w-48">
                  <SelectValue placeholder="All organizations">
                    {selectedOrgLabel}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All organizations</SelectItem>
                  {(trainersForFilter ?? []).map(t => (
                    <SelectItem key={t.clerkOrgId!} value={t.clerkOrgId!}>
                      {t.firstName} {t.lastName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select name="sort" defaultValue={sort} items={SORT_ITEMS}>
                <SelectTrigger className="h-10 w-full sm:h-9 sm:w-44">
                  <SelectValue placeholder="Newest first" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="joined">Newest first</SelectItem>
                  <SelectItem value="active">Recently active</SelectItem>
                </SelectContent>
              </Select>
              <Button type="submit" variant="outline" className="h-10 w-full sm:h-9 sm:w-auto">
                Filter
              </Button>
            </form>
          </PageToolbar>

          <DataList
            columns={userColumns}
            data={users}
            keyExtractor={(u) => u.id}
            density="compact"
            emptyState={<EmptyState size="compact" icon={Users} title="No users found" />}
          />

          {totalPages > 1 && (
            <PaginationBar
              page={page}
              pageSize={25}
              total={total}
              itemLabel="users"
              buildHref={(p) =>
                usersHref({ view: "all", search, role, org: orgId, sort, page: p, archived: archivedOnly ? "1" : undefined })
              }
            />
          )}
        </>
      )}

      {/* By Organization view */}
      {view === "orgs" && trainersData && (
        <TrainersWithClientsTable trainers={trainersData} />
      )}
    </PageShell>
  );
}
