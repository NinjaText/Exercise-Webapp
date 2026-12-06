/**
 * Single source of truth for mapping domain status strings to visual roles.
 * Every badge, dot, and stat color in the app derives from this file.
 * Spec: docs/superpowers/specs/2026-09-18-ui-design-system-overhaul-design.md §3.1
 */

export const STATUS_ROLES = [
  "info",
  "success",
  "warning",
  "danger",
  "neutral",
  "brand",
] as const;

export type StatusRole = (typeof STATUS_ROLES)[number];

const ROLE_BY_STATUS: Record<string, StatusRole> = {
  // Sessions / calendar day states. Scheduled = bronze, Completed = success,
  // Missed = danger, Skipped/Cancelled = muted (UI standard 5, 2026-12-04).
  SCHEDULED: "brand",
  IN_PROGRESS: "warning",
  COMPLETED: "success",
  MISSED: "danger",
  SKIPPED: "neutral",
  CANCELLED: "neutral",
  ABANDONED: "danger",

  // Plan / program lifecycle (PlanStatus + derived assigned-program states)
  DRAFT: "neutral",
  ACTIVE: "success",
  PAUSED: "warning",
  ARCHIVED: "neutral",
  ON_HOLD: "warning",
  STARTING_SOON: "info",

  // Subscription (SubStatus)
  TRIALING: "warning",
  PAST_DUE: "warning",
  CANCELED: "danger",
  UNPAID: "danger",

  // Client progress buckets (dashboard-insights.service)
  ON_TRACK: "success",
  AT_RISK: "warning",
  OFF_TRACK: "danger",

  // Schedule variance (adherence page)
  ON_TIME: "success",
  EARLY: "info",
  LATE: "warning",
  DELAYED: "warning",

  // Program type and flags
  RESOURCE: "neutral",
  TEMPLATE: "neutral",
  INACTIVE: "neutral",
  AI_GENERATED: "brand",
  INSIGHT: "brand",

  // Priority (todays-priorities-card)
  HIGH: "danger",
  MEDIUM: "warning",
  LOW: "success",

  // Users / visibility / invitations
  TRAINER: "brand",
  CLIENT: "info",
  SUPER_ADMIN: "brand",
  PUBLIC: "success",
  PRIVATE: "neutral",
  PENDING: "warning",
  ACCEPTED: "success",
  REVOKED: "neutral",
  EXPIRED: "neutral",
  ONBOARDING: "info",
};

/**
 * Exercise difficulty -> visual role. Lives here rather than in
 * components/exercises/exercise-card.tsx because that is a "use client"
 * module, and a server component importing this map from it would receive a
 * client reference instead of the object (every lookup then falls back to
 * "neutral").
 */
export const DIFFICULTY_ROLE: Record<string, StatusRole> = {
  BEGINNER: "success",
  INTERMEDIATE: "warning",
  ADVANCED: "danger",
};

/**
 * Coaching add-on status -> trainer-facing badge. Kept separate from
 * ROLE_BY_STATUS because ACTIVE / PAST_DUE / ACCEPTED already mean other
 * things there (plans, subscriptions, invitations).
 */
export const COACHING_BADGE: Record<string, { label: string; role: StatusRole }> = {
  REQUESTED: { label: "Coaching requested", role: "warning" },
  ACCEPTED: { label: "Awaiting payment", role: "info" },
  ACTIVE: { label: "Coaching", role: "success" },
  PAST_DUE: { label: "Coaching paused", role: "danger" },
};

/** "onTrack" | "on track" | "on-track" -> "ON_TRACK" */
export function normalizeStatus(status: string): string {
  return status
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[\s-]+/g, "_")
    .toUpperCase();
}

export function statusRole(status: string | null | undefined): StatusRole {
  if (!status) return "neutral";
  return ROLE_BY_STATUS[normalizeStatus(status)] ?? "neutral";
}

/** "IN_PROGRESS" -> "In progress" */
export function statusLabel(status: string): string {
  const words = normalizeStatus(status).toLowerCase().split("_");
  return words
    .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

export const ROLE_CLASSES: Record<
  StatusRole,
  { soft: string; text: string; dot: string; border: string }
> = {
  info: { soft: "bg-info-soft", text: "text-info-foreground", dot: "bg-info", border: "border-info-border" },
  success: { soft: "bg-success-soft", text: "text-success-foreground", dot: "bg-success", border: "border-success-border" },
  warning: { soft: "bg-warning-soft", text: "text-warning-foreground", dot: "bg-warning", border: "border-warning-border" },
  danger: { soft: "bg-danger-soft", text: "text-danger-foreground", dot: "bg-danger", border: "border-danger-border" },
  neutral: { soft: "bg-neutral-soft", text: "text-neutral-foreground", dot: "bg-neutral", border: "border-neutral-border" },
  brand: { soft: "bg-brand-soft", text: "text-brand-foreground", dot: "bg-brand", border: "border-brand-border" },
};

/**
 * CSS custom property per role, for places that need a raw colour value
 * (inline `style`, SVG fills, react-big-calendar event styles) instead of a
 * Tailwind class. Theme tokens only — never hex.
 */
export const ROLE_CSS_VAR: Record<StatusRole, string> = {
  info: "var(--info)",
  success: "var(--success)",
  warning: "var(--warning)",
  danger: "var(--danger)",
  neutral: "var(--neutral)",
  brand: "var(--brand)",
};

/** Soft-tinted badge classes (background + text + border) for a status. */
export function statusBadgeClasses(status: string | null | undefined): string {
  const c = ROLE_CLASSES[statusRole(status)];
  return `${c.soft} ${c.text} ${c.border}`;
}

/** Tailwind dot class (bg-*) for a status. */
export function statusDotClass(status: string | null | undefined): string {
  return ROLE_CLASSES[statusRole(status)].dot;
}

/** CSS colour value (`var(--…)`) for a status, for inline styles. */
export function statusDotColor(status: string | null | undefined): string {
  return ROLE_CSS_VAR[statusRole(status)];
}

// ---------------------------------------------------------------------------
// Sessions (WorkoutSessionV2.status)
// ---------------------------------------------------------------------------

/** Session statuses in legend/reading order. */
export const SESSION_STATUSES = [
  "SCHEDULED",
  "IN_PROGRESS",
  "COMPLETED",
  "MISSED",
  "SKIPPED",
] as const;

/**
 * `{ dot, label }` per session status, where `dot` is a CSS colour
 * (`var(--brand)` …) usable in `style={{ backgroundColor }}`. Replaces the
 * hex maps the calendars used to define locally.
 */
export const SESSION_STATUS_STYLE: Record<string, { dot: string; label: string }> =
  Object.fromEntries(
    SESSION_STATUSES.map((s) => [s, { dot: statusDotColor(s), label: statusLabel(s) }])
  );

/** Dot colour + label for a session status; unknown values render as Scheduled. */
export function sessionStatusStyle(status: string | null | undefined): { dot: string; label: string } {
  return (status && SESSION_STATUS_STYLE[status]) || SESSION_STATUS_STYLE.SCHEDULED;
}
