import { requireSuperAdmin } from "@/lib/current-user";
import { getPlatformStats, getRecentUsers, getTopTrainers } from "@/lib/services/admin.service";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { SectionCard } from "@/components/shared/section-card";
import { Users, UserCheck, User, Dumbbell, Library, Activity, TrendingUp, Zap } from "lucide-react";
import { UserAvatar } from "@/components/shared/user-avatar";
import { LocalDate } from "@/components/shared/local-date";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";

export const metadata = { title: "Overview" };

export default async function AdminOverviewPage() {
  // Defense in depth: never rely on the admin layout alone.
  await requireSuperAdmin();
  const [stats, recentUsers, topTrainers] = await Promise.all([
    getPlatformStats(),
    getRecentUsers(8),
    getTopTrainers(5),
  ]);

  return (
    <PageShell>
      <PageHeader
        breadcrumb={[{ label: "Admin", href: "/admin" }]}
        title="Overview"
        description="Real-time snapshot of all activity across the MIA Performance platform."
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Total users"
          value={stats.totalUsers.toLocaleString()}
          description={`+${stats.newUsersThisMonth} this month`}
          icon={Users}
          role="info"
        />
        <StatCard label="Trainers" value={stats.trainers.toLocaleString()} icon={UserCheck} role="brand" />
        <StatCard label="Clients" value={stats.clients.toLocaleString()} icon={User} role="success" />
        <StatCard
          label="Active programs"
          value={stats.activePrograms.toLocaleString()}
          icon={TrendingUp}
          role="success"
        />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Exercises"
          value={stats.totalExercises.toLocaleString()}
          description="In library"
          icon={Dumbbell}
          role="neutral"
        />
        <StatCard label="Total programs" value={stats.totalPrograms.toLocaleString()} icon={Library} role="neutral" />
        <StatCard label="Sessions completed" value={stats.totalSessions.toLocaleString()} icon={Activity} role="neutral" />
        <StatCard
          label="New this month"
          value={stats.newUsersThisMonth.toLocaleString()}
          description="Sign-ups"
          icon={Zap}
          role="neutral"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Recent sign-ups" action={{ label: "View all", href: "/admin/users" }} contentClassName="px-0 pb-0">
          <div className="divide-y divide-border">
            {recentUsers.map((u) => (
              <div key={u.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <UserAvatar imageUrl={u.imageUrl} firstName={u.firstName} lastName={u.lastName} email={u.email} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body font-medium text-foreground">
                    {u.firstName} {u.lastName}
                  </p>
                  <p className="truncate text-caption">{u.email}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <StatusBadge status={u.role} size="sm" />
                  <LocalDate value={u.createdAt} format="short" className="text-caption" />
                </div>
              </div>
            ))}
            {recentUsers.length === 0 && <EmptyState size="compact" icon={Users} title="No sign-ups yet" />}
          </div>
        </SectionCard>

        <SectionCard
          title="Top trainers"
          action={<span className="text-caption">by client count</span>}
          contentClassName="px-0 pb-0"
        >
          <div className="divide-y divide-border">
            {topTrainers.map((c, i) => (
              <div key={c.id} className="flex items-center gap-2 px-4 py-3 sm:gap-3 sm:px-5">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-label font-bold text-muted-foreground">
                  {i + 1}
                </span>
                <UserAvatar imageUrl={c.imageUrl} name={c.name} email={c.email} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body font-medium text-foreground">{c.name}</p>
                  <p className="truncate text-caption">{c.email}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-right">
                  <div>
                    <p className="text-body font-bold tabular-nums text-foreground">{c.clientCount}</p>
                    <p className="text-caption">{c.clientCount === 1 ? "client" : "clients"}</p>
                  </div>
                  <div>
                    <p className="text-body font-bold tabular-nums text-foreground">{c.programCount}</p>
                    <p className="text-caption">{c.programCount === 1 ? "program" : "programs"}</p>
                  </div>
                </div>
              </div>
            ))}
            {topTrainers.length === 0 && (
              <EmptyState size="compact" icon={UserCheck} title="No trainers yet" />
            )}
          </div>
        </SectionCard>
      </div>
    </PageShell>
  );
}
