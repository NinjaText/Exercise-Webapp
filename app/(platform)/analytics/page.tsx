import { auth } from "@clerk/nextjs/server";
import { requireRole } from "@/lib/current-user";
import { getBusinessMetrics } from "@/lib/services/business-metrics.service";
import {
  NewClientsTrendChart,
  AttendanceTrendChart,
} from "@/components/analytics/business-metrics-charts";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { PageShell } from "@/components/shared/page-shell";
import { StatCard } from "@/components/shared/stat-card";
import { formatStripeAmount } from "@/lib/utils/money";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { DollarSign, UserPlus, Repeat, CalendarCheck, Package, Users, Building2 } from "lucide-react";

/**
 * Trainer-facing, organization-scoped business analytics.
 *
 * Distinct from the platform-wide super-admin analytics at /admin/analytics:
 * every figure here is scoped to the viewing trainer's Clerk organization.
 */
export default async function AnalyticsPage() {
  const [user, { orgId: sessionOrgId }] = await Promise.all([
    requireRole("TRAINER"),
    auth(),
  ]);

  // DB org first (a session can be switched to another org the user belongs to);
  // the session org covers accounts created before Clerk Organizations were configured.
  const organizationOrgId = user.clerkOrgId ?? sessionOrgId ?? undefined;

  const metrics = await getBusinessMetrics({ orgId: organizationOrgId });

  const statCards = [
    {
      label: "Revenue this month",
      value: formatStripeAmount(metrics.revenueThisMonthCents, "usd"),
      icon: DollarSign,
    },
    {
      label: "New clients",
      value: metrics.newClientsThisMonth.toLocaleString(),
      icon: UserPlus,
    },
    {
      label: "Retention",
      value: metrics.retentionRate === null ? "—" : `${metrics.retentionRate}%`,
      icon: Repeat,
    },
    {
      label: "Average attendance",
      value: `${metrics.averageAttendanceRate}%`,
      icon: CalendarCheck,
    },
    {
      label: "Programs sold",
      value: metrics.programsSold.toLocaleString(),
      icon: Package,
    },
  ];

  return (
    <PageShell>
      <PageHeader
        title="Analytics"
        description="Business performance for your organization this month."
      />

      {!metrics.hasOrganization && (
        <Card className="py-0">
          <EmptyState
            size="compact"
            icon={Building2}
            title="No organization yet"
            description="Your account isn't linked to an organization yet, so there's no data to report. Metrics will populate once your organization is set up."
          />
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-5">
        {statCards.map((card) => (
          <StatCard
            key={card.label}
            label={card.label}
            value={card.value}
            icon={card.icon}
            role="brand"
            size="compact"
          />
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="New clients per month" icon={Users}>
          <NewClientsTrendChart data={metrics.newClientsTrend} />
        </SectionCard>
        <SectionCard title="Average attendance per month" icon={CalendarCheck}>
          <AttendanceTrendChart data={metrics.attendanceTrend} />
        </SectionCard>
      </div>
    </PageShell>
  );
}
