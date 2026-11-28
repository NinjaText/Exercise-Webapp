import { UtensilsCrossed, TrendingUp, Flame, Droplet, ClipboardCheck } from "lucide-react";
import { getCurrentUser } from "@/lib/current-user";
import type { StatusRole } from "@/lib/ui/status";
import * as nutritionService from "@/lib/services/nutrition.service";
import * as accountabilityService from "@/lib/services/accountability.service";
import { MacroProgressBars } from "@/components/nutrition/macro-progress-bars";
import { WaterTracker } from "@/components/nutrition/water-tracker";
import { NutritionGoalsDialog } from "@/components/nutrition/nutrition-goals-dialog";
import { MealLogDialog } from "@/components/nutrition/meal-log-dialog";
import { MealsTable } from "@/components/nutrition/meals-table";
import { MealsRangeFilter } from "@/components/nutrition/meals-range-filter";
import { formatUtcDate } from "@/components/nutrition/nutrition-date-utils";
import { DayNotesCard } from "@/components/nutrition/day-notes-card";
import { ClientRosterAdherence } from "@/components/nutrition/client-roster-adherence";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { TrendRangeToggle } from "@/components/nutrition/trend-range-toggle";
import { AccountabilityScoreCard } from "@/components/nutrition/accountability-score-card";
import { DailySummaryCard } from "@/components/nutrition/ai-summary-card";
import { WeeklyReviewCard } from "@/components/nutrition/weekly-review-card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { getViewerToday } from "@/lib/utils/viewer-day.server";

/** `today` is the viewer's local day as a UTC-anchored date, so it's formatted in UTC. */
function getTodayLabel(today: Date): string {
  return today.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

export default async function NutritionPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; start?: string; end?: string }>;
}) {
  const rangeParams = await searchParams;
  const user = await getCurrentUser();

  if (user.role === "TRAINER") {
    return <TrainerNutritionView trainerId={user.id} />;
  }

  return <ClientNutritionView clientId={user.id} rangeParams={rangeParams} />;
}

function describeEmptyRange(preset: nutritionService.NutritionRangePreset, start: Date, end: Date): string {
  if (preset === "TODAY") return "No meals logged today.";
  if (start.getTime() === end.getTime()) return `No meals logged for ${formatUtcDate(start)}.`;
  return `No meals logged between ${formatUtcDate(start)} and ${formatUtcDate(end)}.`;
}

function adherenceRole(pct: number | null): StatusRole {
  if (pct === null) return "neutral";
  if (pct >= 85) return "success";
  if (pct >= 60) return "warning";
  return "danger";
}

// ─── Client View ─────────────────────────────────────────────────────────────

async function ClientNutritionView({
  clientId,
  rangeParams,
}: {
  clientId: string;
  rangeParams: { range?: string; start?: string; end?: string };
}) {
  // The client's local calendar day — meals logged at 00:24 belong to the
  // day on their clock, and the trend charts must end on it.
  const today = await getViewerToday();
  const { preset, start, end } = nutritionService.parseNutritionRangeParams(rangeParams, today);
  const isSingleDay = start.getTime() === end.getTime();

  const [summary, history7, history30, weekly, mealsLogs, mealsComments] = await Promise.all([
    nutritionService.getDailySummary(clientId, today),
    nutritionService.getNutritionHistory(clientId, 7, today),
    nutritionService.getNutritionHistory(clientId, 30, today),
    accountabilityService.computeWeeklyAccountabilityScore(clientId, today),
    nutritionService.getNutritionLogsForRange(clientId, start, end),
    nutritionService.getNutritionCommentsForRange(clientId, start, end),
  ]);

  const daily = weekly.days[weekly.days.length - 1];
  const streak = nutritionService.computeLoggingStreak(history30);

  return (
    <PageShell>
      <Tabs defaultValue="today" className="gap-6">
        <PageHeader
          title="Nutrition"
          description={getTodayLabel(today)}
          // Streak and adherence used to be their own row of stat cards, with a
          // water card that repeated the Water tracker right below it. They're
          // glanceable facts, so they live in the header meta line now.
          meta={
            <>
              <span className="inline-flex items-center gap-1">
                <Flame className="size-3.5 text-warning-foreground" aria-hidden />
                {streak}-day logging streak
              </span>
              {summary.adherencePct !== null && (
                <StatusBadge
                  status="adherence"
                  role={adherenceRole(summary.adherencePct)}
                  size="sm"
                  label={`${summary.adherencePct}% on target`}
                />
              )}
            </>
          }
          primaryAction={<MealLogDialog clientId={clientId} date={today} />}
          secondaryActions={<NutritionGoalsDialog clientId={clientId} role="CLIENT" target={summary.target} />}
          tabs={
            <TabsList variant="line">
              <TabsTrigger value="today">
                <UtensilsCrossed />
                Today
              </TabsTrigger>
              <TabsTrigger value="insights">
                <TrendingUp />
                Insights
              </TabsTrigger>
            </TabsList>
          }
        />

        <TabsContent value="today" className="flex flex-col gap-6">
          <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <SectionCard title="Macros" icon={Flame}>
            <MacroProgressBars
              calories={{ consumed: summary.consumed.calories, target: summary.target.calories }}
              proteinG={{ consumed: summary.consumed.proteinG, target: summary.target.proteinG }}
              carbsG={{ consumed: summary.consumed.carbsG, target: summary.target.carbsG }}
              fatG={{ consumed: summary.consumed.fatG, target: summary.target.fatG }}
            />
          </SectionCard>

          <SectionCard title="Water" icon={Droplet}>
            <WaterTracker
              clientId={clientId}
              date={today}
              consumedMl={summary.consumed.waterMl}
              targetMl={summary.target.waterMl}
            />
          </SectionCard>
          </div>

          <SectionCard
            title="Meals"
            icon={UtensilsCrossed}
            action={<MealsRangeFilter preset={preset} start={start} end={end} />}
          >
            <MealsTable
              clientId={clientId}
              logs={mealsLogs}
              comments={mealsComments}
              canDelete
              canEdit
              emptyMessage={describeEmptyRange(preset, start, end)}
            />
          </SectionCard>

          {isSingleDay && <DayNotesCard clientId={clientId} date={start} comments={mealsComments} />}

          <Card className="px-4 sm:px-5">
            <DailySummaryCard clientId={clientId} date={today} />
          </Card>
        </TabsContent>

        <TabsContent value="insights" className="flex flex-col gap-6">
          <SectionCard title="Accountability" icon={ClipboardCheck}>
            <AccountabilityScoreCard
              dailyScore={daily.score}
              dailyBreakdown={daily.breakdown}
              weeklyScore={weekly.weeklyScore}
            />
          </SectionCard>

          <SectionCard title="Trends" icon={TrendingUp}>
            <TrendRangeToggle history7={history7} history30={history30} streak={streak} />
          </SectionCard>

          <Card className="px-4 sm:px-5">
            <WeeklyReviewCard clientId={clientId} referenceDate={today} title="My Weekly Review" />
          </Card>
        </TabsContent>
      </Tabs>
    </PageShell>
  );
}

// ─── Trainer View ───────────────────────────────────────────────────────────

async function TrainerNutritionView({ trainerId }: { trainerId: string }) {
  const today = await getViewerToday();
  const clients = await nutritionService.getRosterAdherenceSnapshot(trainerId, today);

  return (
    <PageShell>
      <PageHeader
        title="Client Nutrition"
        description={`${getTodayLabel(today)} — today's adherence at a glance`}
      />

      <ClientRosterAdherence clients={clients} />
    </PageShell>
  );
}
