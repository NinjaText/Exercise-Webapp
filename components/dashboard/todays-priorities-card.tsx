"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { ListChecks, CircleCheck, X } from "lucide-react";
import { SectionCard } from "@/components/shared/section-card";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { ROLE_CLASSES, statusRole } from "@/lib/ui/status";
import { cn } from "@/lib/utils";
import { dismissPrioritiesAction, restorePrioritiesAction } from "@/actions/dismiss-insight-action";
import { callAction } from "@/lib/utils/call-action";
import type { AlertKind, AlertSeverity, PriorityAlert } from "@/lib/services/dashboard-insights.service";

const severityLabel: Record<AlertSeverity, string> = {
  high: "High Priority",
  medium: "Medium Priority",
  low: "On Track",
};

/** High → Medium → Low. Also the order the "expand all" affordance reveals groups in. */
const SEVERITY_ORDER: AlertSeverity[] = ["high", "medium", "low"];

type ActionKey = "view_client" | "message" | "create_next_program";

const ACTIONS_BY_KIND: Record<AlertKind, ActionKey[]> = {
  pain_feedback: ["view_client", "message"],
  no_sessions_started: ["view_client", "message"],
  inactive: ["view_client", "message"],
  discomfort: ["view_client", "message"],
  low_completion: ["view_client", "message"],
  delayed_pattern: ["view_client", "message"],
  program_ending: ["view_client", "create_next_program"],
  fully_completed: ["view_client"],
};

const ACTION_CONFIG: Record<ActionKey, { label: string; href: (alert: PriorityAlert) => string }> = {
  view_client: { label: "View client", href: (alert) => `/clients/${alert.clientId}` },
  message: { label: "Message", href: (alert) => `/messages/${alert.clientId}` },
  create_next_program: {
    label: "Create next program",
    href: (alert) => `/programs/generate?clientId=${alert.clientId}`,
  },
};

interface TodaysPrioritiesCardProps {
  priorities: PriorityAlert[];
  /**
   * Bumped by the dashboard wrapper (e.g. when arriving at `?focus=priorities`)
   * to force every severity group open. A counter rather than a boolean so
   * repeated triggers still re-expand after the trainer has collapsed a group.
   */
  expandSignal?: number;
}

const alertKey = (alert: PriorityAlert) => `${alert.clientId}:${alert.kind}`;

export function TodaysPrioritiesCard({ priorities: allPriorities, expandSignal = 0 }: TodaysPrioritiesCardProps) {
  const router = useRouter();
  const [isClearing, startClearing] = useTransition();
  // Hidden optimistically on click; the server refresh then drops them for good
  // (or they reappear with an error toast if the save failed).
  const [clearedKeys, setClearedKeys] = useState<Set<string>>(() => new Set());
  const priorities = useMemo(
    () => allPriorities.filter((alert) => !clearedKeys.has(alertKey(alert))),
    [allPriorities, clearedKeys]
  );

  function unhide(keys: string[]) {
    setClearedKeys((prev) => {
      const next = new Set(prev);
      keys.forEach((key) => next.delete(key));
      return next;
    });
  }

  function clearAlerts(alerts: PriorityAlert[]) {
    const keys = alerts.map(alertKey);
    const items = alerts.map(({ clientId, kind }) => ({ clientId, kind }));
    setClearedKeys((prev) => new Set([...prev, ...keys]));
    startClearing(async () => {
      const result = await callAction(() => dismissPrioritiesAction(items));
      if (result.success) {
        router.refresh();
        // Clearing is one click, so it gets one click back.
        toast.success(alerts.length === 1 ? "Priority cleared" : `${alerts.length} priorities cleared`, {
          action: {
            label: "Undo",
            onClick: () => {
              startClearing(async () => {
                const restored = await callAction(() => restorePrioritiesAction(items));
                if (restored.success) {
                  unhide(keys);
                  router.refresh();
                } else {
                  toast.error(restored.error);
                }
              });
            },
          },
        });
      } else {
        unhide(keys);
        toast.error(result.error);
      }
    });
  }

  const groups = useMemo(
    () =>
      SEVERITY_ORDER.map((severity) => ({
        severity,
        alerts: priorities.filter((alert) => alert.severity === severity),
      })).filter((group) => group.alerts.length > 0),
    [priorities]
  );

  // Controlled so an external "expand all" can force every group open. Starts
  // fully collapsed, matching the card's original uncontrolled behaviour.
  const [openGroups, setOpenGroups] = useState<AlertSeverity[]>([]);
  const [handledSignal, setHandledSignal] = useState(expandSignal);

  // Adjusting state during render (rather than in an effect) is React's
  // recommended way to react to a changed prop: it re-renders before the
  // browser paints, so the groups never flash closed on arrival.
  if (expandSignal !== handledSignal) {
    setHandledSignal(expandSignal);
    if (expandSignal > 0) {
      setOpenGroups(groups.map((group) => group.severity));
    }
  }

  return (
    <SectionCard
      title="Today's Priorities"
      icon={ListChecks}
      count={priorities.length}
      description={
        priorities.length > 0 ? "Clear an item once handled — it returns only if something new happens" : undefined
      }
      action={
        priorities.length > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            onClick={() => clearAlerts(priorities)}
            disabled={isClearing}
          >
            Clear all
          </Button>
        ) : undefined
      }
      className="h-full"
    >
      {priorities.length === 0 ? (
        <EmptyState
          size="compact"
          icon={CircleCheck}
          title="You're all caught up"
          description="No clients need attention right now"
        />
      ) : (
        <Accordion
          multiple
          value={openGroups}
          onValueChange={(value) => setOpenGroups(value as AlertSeverity[])}
        >
          {groups.map(({ severity, alerts }) => (
            <AccordionItem key={severity} value={severity}>
              <AccordionTrigger>
                <span className="flex items-center gap-2">
                  <StatusBadge status={severity} label={severityLabel[severity]} size="sm" />
                  <span className="text-caption font-medium tabular-nums">{alerts.length}</span>
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <div className="space-y-2">
                  {alerts.map((alert, i) => (
                    <div
                      key={`${alertKey(alert)}-${i}`}
                      className="rounded-lg border border-border bg-surface-muted/50 p-3"
                    >
                      <div className="flex items-start gap-3">
                        <span
                          className={cn(
                            "mt-1.5 size-2 shrink-0 rounded-full",
                            ROLE_CLASSES[statusRole(alert.severity)].dot
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-label text-foreground">{alert.clientName}</p>
                          <p className="mt-0.5 text-body text-muted-foreground">{alert.message}</p>
                          <p className="mt-0.5 text-caption">{alert.reason}</p>
                          {/* Clear lives with the other actions, not in the top-right
                              corner: there it landed exactly where the next group's
                              chevron had been before this group expanded, so the
                              second click of "expand" dismissed an item instead. */}
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            {ACTIONS_BY_KIND[alert.kind].map((actionKey) => {
                              const action = ACTION_CONFIG[actionKey];
                              return (
                                <Button
                                  key={actionKey}
                                  variant="outline"
                                  size="sm"
                                  asChild
                                >
                                  <Link href={action.href(alert)}>{action.label}</Link>
                                </Button>
                              );
                            })}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-muted-foreground"
                              aria-label={`Clear: ${alert.message}`}
                              onClick={() => clearAlerts([alert])}
                            >
                              <X />
                              Clear
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      )}
    </SectionCard>
  );
}
