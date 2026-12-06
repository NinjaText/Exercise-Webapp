/**
 * How a WorkoutSessionV2 status is rendered as Tailwind classes.
 *
 * Every colour here derives from lib/ui/status.ts (the single source for
 * status roles), so a status can never be blue in one widget and grey in
 * another. For inline-style colours (calendars) use `sessionStatusStyle` /
 * `SESSION_STATUS_STYLE` from lib/ui/status instead.
 */
import {
  ROLE_CLASSES,
  SESSION_STATUSES,
  statusLabel,
  statusRole,
} from "@/lib/ui/status";

const DEFAULT_STATUS = "SCHEDULED";

function build(fn: (status: string) => string): Record<string, string> {
  return Object.fromEntries(SESSION_STATUSES.map((s) => [s, fn(s)]));
}

/** Dot / swatch background for a status. */
export const SESSION_STATUS_DOT: Record<string, string> = build(
  (s) => ROLE_CLASSES[statusRole(s)].dot
);

/** Badge (background + text) classes for a status. */
export const SESSION_STATUS_BADGE: Record<string, string> = build((s) => {
  const c = ROLE_CLASSES[statusRole(s)];
  return `${c.soft} ${c.text}`;
});

/** Human-facing label for a status ("In progress"). */
export const SESSION_STATUS_LABEL: Record<string, string> = build(statusLabel);

export function getSessionStatusDot(status: string): string {
  return SESSION_STATUS_DOT[status] ?? SESSION_STATUS_DOT[DEFAULT_STATUS];
}

export function getSessionStatusBadge(status: string): string {
  return SESSION_STATUS_BADGE[status] ?? SESSION_STATUS_BADGE[DEFAULT_STATUS];
}

export function getSessionStatusLabel(status: string): string {
  return SESSION_STATUS_LABEL[status] ?? SESSION_STATUS_LABEL[DEFAULT_STATUS];
}

/**
 * The statuses worth explaining in a legend, in reading order. SKIPPED is
 * left out — it is a rare manual state and keeps the legend short.
 */
export const SESSION_STATUS_LEGEND: { status: string; label: string; dot: string }[] = [
  "SCHEDULED",
  "IN_PROGRESS",
  "COMPLETED",
  "MISSED",
].map((status) => ({
  status,
  label: SESSION_STATUS_LABEL[status],
  dot: SESSION_STATUS_DOT[status],
}));
