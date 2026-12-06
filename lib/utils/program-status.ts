/**
 * PlanStatus badge styling, shared by the trainer's program table and the
 * client's program cards so a "Paused" program looks identical on both.
 *
 * Colours derive from lib/ui/status.ts (the single status source — prefer
 * rendering `<StatusBadge status={…} />` directly in new code).
 */
import { statusBadgeClasses, statusLabel } from "@/lib/ui/status";

export interface ProgramStatusConfig {
  label: string;
  className: string;
}

const PROGRAM_STATUSES = ["ACTIVE", "DRAFT", "PAUSED", "COMPLETED", "ARCHIVED"] as const;

export const PROGRAM_STATUS_CONFIG: Record<string, ProgramStatusConfig> = Object.fromEntries(
  PROGRAM_STATUSES.map((s) => [s, { label: statusLabel(s), className: statusBadgeClasses(s) }])
);

/** Unknown values still render, humanised, in the neutral tone. */
export function getProgramStatusConfig(status: string): ProgramStatusConfig {
  return (
    PROGRAM_STATUS_CONFIG[status] ?? {
      label: statusLabel(status),
      className: statusBadgeClasses(null),
    }
  );
}
