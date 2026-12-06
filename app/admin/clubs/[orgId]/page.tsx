import { requireSuperAdmin } from "@/lib/current-user";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BellRing, Clock, CreditCard, ExternalLink, Percent, Users } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getOrgType } from "@/lib/org-capabilities";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/shared/user-avatar";
import { LocalDate } from "@/components/shared/local-date";
import { EmptyState } from "@/components/shared/empty-state";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { StatCard } from "@/components/shared/stat-card";
import { DataList, type Column } from "@/components/shared/data-list";
import { StatusBadge } from "@/components/shared/status-badge";
import { COACHING_BADGE } from "@/lib/ui/status";
import { getClubAttentionCounts } from "@/lib/services/club-alerts.service";
import { getHouseCoach, HOUSE_COACH_FIRST_NAME } from "@/lib/services/house-coach.service";
import { describeClubPrice } from "@/lib/services/club-pricing.service";
import { isFreeClub } from "@/lib/clubs/free-club";
import { DEFAULT_CLUB_TRIAL_DAYS } from "@/lib/stripe-config";
import { awaitingFirstCheckout } from "@/lib/billing/access";
import { priceFormField } from "./price-fields";
import { clubProgramWhere, resourceOptions, starterOptions } from "./starter-options";
import { ClubForm } from "../club-form";
import { ExtendTrialButton } from "./extend-trial-button";
import { ConvertToTrainerButton } from "./convert-to-trainer-button";
import { CopyValue } from "./copy-value";
import { ManageClubButton } from "./manage-club-button";
import { HouseCoachName } from "./house-coach-name";
import { CLUB_MEMBER_LIST_LIMIT, memberListTruncationNote } from "./members-limit";

interface PageProps {
  params: Promise<{ orgId: string }>;
}

export const metadata = { title: "Club" };

export default async function AdminClubDetailPage({ params }: PageProps) {
  // Defense in depth: never rely on the admin layout alone.
  await requireSuperAdmin();
  const { orgId } = await params;
  const org = await prisma.organization.findUnique({ where: { clerkOrgId: orgId } });
  if (!org || getOrgType(org) !== "CLUB") notFound();

  const [houseCoach, attentionCounts] = await Promise.all([getHouseCoach(orgId), getClubAttentionCounts()]);
  const attention = attentionCounts.get(orgId) ?? 0;

  const now = new Date();
  const [programs, members, coachingRows, membershipPrice, coachingPrice, statusCounts, expired] = await Promise.all([
    // Global Programs, the house coach's templates and the current starters/resources.
    prisma.program.findMany({
      where: clubProgramWhere([...org.starterProgramIds, ...(org.resourceProgramIds ?? [])], houseCoach?.id ?? null),
      select: { id: true, name: true, schedulingType: true, isGlobal: true },
      orderBy: { name: "asc" },
    }),
    prisma.memberSubscription.findMany({
      where: { clerkOrgId: orgId },
      include: { user: { select: { firstName: true, lastName: true, email: true, imageUrl: true } } },
      orderBy: { createdAt: "desc" },
      take: CLUB_MEMBER_LIST_LIMIT,
    }),
    prisma.memberCoaching.findMany({ where: { clerkOrgId: orgId }, select: { userId: true, status: true } }),
    describeClubPrice(org.stripePriceId ?? null),
    describeClubPrice(org.coachingStripePriceId ?? null),
    prisma.memberSubscription.groupBy({ by: ["status"], where: { clerkOrgId: orgId }, _count: { _all: true } }),
    // Same rule as listClubsWithStats: a TRIALING row past its end date counts as ended.
    prisma.memberSubscription.count({ where: { clerkOrgId: orgId, status: "TRIALING", trialEndsAt: { lt: now } } }),
  ]);
  const countOf = (s: string) => statusCounts.find((g) => g.status === s)?._count._all ?? 0;
  const memberTotal = statusCounts.reduce((n, g) => n + g._count._all, 0);
  const trialing = countOf("TRIALING") - expired;
  const free = isFreeClub(org);
  // A free club's ACTIVE members aren't paying anyone.
  const paying = free ? 0 : countOf("ACTIVE") + countOf("PAST_DUE");
  const decided = memberTotal - trialing;
  const conversion = decided > 0 && !free ? `${Math.round((paying / decided) * 100)}%` : "—";
  const membershipField = priceFormField(membershipPrice);
  const coachingField = priceFormField(coachingPrice);
  const coachingByUser = new Map(coachingRows.map((c) => [c.userId, c.status]));

  const globalPrograms = starterOptions(programs, org.starterProgramIds);
  const resourcePrograms = resourceOptions(programs, org.resourceProgramIds ?? []);

  type Member = (typeof members)[number];
  const columns: Column<Member>[] = [
    {
      key: "name",
      header: "Member",
      render: (m) => {
        const name = [m.user.firstName, m.user.lastName].filter(Boolean).join(" ");
        return (
          <div className="flex min-w-0 items-center gap-3">
            <UserAvatar
              imageUrl={m.user.imageUrl}
              firstName={m.user.firstName}
              lastName={m.user.lastName}
              email={m.user.email}
            />
            <div className="min-w-0">
              <p className="truncate font-medium text-foreground">{name || "—"}</p>
              <p className="truncate text-caption">{m.user.email}</p>
            </div>
          </div>
        );
      },
    },
    { key: "status", header: "Status", render: (m) => <StatusBadge status={m.status} size="sm" /> },
    // A free club has no trial, so its members get no trial column or extension.
    ...(free
      ? []
      : [
          {
            key: "trialEnds",
            header: "Trial ends",
            className: "hidden md:table-cell",
            render: (m: Member) => (
              <span className="text-caption">
                {awaitingFirstCheckout({ ...m, trialEndsAt: new Date(m.trialEndsAt), stripeSubscriptionId: m.stripeSubscriptionId ?? null }) ? (
                  "Awaiting checkout"
                ) : (
                  <LocalDate value={m.trialEndsAt} />
                )}
              </span>
            ),
          } satisfies Column<Member>,
        ]),
    {
      key: "starter",
      header: "Starter",
      className: "hidden lg:table-cell",
      render: (m) => <StatusBadge status={m.starterStatus} size="sm" dot={false} />,
    },
    {
      key: "coaching",
      header: "Coaching",
      className: "hidden lg:table-cell",
      render: (m) => {
        const status = coachingByUser.get(m.userId);
        const badge = status ? COACHING_BADGE[status] : undefined;
        return badge ? (
          <StatusBadge status={status!} label={badge.label} role={badge.role} size="sm" />
        ) : (
          <span className="text-caption">—</span>
        );
      },
    },
    ...(free
      ? []
      : [
          {
            key: "actions",
            header: "",
            align: "right",
            render: (m: Member) => (
              <div className="flex justify-end">
                <ExtendTrialButton
                  userId={m.userId}
                  disabled={!(m.status === "TRIALING" || (m.status === "CANCELED" && !m.stripeSubscriptionId))}
                />
              </div>
            ),
          } satisfies Column<Member>,
        ]),
  ];

  const houseCoachName = houseCoach
    ? [houseCoach.firstName, houseCoach.lastName].filter(Boolean).join(" ") || houseCoach.email
    : null;
  const clubState = houseCoach
    ? { label: "Active", role: "success" as const }
    : { label: "No house coach", role: "danger" as const };
  const joinPath = `/join/${org.joinSlug}`;

  return (
    <PageShell>
      <PageHeader
        breadcrumb={[{ label: "Admin", href: "/admin" }, { label: "Clubs", href: "/admin/clubs" }, { label: org.name }]}
        title={org.name}
        meta={
          <>
            <StatusBadge status={clubState.label} label={clubState.label} role={clubState.role} />
            <span>
              Created <LocalDate value={org.createdAt} />
            </span>
          </>
        }
        secondaryActions={
          <Button variant="outline" asChild>
            <Link href={joinPath} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="size-4" />
              View join page
            </Link>
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5">
        <StatCard
          size="compact"
          label="Needs attention"
          value={attention}
          icon={BellRing}
          role={attention > 0 ? "danger" : undefined}
        />
        <StatCard size="compact" label="Members" value={memberTotal} icon={Users} />
        <StatCard size="compact" label="On trial" value={trialing} icon={Clock} />
        <StatCard size="compact" label="Paying" value={paying} icon={CreditCard} role="success" />
        <StatCard size="compact" label="Trial conversion" value={conversion} icon={Percent} role="info" />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <ClubForm
          mode="edit"
          clerkOrgId={orgId}
          globalPrograms={globalPrograms}
          resourcePrograms={resourcePrograms}
          initial={{
            name: org.name,
            joinSlug: org.joinSlug ?? "",
            joinCode: org.joinCode ?? "",
            trialDays: org.trialDays ?? DEFAULT_CLUB_TRIAL_DAYS,
            membershipAmount: free ? "0" : membershipField.amount,
            coachingAmount: coachingField.amount,
            starterProgramIds: org.starterProgramIds,
            resourceProgramIds: org.resourceProgramIds ?? [],
            trialRequiresCard: org.trialRequiresCard === true,
            openJoin: org.openJoin === true,
          }}
          priceNotes={{ membership: membershipField.note, coaching: coachingField.note }}
        />

        <aside className="flex flex-col gap-6">
          <SectionCard title="House coach">
            <div className="flex flex-col gap-4">
              {houseCoachName ? (
                <HouseCoachName
                  clerkOrgId={org.clerkOrgId}
                  name={houseCoachName}
                  customName={org.houseCoachName ?? null}
                  defaultName={`${HOUSE_COACH_FIRST_NAME} ${org.name}`}
                />
              ) : (
                <p className="text-body text-muted-foreground">No house coach yet.</p>
              )}
              <p className="text-body text-muted-foreground">
                Members talk to this account. Admins manage the club through it.
              </p>
              <ManageClubButton clerkOrgId={org.clerkOrgId} />
            </div>
          </SectionCard>

          <SectionCard title="Joining" description="Share both with new members.">
            <div className="flex flex-col gap-4">
              <CopyValue label="Join link" value={joinPath} absolute />
              <CopyValue label="Access code" value={org.joinCode ?? "—"} />
            </div>
          </SectionCard>

          <SectionCard title="Branding">
            <p className="text-body text-muted-foreground">
              Admins manage the club&apos;s logo and colours through the house coach.
            </p>
          </SectionCard>

          <SectionCard
            title="Convert to trainer org"
            description="Stops member billing and turns off the join link. Only possible while the club has no members."
            className="ring-danger-border"
          >
            <ConvertToTrainerButton clerkOrgId={orgId} hasMembers={members.length > 0} />
          </SectionCard>
        </aside>
      </div>

      <SectionCard
        title="Members"
        count={memberTotal}
        description={memberListTruncationNote(members.length)}
        contentClassName="px-0 pb-0"
      >
        <DataList
          columns={columns}
          data={members}
          keyExtractor={(m) => m.id}
          emptyState={<EmptyState size="compact" icon={Users} title="No members yet" description="Members appear here once they join." />}
          className="rounded-none border-t border-border shadow-none ring-0"
        />
      </SectionCard>
    </PageShell>
  );
}
