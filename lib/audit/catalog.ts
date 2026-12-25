/**
 * Single source of truth for audit log actions: the stored action string, its
 * human label, the category it's filed under and the badge tone it renders
 * with. Deliberately free of server imports so both the audit service and the
 * client-side filter/table components can use it.
 */
import type { StatusRole } from "@/lib/ui/status";
import { ASSESSMENT_TYPES } from "@/lib/utils/constants";

export const AUDIT_CATEGORIES = {
  ACCESS: "Account & access",
  USERS: "Users & invitations",
  WORKOUTS: "Workouts",
  PROGRAMS: "Programs",
  EXERCISES: "Exercises",
  CLINICAL: "Clinical & profiles",
  ENGAGEMENT: "Check-ins & feedback",
  HEALTH: "Nutrition & progress",
  ORGANIZATION: "Organization & branding",
  PAYMENTS: "Payments",
} as const;

export type AuditCategory = keyof typeof AUDIT_CATEGORIES;

interface AuditActionMeta {
  label: string;
  category: AuditCategory;
  tone: StatusRole;
}

/** Keyed by the action string written to AuditLog.action. */
export const AUDIT_ACTION_CATALOG = {
  LOGIN: { label: "Signed in", category: "ACCESS", tone: "neutral" },
  LOGOUT: { label: "Signed out", category: "ACCESS", tone: "neutral" },
  // Logged on the first activity after a gap (lib/activity/last-active.ts):
  // users stay signed in for days, so LOGIN alone misses most visits.
  APP_OPENED: { label: "Opened the app", category: "ACCESS", tone: "neutral" },
  ONBOARDING_COMPLETED: { label: "Completed onboarding", category: "ACCESS", tone: "success" },

  USER_INVITED: { label: "Invited user", category: "USERS", tone: "success" },
  USER_INVITE_REVOKED: { label: "Revoked invitation", category: "USERS", tone: "danger" },
  USER_INVITE_ACCEPTED: { label: "Accepted invitation", category: "USERS", tone: "success" },
  USER_DEACTIVATED: { label: "Deactivated user", category: "USERS", tone: "danger" },
  USER_REACTIVATED: { label: "Reactivated user", category: "USERS", tone: "success" },
  USER_FREE_ACCESS_GRANTED: { label: "Gave free access", category: "USERS", tone: "info" },
  USER_FREE_ACCESS_REVOKED: { label: "Removed free access", category: "USERS", tone: "warning" },
  USER_DELETED: { label: "Deleted user", category: "USERS", tone: "danger" },

  WORKOUT_STARTED: { label: "Started workout", category: "WORKOUTS", tone: "info" },
  WORKOUT_COMPLETED: { label: "Completed workout", category: "WORKOUTS", tone: "success" },

  PROGRAM_CREATED: { label: "Created program", category: "PROGRAMS", tone: "success" },
  PROGRAM_AI_GENERATED: { label: "Generated program with AI", category: "PROGRAMS", tone: "info" },
  PROGRAM_UPDATED: { label: "Updated program", category: "PROGRAMS", tone: "info" },
  PROGRAM_DUPLICATED: { label: "Duplicated program", category: "PROGRAMS", tone: "info" },
  PROGRAM_ASSIGNED: { label: "Assigned program to client", category: "PROGRAMS", tone: "success" },
  // deleteProgramAction archives (status ARCHIVED); the row is only removed by PROGRAM_HARD_DELETED.
  PROGRAM_DELETED: { label: "Archived program", category: "PROGRAMS", tone: "warning" },
  PROGRAM_RESTORED: { label: "Restored program from archive", category: "PROGRAMS", tone: "success" },
  PROGRAM_HARD_DELETED: { label: "Permanently deleted program", category: "PROGRAMS", tone: "danger" },
  PROGRAM_UNPUBLISHED: { label: "Unpublished program", category: "PROGRAMS", tone: "warning" },
  PROGRAM_SHARED_TO_UNIVERSAL: { label: "Shared program to Universal", category: "PROGRAMS", tone: "success" },
  GLOBAL_PROGRAM_CREATED: { label: "Created global program", category: "PROGRAMS", tone: "success" },
  GLOBAL_PROGRAM_AI_GENERATED: { label: "Generated global program with AI", category: "PROGRAMS", tone: "info" },
  GLOBAL_PROGRAM_UPDATED: { label: "Updated global program", category: "PROGRAMS", tone: "info" },
  GLOBAL_PROGRAM_DELETED: { label: "Archived global program", category: "PROGRAMS", tone: "warning" },

  EXERCISE_CREATED: { label: "Created exercise(s)", category: "EXERCISES", tone: "success" },
  EXERCISE_UPDATED: { label: "Updated exercise", category: "EXERCISES", tone: "info" },
  EXERCISE_DELETED: { label: "Deleted exercise", category: "EXERCISES", tone: "danger" },

  CLINICAL_NOTE_CREATED: { label: "Created clinical note", category: "CLINICAL", tone: "success" },
  CLINICAL_NOTE_UPDATED: { label: "Updated clinical note", category: "CLINICAL", tone: "info" },
  CLINICAL_NOTE_DELETED: { label: "Deleted clinical note", category: "CLINICAL", tone: "danger" },
  CLIENT_PROFILE_UPDATED: { label: "Updated client profile", category: "CLINICAL", tone: "info" },
  EQUIPMENT_PROFILE_CREATED: { label: "Saved equipment profile", category: "CLINICAL", tone: "success" },
  EQUIPMENT_PROFILE_UPDATED: { label: "Updated equipment profile", category: "CLINICAL", tone: "info" },
  EQUIPMENT_PROFILE_DELETED: { label: "Deleted equipment profile", category: "CLINICAL", tone: "danger" },
  CLIENT_EQUIPMENT_UPDATED: { label: "Updated own equipment", category: "CLINICAL", tone: "info" },
  ASSESSMENT_RECORDED: { label: "Recorded assessment", category: "CLINICAL", tone: "success" },

  CHECK_IN_TEMPLATE_CREATED: { label: "Created check-in template", category: "ENGAGEMENT", tone: "success" },
  CHECK_IN_ASSIGNED: { label: "Assigned check-in", category: "ENGAGEMENT", tone: "success" },
  CHECK_IN_SUBMITTED: { label: "Submitted check-in", category: "ENGAGEMENT", tone: "success" },
  CHECK_IN_REVIEWED: { label: "Reviewed check-in", category: "ENGAGEMENT", tone: "info" },
  FEEDBACK_SUBMITTED: { label: "Submitted exercise feedback", category: "ENGAGEMENT", tone: "info" },
  FEEDBACK_RESPONDED: { label: "Replied to feedback", category: "ENGAGEMENT", tone: "info" },
  COACHING_REQUESTED: { label: "Requested coaching", category: "ENGAGEMENT", tone: "info" },
  COACHING_ACCEPTED: { label: "Accepted coaching request", category: "ENGAGEMENT", tone: "success" },
  COACHING_DECLINED: { label: "Declined coaching request", category: "ENGAGEMENT", tone: "warning" },
  COACHING_WITHDRAWN: { label: "Withdrew coaching", category: "ENGAGEMENT", tone: "warning" },
  COACHING_ENDED: { label: "Ended coaching", category: "ENGAGEMENT", tone: "danger" },
  REFLECTION_SCHEDULED: { label: "Scheduled reflection(s)", category: "ENGAGEMENT", tone: "success" },
  REFLECTION_UPDATED: { label: "Updated reflection", category: "ENGAGEMENT", tone: "info" },
  REFLECTION_DELETED: { label: "Deleted reflection", category: "ENGAGEMENT", tone: "danger" },
  REFLECTION_SHARED: { label: "Shared reflection with trainer", category: "ENGAGEMENT", tone: "info" },
  WORKOUT_FEEDBACK_SUBMITTED: { label: "Rated follow-along workout", category: "ENGAGEMENT", tone: "info" },
  HABIT_CREATED: { label: "Created habit", category: "ENGAGEMENT", tone: "success" },
  HABIT_DELETED: { label: "Deleted habit", category: "ENGAGEMENT", tone: "danger" },

  NUTRITION_TARGET_UPDATED: { label: "Updated nutrition targets", category: "HEALTH", tone: "info" },
  MEAL_LOGGED: { label: "Logged meal", category: "HEALTH", tone: "info" },
  MEAL_DELETED: { label: "Deleted meal", category: "HEALTH", tone: "danger" },
  PROGRESS_PHOTO_ADDED: { label: "Added progress photo", category: "HEALTH", tone: "info" },
  PROGRESS_PHOTO_DELETED: { label: "Deleted progress photo", category: "HEALTH", tone: "danger" },
  BODY_METRIC_RECORDED: { label: "Recorded body metric", category: "HEALTH", tone: "info" },

  CLINIC_SETTINGS_UPDATED: { label: "Updated clinic settings", category: "ORGANIZATION", tone: "info" },
  BRANDING_UPDATED: { label: "Updated branding", category: "ORGANIZATION", tone: "info" },
  BRANDING_RESET: { label: "Reset branding to defaults", category: "ORGANIZATION", tone: "warning" },
  CLUB_CREATED: { label: "Created club", category: "ORGANIZATION", tone: "success" },
  CLUB_UPDATED: { label: "Updated club", category: "ORGANIZATION", tone: "info" },
  AI_ALLOWANCE_TIER_SET: { label: "Set AI allowance for plan", category: "PAYMENTS", tone: "info" },
  AI_ALLOWANCE_OVERRIDE_SET: { label: "Set trainer AI allowance", category: "PAYMENTS", tone: "info" },
  AI_ALLOWANCE_BONUS_GRANTED: { label: "Granted bonus AI tokens", category: "PAYMENTS", tone: "success" },
  CLUB_SESSION_STARTED: { label: "Entered club as house coach", category: "ACCESS", tone: "warning" },
  CLUB_SESSION_ENDED: { label: "Exited club", category: "ACCESS", tone: "neutral" },
  // Historical: the invited club trainer was replaced by the house coach; kept so old log rows still render.
  CLUB_TRAINER_INVITED: { label: "Invited club trainer", category: "USERS", tone: "info" },
  CLUB_TRAINER_REMOVED: { label: "Removed club trainer", category: "USERS", tone: "warning" },
  CLUB_TRAINER_ONBOARDED: { label: "Club trainer completed onboarding", category: "USERS", tone: "success" },
  ORG_TYPE_CHANGED: { label: "Changed org type", category: "ORGANIZATION", tone: "warning" },
  MEMBER_TRIAL_EXTENDED: { label: "Extended member trial", category: "USERS", tone: "info" },

  PAYMENT_ACCOUNT_CONNECTED: { label: "Connected Stripe account", category: "PAYMENTS", tone: "success" },
  PAYMENT_ACCOUNT_DISCONNECTED: { label: "Disconnected Stripe account", category: "PAYMENTS", tone: "warning" },
  OFFER_CREATED: { label: "Created paid offer", category: "PAYMENTS", tone: "success" },
  OFFER_UPDATED: { label: "Updated paid offer", category: "PAYMENTS", tone: "info" },
  OFFER_ARCHIVED: { label: "Archived paid offer", category: "PAYMENTS", tone: "warning" },
  OFFER_CHECKOUT_STARTED: { label: "Started checkout", category: "PAYMENTS", tone: "info" },
  OFFER_SUBSCRIPTION_CANCELED: { label: "Canceled coaching subscription", category: "PAYMENTS", tone: "warning" },
  OFFER_SUBSCRIPTION_RESUMED: { label: "Resumed coaching subscription", category: "PAYMENTS", tone: "success" },

  CONTRACTOR_CREATED: { label: "Added referral contractor", category: "PAYMENTS", tone: "success" },
  CONTRACTOR_UPDATED: { label: "Updated referral contractor", category: "PAYMENTS", tone: "info" },
  CONTRACTOR_DELETED: { label: "Deleted referral contractor", category: "PAYMENTS", tone: "danger" },
  COMMISSION_PLAN_CREATED: { label: "Created commission plan", category: "PAYMENTS", tone: "success" },
  COMMISSION_PLAN_UPDATED: { label: "Updated commission plan", category: "PAYMENTS", tone: "info" },
  COMMISSION_PLAN_ARCHIVED: { label: "Archived commission plan", category: "PAYMENTS", tone: "warning" },
  COMMISSION_ADJUSTED: { label: "Added commission adjustment", category: "PAYMENTS", tone: "info" },
  COMMISSION_VOIDED: { label: "Voided commission", category: "PAYMENTS", tone: "warning" },
  PAYOUT_RECORDED: { label: "Recorded contractor payout", category: "PAYMENTS", tone: "success" },
  PAYOUT_REVERSED: { label: "Reversed contractor payout", category: "PAYMENTS", tone: "warning" },
} as const satisfies Record<string, AuditActionMeta>;

export type AuditAction = keyof typeof AUDIT_ACTION_CATALOG;

export const AUDIT_ACTIONS = Object.fromEntries(
  Object.keys(AUDIT_ACTION_CATALOG).map((k) => [k, k])
) as { [K in AuditAction]: K };

/** Falls back gracefully for action strings written before they were catalogued. */
export function auditActionMeta(action: string): AuditActionMeta {
  const known = (AUDIT_ACTION_CATALOG as Record<string, AuditActionMeta>)[action];
  if (known) return known;
  const label = action.toLowerCase().replace(/_/g, " ");
  return { label: label.charAt(0).toUpperCase() + label.slice(1), category: "ACCESS", tone: "neutral" };
}

export function actionsInCategory(category: AuditCategory): AuditAction[] {
  return (Object.keys(AUDIT_ACTION_CATALOG) as AuditAction[]).filter(
    (a) => AUDIT_ACTION_CATALOG[a].category === category
  );
}

export const AUDIT_ACTOR_TYPES = {
  CLIENT: "Client",
  TRAINER: "Trainer",
  SUPER_ADMIN: "Admin",
  SYSTEM: "System",
} as const;

export type AuditActorTypeKey = keyof typeof AUDIT_ACTOR_TYPES;

export const AUDIT_ACTOR_TONE: Record<AuditActorTypeKey, StatusRole> = {
  CLIENT: "info",
  TRAINER: "brand",
  SUPER_ADMIN: "warning",
  SYSTEM: "neutral",
};

export const AUDIT_DATE_RANGES = {
  "24h": { label: "Last 24 hours", ms: 24 * 60 * 60 * 1000 },
  "7d": { label: "Last 7 days", ms: 7 * 24 * 60 * 60 * 1000 },
  "30d": { label: "Last 30 days", ms: 30 * 24 * 60 * 60 * 1000 },
  "90d": { label: "Last 90 days", ms: 90 * 24 * 60 * 60 * 1000 },
} as const;

export type AuditDateRange = keyof typeof AUDIT_DATE_RANGES;

/**
 * Filter state shared by the admin and clinic audit log pages. Parsed once
 * from the URL on the server, and rebuilt into a URL by the filter bar.
 */
export interface AuditLogFilterState {
  q?: string;
  role?: AuditActorTypeKey;
  category?: AuditCategory;
  action?: string;
  org?: string;
  actor?: string;
  range?: AuditDateRange;
  page: number;
}

type RawParams = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

export function parseAuditFilters(params: RawParams): AuditLogFilterState {
  const role = one(params.role);
  const category = one(params.category);
  const range = one(params.range);
  const actor = one(params.actor);
  const page = parseInt(one(params.page) ?? "1", 10);
  return {
    q: one(params.q)?.slice(0, 100),
    role: role && role in AUDIT_ACTOR_TYPES ? (role as AuditActorTypeKey) : undefined,
    category: category && category in AUDIT_CATEGORIES ? (category as AuditCategory) : undefined,
    action: one(params.action),
    org: one(params.org),
    // actorId is a Mongo ObjectId — reject anything else so Prisma never throws on it.
    actor: actor && /^[a-f0-9]{24}$/i.test(actor) ? actor : undefined,
    range: range && range in AUDIT_DATE_RANGES ? (range as AuditDateRange) : undefined,
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

/** Serializes filter state back into a query string (page omitted when 1). */
export function auditFiltersToQuery(state: Partial<AuditLogFilterState>): string {
  const params = new URLSearchParams();
  for (const key of ["q", "role", "category", "action", "org", "actor", "range"] as const) {
    const value = state[key];
    if (value) params.set(key, value);
  }
  if (state.page && state.page > 1) params.set("page", String(state.page));
  return params.toString();
}

/** "WorkoutSession" → "Workout session" */
export function humanizeType(type: string) {
  const spaced = type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const ENUM_TARGET_LABELS: Record<string, Record<string, string>> = {
  Assessment: Object.fromEntries(ASSESSMENT_TYPES.map((t) => [t.value, t.label])),
  NutritionLog: { BREAKFAST: "Breakfast", LUNCH: "Lunch", DINNER: "Dinner", SNACK: "Snack" },
};

/**
 * Display text for a stored targetLabel. Older rows stored the raw enum for
 * assessments and meals ("pain_level", "LUNCH"); new rows store the label.
 */
export function auditTargetLabel(targetType: string | null, targetLabel: string): string;
export function auditTargetLabel(targetType: string | null, targetLabel: string | null): string | null;
export function auditTargetLabel(targetType: string | null, targetLabel: string | null): string | null {
  if (!targetLabel || !targetType) return targetLabel;
  return ENUM_TARGET_LABELS[targetType]?.[targetLabel] ?? targetLabel;
}
