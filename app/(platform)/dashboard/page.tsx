import { getCurrentUser, isSuperAdmin } from "@/lib/current-user";
import { getCapabilitiesForUser } from "@/lib/org-capabilities.server";
import { prisma } from "@/lib/prisma";
import { PageShell } from "@/components/shared/page-shell";
import { TrainerDashboard } from "@/components/dashboard/trainer-dashboard";
import { ClientDashboard } from "@/components/dashboard/client-dashboard";
import * as sessionService from "@/lib/services/session.service";
import * as messageService from "@/lib/services/message.service";
import * as programService from "@/lib/services/program.service";
import { getClientIdsForTrainer } from "@/lib/services/client.service";
import { getCoachingViewModel } from "@/lib/clubs/coaching-view";
import { getTrainerCoachingRequests } from "@/lib/clubs/trainer-coaching";
import { getDashboardInsights } from "@/lib/services/dashboard-insights.service";
import { computeCurrentStreak } from "@/lib/utils/streak";
import { getProgramSchedulingType } from "@/lib/utils/program-scheduling";
import { getTodaysReflectionCardData } from "@/lib/reflections/todays-reflection-card-data";
import type { TrainerMessagePreview } from "@/components/dashboard/trainer-message-banner";
import type { QuickResourceItem } from "@/components/dashboard/quick-resources-list";
import type { FailedPaymentNotice } from "@/components/dashboard/payment-failed-banner";
import { listSubscriptionsForClient } from "@/lib/services/offer-subscription.service";
import { startOfWeek, endOfWeek } from "date-fns";
import { getViewerTimeZone } from "@/lib/utils/viewer-day.server";
import { localDayInZone } from "@/lib/utils/local-day";
import { toLocalCalendarDate } from "@/lib/utils/calendar-date";
import { getAiUsageSummaryForTrainer } from "@/lib/ai/usage/service";
import { AiUsageMeterCard } from "@/components/dashboard/ai-usage-meter-card";

/** How many Resources the dashboard's quick-access list shows. */
const MAX_DASHBOARD_RESOURCES = 6;

export default async function DashboardPage() {
  const user = await getCurrentUser();

  const now = new Date();
  // The viewer's wall clock (mia_tz cookie) — the server runs in UTC.
  const timeZone = await getViewerTimeZone();
  const viewerToday = localDayInZone(now, timeZone);

  if (user.role === "TRAINER") {
    // The trainer dashboard renders a Mon–Sun status strip per client, so its
    // session window must be a Monday-start week.
    const trainerWeekStart = startOfWeek(now, { weekStartsOn: 1 });
    const trainerWeekEnd = endOfWeek(now, { weekStartsOn: 1 });

    // Overdue sessions must read as Missed in every stat and strip below, so
    // the sweep runs before the parallel reads rather than racing them.
    await sessionService.markPastDueSessionsMissed(now, { trainerId: user.id });

    const [
      clientIds,
      activePlans,
      pendingFeedback,
      unreadMessages,
      activePrograms,
      upcomingSessions,
      insights,
      inboxThreads,
      coachingRequests,
      aiUsage,
    ] = await Promise.all([
      getClientIdsForTrainer(user.id),
      prisma.workoutPlan.count({
        where: { createdById: user.id, status: "ACTIVE" },
      }),
      prisma.exerciseFeedback.count({
        where: {
          trainerResponse: null,
          planExercise: { plan: { createdById: user.id } },
        },
      }),
      prisma.message.count({
        where: { recipientId: user.id, isRead: false },
      }),
      prisma.program.count({
        where: { trainerId: user.id, status: "ACTIVE" },
      }),
      sessionService.getSessionsForTrainer(user.id, {
        from: trainerWeekStart,
        to: trainerWeekEnd,
      }),
      getDashboardInsights(user.id, now),
      messageService.getInboxThreads(user.id),
      // null (and no coaching query) unless this is a house coach.
      getTrainerCoachingRequests(user),
      // Never throws: null hides the meter.
      isSuperAdmin().catch(() => false).then((superAdmin) => getAiUsageSummaryForTrainer(user, { superAdmin })),
    ]);

    // Resources have no schedule, so a lazily-created resource session must
    // never show up in the week's workout plan alongside scheduled work.
    const scheduledSessions = upcomingSessions.filter(
      (session) =>
        getProgramSchedulingType({
          schedulingType: session.workout?.program?.schedulingType ?? null,
        }) === "SCHEDULED"
    );

    return (
      <PageShell>
        <TrainerDashboard
          timeZone={timeZone}
          clientCount={clientIds.length}
          activePlans={activePlans}
          pendingFeedback={pendingFeedback}
          unreadMessages={unreadMessages}
          activePrograms={activePrograms}
          upcomingSessions={scheduledSessions}
          priorities={insights.priorities}
          clientsNeedingAttention={insights.clientsNeedingAttention}
          sessionsDueToday={insights.sessionsDueToday}
          clientMetrics={insights.clientMetrics}
          recentMessages={inboxThreads.slice(0, 5)}
          clientProgress={insights.clientProgress}
          coachingRequests={coachingRequests}
        />
        {aiUsage && <AiUsageMeterCard summary={aiUsage} />}
      </PageShell>
    );
  }

  // Client dashboard. Uncoached club members have no inbox (messaging capability off).
  const calendarWindow = sessionService.getClientCalendarWindow(now);
  const [{ messaging: showInbox, billing }, coaching] = await Promise.all([
    getCapabilitiesForUser(user),
    getCoachingViewModel(user),
  ]);
  // Trainer-billed orgs sell coaching through Stripe Connect; a past-due
  // membership gets a banner, since the Store itself is off the nav.
  const failedPaymentPromise: Promise<FailedPaymentNotice | null> =
    billing === "trainer"
      ? listSubscriptionsForClient(user.id)
          .then((subs) => {
            const pastDue = subs.find((s) => s.status === "PAST_DUE");
            return pastDue ? { offerName: pastDue.offerName } : null;
          })
          .catch(() => null)
      : Promise.resolve(null);
  // Started now, awaited at render: runs alongside the queries below. Never throws.
  const todaysReflectionPromise = getTodaysReflectionCardData(user, { messaging: showInbox, day: now });

  const [
    calendarSessions,
    completedSessionDates,
    exercisesCompleted,
    inboxThreads,
    assignedPrograms,
  ] = await Promise.all([
    sessionService.getClientCalendarSessions(user.id, calendarWindow),
    prisma.workoutSessionV2.findMany({
      where: { clientId: user.id, status: "COMPLETED" },
      select: { startedAt: true, completedAt: true, durationMinutes: true },
    }),
    prisma.sessionExerciseLog.count({
      where: { session: { clientId: user.id }, status: "COMPLETED" },
    }),
    showInbox ? messageService.getInboxThreads(user.id) : Promise.resolve([]),
    programService.getProgramsForClient(user.id),
  ]);

  // --- Trainer message banner -------------------------------------------
  // Only an *unread* thread whose latest message is the trainer's warrants
  // interrupting the dashboard; anything else stays in the Inbox. The sender
  // check matters: a thread can hold unread trainer messages while the newest
  // item is the client's own reply (or shared reflection), and announcing that
  // back to them as "from your trainer" is wrong.
  const unreadTrainerThread =
    inboxThreads.find(
      (t) => t.otherUser.role === "TRAINER" && t.unreadCount > 0 && t.lastMessage.senderId === t.otherUser.id,
    ) ?? null;
  const unreadTrainerMessage: TrainerMessagePreview | null = unreadTrainerThread
    ? {
        trainerId: unreadTrainerThread.otherUser.id,
        trainerName:
          `${unreadTrainerThread.otherUser.firstName} ${unreadTrainerThread.otherUser.lastName}`.trim() ||
          "Your trainer",
        preview: unreadTrainerThread.lastMessage.content,
        sentAt: unreadTrainerThread.lastMessage.createdAt,
        unreadCount: unreadTrainerThread.unreadCount,
      }
    : null;

  // A Resource is the On-Demand half of the assigned programs — the Scheduled
  // ones drive the calendar and the "Up next" hero instead.
  const resources: QuickResourceItem[] = assignedPrograms
    .filter((p) => getProgramSchedulingType(p) === "ON_DEMAND")
    .slice(0, MAX_DASHBOARD_RESOURCES)
    .map((p) => ({
      id: p.id,
      name: p.name,
      workoutCount: p._count.workouts,
      // Resources are usually a single routine, so the program's own duration
      // isn't meaningful — there's no per-workout estimate in this list query.
      estimatedMinutes: null,
      tags: p.tags,
      activities: p.activities,
      goals: p.goals,
      bodyAreas: p.bodyAreas,
    }));

  // Open sessions; the hero picks today's / the next one / a still-open
  // catch-up from these on the viewer's day (lib/utils/session-picker.ts).
  const upcomingSessions = calendarSessions.filter(
    (s) => s.status === "SCHEDULED" || s.status === "IN_PROGRESS"
  );

  // computeCurrentStreak keys days by local (server = UTC) components, so hand
  // it each workout's calendar day on the viewer's clock as a local-midnight Date.
  const currentStreak = computeCurrentStreak(
    completedSessionDates.map((s) => toLocalCalendarDate(localDayInZone(s.completedAt ?? now, timeZone))),
    toLocalCalendarDate(viewerToday)
  );
  // The tracker's own elapsed time when it reported one (guided timer,
  // follow-along watch time); otherwise wall-clock from start to finish.
  const minutesExercised = Math.round(
    completedSessionDates.reduce((total, s) => {
      if (s.durationMinutes != null) return total + s.durationMinutes;
      if (!s.startedAt || !s.completedAt) return total;
      return total + (s.completedAt.getTime() - s.startedAt.getTime()) / 60000;
    }, 0)
  );
  const workoutsCompleted = completedSessionDates.length;

  return (
    <PageShell>
      <ClientDashboard
        firstName={user.firstName}
        upcomingSessions={upcomingSessions}
        calendarSessions={calendarSessions}
        currentStreak={currentStreak}
        workoutsCompleted={workoutsCompleted}
        exercisesCompleted={exercisesCompleted}
        minutesExercised={minutesExercised}
        unreadTrainerMessage={unreadTrainerMessage}
        resources={resources}
        inboxThreads={inboxThreads}
        showInbox={showInbox}
        coaching={coaching}
        todaysReflection={await todaysReflectionPromise}
        failedPayment={await failedPaymentPromise}
        viewerToday={viewerToday}
      />
    </PageShell>
  );
}
