"use client";

import { Fragment, useState, useTransition } from "react";
import { toast } from "sonner";
import { ChevronRight, MessageCircle, Trash2, Loader2, UtensilsCrossed } from "lucide-react";
import { cn } from "@/lib/utils";
import { deleteNutritionLogAction } from "@/actions/nutrition-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { formatTime } from "@/lib/utils/dates";
import { pluralize } from "@/lib/utils/formatting";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CommentThread } from "./comment-thread";
import { EditMealGroupDialog } from "./edit-meal-group-dialog";
import { formatUtcDate, toDateParam } from "./nutrition-date-utils";

interface Comment {
  id: string;
  body: string;
  logId: string | null;
  createdAt: Date | string;
  author: { id: string; firstName: string; lastName: string; role: "TRAINER" | "CLIENT" };
}

interface NutritionLogItem {
  id: string;
  date: Date | string;
  mealType: string;
  description: string;
  quantity: string | null;
  loggedAt: Date | string;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  photoUrl: string | null;
}

interface MealsTableProps {
  clientId: string;
  logs: NutritionLogItem[];
  comments: Comment[];
  canDelete: boolean;
  canEdit: boolean;
  emptyMessage: string;
}

interface MealGroup {
  mealType: string;
  logs: NutritionLogItem[];
}

interface DayGroup {
  dateKey: string;
  date: Date;
  logs: NutritionLogItem[];
  meals: MealGroup[];
}

/** One brand tint for every meal type: the label carries the meaning, not a colour. */
const MEAL_BADGE_CLASS = "bg-brand-soft text-brand-foreground";

const MEAL_ORDER = ["BREAKFAST", "LUNCH", "DINNER", "SNACK"];

const MEAL_LABELS: Record<string, string> = {
  BREAKFAST: "Breakfast",
  LUNCH: "Lunch",
  DINNER: "Dinner",
  SNACK: "Snack",
};

function DeleteLogButton({
  logId,
  description,
  className,
}: {
  logId: string;
  description: string;
  className?: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);

  function handleDelete() {
    startTransition(async () => {
      const result = await deleteNutritionLogAction(logId);
      if (result.success) toast.success("Item deleted");
      else toast.error(result.error ?? "Failed to delete");
    });
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={() => setConfirmOpen(true)}
        disabled={isPending}
        aria-label="Delete item"
        className={cn("text-muted-foreground hover:text-destructive", className)}
      >
        {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Delete this item?"
        description={`"${description}" will be removed from this meal. This cannot be undone.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </>
  );
}

function sumField(logs: NutritionLogItem[], field: "calories" | "proteinG" | "carbsG" | "fatG"): number | null {
  const values = logs.map((l) => l[field]).filter((v): v is number => v != null);
  return values.length > 0 ? values.reduce((a, b) => a + b, 0) : null;
}

function formatGrams(value: number | null): string {
  return value != null ? `${Math.round(value)}g` : "—";
}

/**
 * Splits a day's logs into meals — every row sharing a mealType is one meal
 * (the same grouping EditMealGroupDialog/updateMealGroup edit), so a
 * breakfast logged as six ingredients renders as one meal with six items.
 */
function groupByMeal(logs: NutritionLogItem[]): MealGroup[] {
  const byType = new Map<string, NutritionLogItem[]>();
  for (const log of logs) {
    const items = byType.get(log.mealType);
    if (items) items.push(log);
    else byType.set(log.mealType, [log]);
  }
  const rank = (t: string) => (MEAL_ORDER.includes(t) ? MEAL_ORDER.indexOf(t) : MEAL_ORDER.length);
  return [...byType.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([mealType, items]) => ({ mealType, logs: items }));
}

/** Groups logs by their own UTC-anchored `date` field, newest day first, ordered by `loggedAt` within a day. */
function groupByDay(logs: NutritionLogItem[]): DayGroup[] {
  const sorted = [...logs].sort((a, b) => {
    const dateDiff = new Date(b.date).getTime() - new Date(a.date).getTime();
    if (dateDiff !== 0) return dateDiff;
    return new Date(a.loggedAt).getTime() - new Date(b.loggedAt).getTime();
  });

  const groups: DayGroup[] = [];
  for (const log of sorted) {
    const date = new Date(log.date);
    const dateKey = toDateParam(date);
    const lastGroup = groups[groups.length - 1];
    if (lastGroup?.dateKey === dateKey) {
      lastGroup.logs.push(log);
    } else {
      groups.push({ dateKey, date, logs: [log], meals: [] });
    }
  }
  for (const group of groups) group.meals = groupByMeal(group.logs);
  return groups;
}

export function MealsTable({ clientId, logs, comments, canDelete, canEdit, emptyMessage }: MealsTableProps) {
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [openMeals, setOpenMeals] = useState<Set<string>>(new Set());

  function toggleMeal(key: string) {
    setOpenMeals((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  if (logs.length === 0) {
    return (
      <div className="rounded-xl ring-1 ring-border/50">
        <EmptyState size="compact" icon={UtensilsCrossed} title={emptyMessage} />
      </div>
    );
  }

  const groups = groupByDay(logs);

  return (
    <>
    {/* Phones: one card per meal instead of a squeezed 8-column table. */}
    <div className="space-y-4 sm:hidden">
      {groups.map((group) => (
        <section key={group.dateKey} className="space-y-2">
          {groups.length > 1 && (
            <h3 className="px-1 text-caption font-semibold text-muted-foreground">{formatUtcDate(group.date)}</h3>
          )}
          <div className="divide-y divide-border overflow-hidden rounded-xl ring-1 ring-border/50">
            {group.meals.map((meal) => {
              const mealKey = `${group.dateKey}:${meal.mealType}`;
              const isOpen = openMeals.has(mealKey);
              const mealLogIds = new Set(meal.logs.map((l) => l.id));
              const mealCommentCount = comments.filter((c) => c.logId && mealLogIds.has(c.logId)).length;
              const photoUrl = meal.logs.find((l) => l.photoUrl)?.photoUrl;
              const itemNames = meal.logs.map((l) => l.description).join(", ");

              return (
                <div key={mealKey} className={cn(isOpen && "bg-muted/30")}>
                  <div className="flex items-start gap-1 p-3 pr-1.5">
                    <button
                      type="button"
                      onClick={() => toggleMeal(mealKey)}
                      aria-expanded={isOpen}
                      className="flex min-w-0 flex-1 items-start gap-2.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {photoUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={photoUrl} alt="" className="size-11 shrink-0 rounded-md object-cover" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Badge variant="secondary" className={cn("font-medium", MEAL_BADGE_CLASS)}>
                            {MEAL_LABELS[meal.mealType] ?? meal.mealType}
                          </Badge>
                          <span className="text-caption text-muted-foreground">
                            {formatTime(meal.logs[0].loggedAt)} · {pluralize(meal.logs.length, "item")}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-body">{itemNames}</p>
                        <p className="mt-1 text-caption tabular-nums text-muted-foreground">
                          <span className="font-medium text-foreground">{sumField(meal.logs, "calories") ?? "—"} kcal</span>
                          {" · "}P {formatGrams(sumField(meal.logs, "proteinG"))} · C{" "}
                          {formatGrams(sumField(meal.logs, "carbsG"))} · F {formatGrams(sumField(meal.logs, "fatG"))}
                        </p>
                      </div>
                      <ChevronRight
                        className={cn(
                          "mt-1 size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
                          isOpen && "rotate-90"
                        )}
                      />
                    </button>
                    <div className="flex shrink-0 items-center [&_[data-slot=dialog-trigger]]:inline-flex [&_[data-slot=dialog-trigger]]:size-10 [&_[data-slot=dialog-trigger]]:items-center [&_[data-slot=dialog-trigger]]:justify-center">
                      {mealCommentCount > 0 && (
                        <span className="flex items-center gap-0.5 px-1 text-caption text-primary">
                          <MessageCircle className="size-3.5" />
                          {mealCommentCount}
                        </span>
                      )}
                      {canEdit && (
                        <EditMealGroupDialog
                          clientId={clientId}
                          date={group.date}
                          mealType={meal.mealType}
                          logs={meal.logs}
                        />
                      )}
                    </div>
                  </div>

                  {isOpen && (
                    <ul className="divide-y divide-border/60 border-t border-border/60 bg-muted/20">
                      {meal.logs.map((log) => {
                        const logComments = comments.filter((c) => c.logId === log.id);
                        const isExpanded = expandedLogId === log.id;

                        return (
                          <li key={log.id}>
                            <div className="flex items-center gap-2 py-2 pr-1.5 pl-4">
                              <div className="min-w-0 flex-1">
                                <p className="text-body leading-tight break-words">{log.description}</p>
                                <p className="mt-0.5 text-caption tabular-nums text-muted-foreground">
                                  {log.quantity && <>{log.quantity} · </>}
                                  {log.calories ?? "—"} kcal · P {formatGrams(log.proteinG)} · C{" "}
                                  {formatGrams(log.carbsG)} · F {formatGrams(log.fatG)}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                                aria-label="Toggle feedback"
                                aria-expanded={isExpanded}
                                className={cn(
                                  "relative inline-flex size-10 shrink-0 items-center justify-center rounded-md hover:bg-muted",
                                  logComments.length > 0 ? "text-primary" : "text-muted-foreground"
                                )}
                              >
                                <MessageCircle className="size-4" />
                                {logComments.length > 0 && (
                                  <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-primary text-caption leading-none font-bold text-primary-foreground">
                                    {logComments.length}
                                  </span>
                                )}
                              </button>
                              {canDelete && (
                                <DeleteLogButton
                                  logId={log.id}
                                  description={log.description}
                                  className="inline-flex size-10 shrink-0 items-center justify-center p-0"
                                />
                              )}
                            </div>
                            {isExpanded && (
                              <div className="px-4 pb-3">
                                <CommentThread
                                  clientId={clientId}
                                  date={group.date}
                                  logId={log.id}
                                  comments={logComments}
                                  forceExpanded
                                />
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>

    <div className="hidden rounded-xl ring-1 ring-border/50 sm:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Meal</TableHead>
            <TableHead>Food</TableHead>
            <TableHead className="hidden sm:table-cell">Logged</TableHead>
            <TableHead className="text-right">Cal</TableHead>
            <TableHead className="hidden text-right sm:table-cell">Protein</TableHead>
            <TableHead className="hidden text-right md:table-cell">Carbs</TableHead>
            <TableHead className="hidden text-right md:table-cell">Fat</TableHead>
            <TableHead className="w-16 text-right">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map((group) => (
            <Fragment key={group.dateKey}>
              {groups.length > 1 && (
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableCell colSpan={8} className="py-1.5 text-caption font-semibold">
                    {formatUtcDate(group.date)}
                  </TableCell>
                </TableRow>
              )}
              {group.meals.map((meal) => {
                const mealKey = `${group.dateKey}:${meal.mealType}`;
                const isOpen = openMeals.has(mealKey);
                const mealLogIds = new Set(meal.logs.map((l) => l.id));
                const mealCommentCount = comments.filter((c) => c.logId && mealLogIds.has(c.logId)).length;
                const photoUrl = meal.logs.find((l) => l.photoUrl)?.photoUrl;
                const firstLoggedAt = meal.logs[0].loggedAt;
                const itemNames = meal.logs.map((l) => l.description).join(", ");

                return (
                  <Fragment key={mealKey}>
                    <TableRow
                      className={cn("cursor-pointer", isOpen && "bg-muted/30")}
                      onClick={() => toggleMeal(mealKey)}
                    >
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <ChevronRight
                            className={cn(
                              "size-3.5 shrink-0 text-muted-foreground transition-transform",
                              isOpen && "rotate-90"
                            )}
                          />
                          <Badge
                            variant="secondary"
                            className={cn("font-medium", MEAL_BADGE_CLASS)}
                          >
                            {MEAL_LABELS[meal.mealType] ?? meal.mealType}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {photoUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={photoUrl} alt="" className="size-8 shrink-0 rounded-md object-cover" />
                          )}
                          <div className="min-w-0">
                            <p className="font-medium leading-tight">
                              {pluralize(meal.logs.length, "item")}
                            </p>
                            <p className="line-clamp-1 text-caption">{itemNames}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground sm:table-cell">
                        {formatUtcDate(group.date)}, {formatTime(firstLoggedAt)}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {sumField(meal.logs, "calories") ?? "—"}
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums text-muted-foreground sm:table-cell">
                        {formatGrams(sumField(meal.logs, "proteinG"))}
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums text-muted-foreground md:table-cell">
                        {formatGrams(sumField(meal.logs, "carbsG"))}
                      </TableCell>
                      <TableCell className="hidden text-right tabular-nums text-muted-foreground md:table-cell">
                        {formatGrams(sumField(meal.logs, "fatG"))}
                      </TableCell>
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-0.5">
                          {mealCommentCount > 0 && (
                            <span className="flex items-center gap-0.5 px-1 text-caption text-primary">
                              <MessageCircle className="size-3.5" />
                              {mealCommentCount}
                            </span>
                          )}
                          {canEdit && (
                            <EditMealGroupDialog
                              clientId={clientId}
                              date={group.date}
                              mealType={meal.mealType}
                              logs={meal.logs}
                            />
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                    {isOpen &&
                      meal.logs.map((log) => {
                        const logComments = comments.filter((c) => c.logId === log.id);
                        const isExpanded = expandedLogId === log.id;

                        return (
                          <Fragment key={log.id}>
                            <TableRow className="bg-muted/20 hover:bg-muted/30">
                              <TableCell />
                              <TableCell>
                                <div className="min-w-0 pl-2">
                                  <p className="truncate text-sm leading-tight">{log.description}</p>
                                  {log.quantity && (
                                    <p className="truncate text-caption">{log.quantity}</p>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="hidden sm:table-cell" />
                              <TableCell className="text-right tabular-nums text-muted-foreground">
                                {log.calories ?? "—"}
                              </TableCell>
                              <TableCell className="hidden text-right tabular-nums text-muted-foreground sm:table-cell">
                                {formatGrams(log.proteinG)}
                              </TableCell>
                              <TableCell className="hidden text-right tabular-nums text-muted-foreground md:table-cell">
                                {formatGrams(log.carbsG)}
                              </TableCell>
                              <TableCell className="hidden text-right tabular-nums text-muted-foreground md:table-cell">
                                {formatGrams(log.fatG)}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                                    aria-label="Toggle feedback"
                                    className={cn(
                                      "relative rounded-md p-1 hover:bg-muted",
                                      logComments.length > 0 ? "text-primary" : "text-muted-foreground"
                                    )}
                                  >
                                    <MessageCircle className="size-3.5" />
                                    {logComments.length > 0 && (
                                      <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-caption leading-none font-bold text-primary-foreground">
                                        {logComments.length}
                                      </span>
                                    )}
                                  </button>
                                  {canDelete && <DeleteLogButton logId={log.id} description={log.description} />}
                                </div>
                              </TableCell>
                            </TableRow>
                            {isExpanded && (
                              <TableRow className="bg-muted/30 hover:bg-muted/30">
                                <TableCell colSpan={8} className="py-3">
                                  <CommentThread
                                    clientId={clientId}
                                    date={group.date}
                                    logId={log.id}
                                    comments={logComments}
                                    forceExpanded
                                  />
                                </TableCell>
                              </TableRow>
                            )}
                          </Fragment>
                        );
                      })}
                  </Fragment>
                );
              })}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </div>
    </>
  );
}
