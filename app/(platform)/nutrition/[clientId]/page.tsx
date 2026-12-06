import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/current-user";
import { getClientIdsForTrainer } from "@/lib/services/client.service";
import { prisma } from "@/lib/prisma";
import * as nutritionService from "@/lib/services/nutrition.service";
import * as accountabilityService from "@/lib/services/accountability.service";
import { getDisplayName } from "@/lib/utils/display-name";
import { pluralize } from "@/lib/utils/formatting";
import { MacroProgressBars } from "@/components/nutrition/macro-progress-bars";
import { WaterTracker } from "@/components/nutrition/water-tracker";
import { NutritionGoalsDialog } from "@/components/nutrition/nutrition-goals-dialog";
import { MealsTable } from "@/components/nutrition/meals-table";
import { MealsRangeFilter } from "@/components/nutrition/meals-range-filter";
import { formatUtcDate } from "@/components/nutrition/nutrition-date-utils";
import { DayNotesCard } from "@/components/nutrition/day-notes-card";
import { TrendRangeToggle } from "@/components/nutrition/trend-range-toggle";
import { AccountabilityScoreCard } from "@/components/nutrition/accountability-score-card";
import { WeeklyReviewCard } from "@/components/nutrition/weekly-review-card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageShell } from "@/components/shared/page-shell";
import { PageHeader } from "@/components/shared/page-header";
import { SectionCard } from "@/components/shared/section-card";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { UtensilsCrossed, TrendingUp, Calculator } from "lucide-react";
import { getViewerToday } from "@/lib/utils/viewer-day.server";

function describeEmptyRange(preset: nutritionService.NutritionRangePreset, start: Date, end: Date): string {
  if (preset === "TODAY") return "No meals logged today";
  if (start.getTime() === end.getTime()) return `No meals logged for ${formatUtcDate(start)}`;
  return `No meals logged between ${formatUtcDate(start)} and ${formatUtcDate(end)}`;
}

export default async function ClientNutritionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientId: string }>;
  searchParams: Promise<{ range?: string; start?: string; end?: string }>;
}) {
  const { clientId } = await params;
  const rangeParams = await searchParams;
  const user = await getCurrentUser();

  if (user.role !== "TRAINER") notFound();

  const clientIds = await getClientIdsForTrainer(user.id);
  if (!clientIds.includes(clientId)) notFound();

  const client = await prisma.user.findUnique({
    where: { id: clientId },
    select: { firstName: true, lastName: true, email: true },
  });
  if (!client) notFound();

  const clientName = getDisplayName(client);

  // The trainer's local calendar day (UTC-anchored), not the server's UTC date.
  const today = await getViewerToday();
  const { preset, start, end } = nutritionService.parseNutritionRangeParams(rangeParams, today);
  const isSingleDay = start.getTime() === end.getTime();
  const [summary, mealsLogs, mealsComments, history7, history30, weekly] = await Promise.all([
    nutritionService.getDailySummary(clientId, today),
    nutritionService.getNutritionLogsForRange(clientId, start, end),
    nutritionService.getNutritionCommentsForRange(clientId, start, end),
    nutritionService.getNutritionHistory(clientId, 7, today),
    nutritionService.getNutritionHistory(clientId, 30, today),
    accountabilityService.computeWeeklyAccountabilityScore(clientId, today),
  ]);
  const daily = weekly.days[weekly.days.length - 1];
  const streak = nutritionService.computeLoggingStreak(history30);

  return (
    <PageShell>
      <Tabs defaultValue="today" className="gap-6">
        <PageHeader
          breadcrumb={[{ label: "Nutrition", href: "/nutrition" }, { label: clientName }]}
          title={clientName}
          description={`${pluralize(summary.mealsLogged, "meal")} logged today`}
          primaryAction={
            <NutritionGoalsDialog clientId={clientId} role="TRAINER" target={summary.target} variant="default" />
          }
          secondaryActions={
            <Button variant="outline" asChild>
              <Link href={`/nutrition/${clientId}/calculator`}>
                <Calculator className="size-4" />
                Macro calculator
              </Link>
            </Button>
          }
          meta={
            summary.adherencePct !== null ? (
              <span className="tabular-nums">{summary.adherencePct}% adherence today</span>
            ) : undefined
          }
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

        <SectionCard title="Today's nutrition">
          <div className="flex flex-col gap-4">
            <MacroProgressBars
              calories={{ consumed: summary.consumed.calories, target: summary.target.calories }}
              proteinG={{ consumed: summary.consumed.proteinG, target: summary.target.proteinG }}
              carbsG={{ consumed: summary.consumed.carbsG, target: summary.target.carbsG }}
              fatG={{ consumed: summary.consumed.fatG, target: summary.target.fatG }}
            />
            <div className="border-t border-border pt-4">
              <WaterTracker
                clientId={clientId}
                date={today}
                consumedMl={summary.consumed.waterMl}
                targetMl={summary.target.waterMl}
                readOnly
              />
            </div>
          </div>
        </SectionCard>

        <TabsContent value="today" className="flex flex-col gap-6">
          <SectionCard
            title="Meals"
            icon={UtensilsCrossed}
            action={<MealsRangeFilter preset={preset} start={start} end={end} />}
          >
          <MealsTable
            clientId={clientId}
            logs={mealsLogs}
            comments={mealsComments}
            canDelete={false}
            canEdit
            emptyMessage={describeEmptyRange(preset, start, end)}
          />
          </SectionCard>

          {isSingleDay && <DayNotesCard clientId={clientId} date={start} comments={mealsComments} />}
        </TabsContent>

        <TabsContent value="insights" className="flex flex-col gap-6">
          <SectionCard title="Accountability score">
            <AccountabilityScoreCard
              dailyScore={daily.score}
              dailyBreakdown={daily.breakdown}
              weeklyScore={weekly.weeklyScore}
            />
          </SectionCard>

          <SectionCard title="Trends">
            <TrendRangeToggle history7={history7} history30={history30} streak={streak} />
          </SectionCard>

          <Card className="px-4 sm:px-5">
            <WeeklyReviewCard
              clientId={clientId}
              referenceDate={today}
              title={`${clientName}'s weekly nutrition summary`}
            />
          </Card>
        </TabsContent>
      </Tabs>
    </PageShell>
  );
}
