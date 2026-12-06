"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Sparkles, TriangleAlert, Lightbulb, CircleCheck, ChevronDown } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { dismissInsightAction } from "@/actions/dismiss-insight-action";
import { callAction } from "@/lib/utils/call-action";
import type { InsightKind } from "@/lib/constants/insights";
import {
  ACTIONS_BY_INSIGHT_KIND,
  INSIGHT_ACTION_CONFIG,
  type InsightActionKey,
} from "@/components/dashboard/ai-insight-actions";
import { pluralize } from "@/lib/utils/formatting";

/** Mirrors CoachingInsight from lib/services/dashboard-ai-insights.service.ts. */
interface CoachingInsight {
  clientId: string;
  clientName: string;
  kind: InsightKind;
  what: string;
  why: string;
  action: string;
  type: "warning" | "suggestion" | "positive";
  programId: string | null;
}

const typeStyles: Record<CoachingInsight["type"], { icon: typeof Lightbulb; className: string }> = {
  warning: { icon: TriangleAlert, className: "text-danger" },
  suggestion: { icon: Lightbulb, className: "text-warning" },
  positive: { icon: CircleCheck, className: "text-success" },
};

/** Stable local key — insights have no server id, so (client, kind) identifies one. */
function insightKey(insight: CoachingInsight): string {
  return `${insight.clientId}:${insight.kind}`;
}

const DEFAULT_VISIBLE_INSIGHTS = 3;

type LoadState = "loading" | "ready" | "error";

/**
 * Fetches the insights, resolving to null when the response is anything but
 * the expected JSON: a 401 for an expired session, a 5xx, or a redirect that
 * landed on an HTML page. Those are failures to show, not an empty list.
 */
async function fetchInsights(): Promise<CoachingInsight[] | null> {
  try {
    const res = await fetch("/api/dashboard/ai-insights");
    if (!res.ok || res.redirected) return null;
    const data: unknown = await res.json();
    const insights = (data as { insights?: unknown } | null)?.insights;
    return Array.isArray(insights) ? (insights as CoachingInsight[]) : null;
  } catch {
    return null;
  }
}

export function AiInsightsList() {
  const [insights, setInsights] = useState<CoachingInsight[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  // Bumped by "Try again"; the effect re-runs the fetch.
  const [attempt, setAttempt] = useState(0);
  const [dismissingKey, setDismissingKey] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  // Which insights are open. Each is long (observation, reasoning, next step,
  // actions), so they collapse individually to a one-line summary and the
  // trainer opens the one they intend to act on.
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const [, startTransition] = useTransition();

  useEffect(() => {
    let active = true;
    fetchInsights().then((next) => {
      if (!active) return;
      if (!next) {
        setLoadState("error");
        return;
      }
      setInsights(next);
      // Open the first one so the card never reads as an empty shell.
      if (next.length > 0) setOpenKeys(new Set([insightKey(next[0])]));
      setLoadState("ready");
    });
    return () => {
      active = false;
    };
  }, [attempt]);

  function toggleInsight(key: string) {
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function handleDismiss(insight: CoachingInsight) {
    const key = insightKey(insight);
    setDismissingKey(key);
    startTransition(async () => {
      const result = await callAction(() =>
        dismissInsightAction({
          clientId: insight.clientId,
          kind: insight.kind,
        }),
      );
      setDismissingKey(null);
      if (result.success) {
        setInsights((prev) => prev.filter((i) => insightKey(i) !== key));
      } else {
        toast.error(result.error ?? "Failed to dismiss insight");
      }
    });
  }

  if (loadState === "loading") {
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-lg bg-surface-muted motion-reduce:animate-none" />
        ))}
      </div>
    );
  }

  if (loadState === "error") {
    return (
      <EmptyState
        size="compact"
        icon={TriangleAlert}
        title="Couldn't load insights"
        description="Check your connection, or sign in again if your session expired."
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setLoadState("loading");
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </Button>
        }
      />
    );
  }

  if (insights.length === 0) {
    return (
      <EmptyState
        size="compact"
        icon={Sparkles}
        title="No insights right now"
        description="Insights appear as your clients log activity"
      />
    );
  }

  const visibleInsights = expanded ? insights : insights.slice(0, DEFAULT_VISIBLE_INSIGHTS);
  const hiddenCount = insights.length - DEFAULT_VISIBLE_INSIGHTS;

  return (
    <div className="space-y-2">
      {visibleInsights.map((insight) => {
        const style = typeStyles[insight.type] ?? typeStyles.suggestion;
        const Icon = style.icon;
        const key = insightKey(insight);
        const actionKeys = ACTIONS_BY_INSIGHT_KIND[insight.kind] ?? ["message_client", "dismiss"];

        const isOpen = openKeys.has(key);

        return (
          <div key={key} className="rounded-lg border border-border p-3">
            {/* The whole header is the toggle — collapsed, an insight is just the
                client and what happened; the reasoning and actions come on open. */}
            <button
              type="button"
              onClick={() => toggleInsight(key)}
              aria-expanded={isOpen}
              className="flex w-full items-start gap-2.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon className={`mt-0.5 size-4 shrink-0 ${style.className}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-label text-foreground">{insight.clientName}</span>
                <span
                  className={`mt-0.5 block text-caption text-foreground ${
                    isOpen ? "" : "line-clamp-2"
                  }`}
                >
                  {insight.what}
                </span>
              </span>
              <ChevronDown
                className={`mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform ${
                  isOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {isOpen && (
              <>
                <div className="mt-1 pl-6.5">
                  <p className="text-caption">{insight.why}</p>
                  <p className="mt-1 text-xs font-medium text-foreground">
                    Next: <span className="font-normal">{insight.action}</span>
                  </p>
                </div>
                <div className="mt-3 flex flex-wrap gap-2 pl-6.5">
                  {actionKeys.map((actionKey: InsightActionKey) => {
                    const config = INSIGHT_ACTION_CONFIG[actionKey];

                    if (actionKey === "dismiss") {
                      return (
                        <Button
                          key={actionKey}
                          variant="ghost"
                          size="sm"
                          className="text-muted-foreground"
                          disabled={dismissingKey === key}
                          onClick={() => handleDismiss(insight)}
                        >
                          {config.label}
                        </Button>
                      );
                    }

                    const href = config.href?.({
                      clientId: insight.clientId,
                      programId: insight.programId,
                    });
                    if (!href) return null;

                    return (
                      <Button key={actionKey} variant="outline" size="sm" asChild>
                        <Link href={href}>{config.label}</Link>
                      </Button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        );
      })}
      {(hiddenCount > 0 || expanded) && (
        <Button
          variant="ghost"
          size="sm"
          className="w-full text-muted-foreground hover:text-foreground"
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded
            ? "Show fewer insights"
            : `View ${pluralize(hiddenCount, "more insight", "more insights")}`}
        </Button>
      )}
    </div>
  );
}
