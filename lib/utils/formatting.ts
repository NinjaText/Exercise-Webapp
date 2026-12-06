import { statusLabel } from "@/lib/ui/status";

export function formatFeedbackRating(rating: string): string {
  const map: Record<string, string> = {
    FELT_GOOD: "Felt Good",
    MILD_DISCOMFORT: "Mild Discomfort",
    PAINFUL: "Painful",
    UNSURE_HOW_TO_PERFORM: "Unsure How to Perform",
  };
  return map[rating] || rating;
}

export function formatBodyRegion(region: string): string {
  const map: Record<string, string> = {
    LOWER_BODY: "Lower Body",
    UPPER_BODY: "Upper Body",
    CORE: "Core",
    FULL_BODY: "Full Body",
    BALANCE: "Balance",
    FLEXIBILITY: "Flexibility",
  };
  return map[region] || region;
}

export function formatDifficulty(level: string | null | undefined): string {
  if (!level) return "Not set";
  const map: Record<string, string> = {
    BEGINNER: "Beginner",
    INTERMEDIATE: "Intermediate",
    ADVANCED: "Advanced",
  };
  return map[level] || level;
}

/** Session status label, matching StatusBadge ("In progress"). */
export function formatSessionStatus(status: string): string {
  return statusLabel(status);
}

/** PlanStatus label, matching StatusBadge ("Active", "Draft"). */
export function formatProgramStatus(status: string): string {
  return statusLabel(status);
}

const BLOCK_TYPE_LABELS: Record<string, string> = {
  NORMAL: "Standard",
  WARMUP: "Warm-up",
  COOLDOWN: "Cool-down",
  SUPERSET: "Superset",
  CIRCUIT: "Circuit",
  AMRAP: "AMRAP",
  EMOM: "EMOM",
};

/** BlockType label ("Warm-up", "Superset", "AMRAP"). Also usable as a Select `items` map. */
export function formatBlockType(type: string | null | undefined): string {
  if (!type) return BLOCK_TYPE_LABELS.NORMAL;
  return BLOCK_TYPE_LABELS[type] ?? statusLabel(type);
}

export { BLOCK_TYPE_LABELS };

const EXERCISE_PHASE_LABELS: Record<string, string> = {
  WARMUP: "Warm-up",
  ACTIVATION: "Activation",
  STRENGTHENING: "Strengthening",
  MOBILITY: "Mobility",
  COOLDOWN: "Cool-down",
};

/** ExercisePhase label ("Warm-up", "Cool-down"). Also usable as a Select `items` map. */
export function formatExercisePhase(phase: string): string {
  return EXERCISE_PHASE_LABELS[phase] ?? statusLabel(phase);
}

export { EXERCISE_PHASE_LABELS };

export function formatUserRole(role: string): string {
  const map: Record<string, string> = {
    TRAINER: "Trainer",
    CLIENT: "Client",
  };
  return map[role] || role;
}

// Date helpers live in lib/utils/dates.ts (UI standard 8). Re-exported here
// so existing imports keep working; new code should import from dates.ts.
export {
  formatDate,
  formatDateTime,
  formatRelativeTime,
  formatDaysAgoLong,
} from "./dates";

export function formatAssessmentType(type: string): string {
  return type
    .replace(/_/g, " ")
    .replace(/\b\w/g, (l) => l.toUpperCase());
}

/**
 * "1 workout" / "3 workouts" (or an irregular plural when given). Counts in
 * UI copy go through this so "1 workouts" can't slip back in.
 */
export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
}
