import { z } from "zod";

/**
 * Closed-scale assessment types and their bounds. The unit strings in
 * ASSESSMENT_TYPES ("/10", "/5", "/100") already promise a ceiling; this is
 * where it is enforced, on both the form (min/max) and the server.
 */
export const ASSESSMENT_VALUE_LIMITS: Record<string, { min: number; max: number }> = {
  pain_level: { min: 0, max: 10 },
  strength: { min: 0, max: 5 },
  functional_score: { min: 0, max: 100 },
};

/** The bounds for a type, or an open "non-negative" range for measurements. */
export function assessmentValueRange(assessmentType: string): { min: number; max: number | null } {
  const limit = ASSESSMENT_VALUE_LIMITS[assessmentType];
  return limit ? limit : { min: 0, max: null };
}

/** Why a value is out of range for its type, or null when it is acceptable. */
export function assessmentValueError(assessmentType: string, value: number): string | null {
  if (!Number.isFinite(value)) return "Enter a number";
  const { min, max } = assessmentValueRange(assessmentType);
  if (value < min) return "Value must be positive";
  if (max !== null && value > max) return `Value must be between ${min} and ${max}`;
  return null;
}

const valueWithinRange = (data: { assessmentType: string; value: number }, ctx: z.RefinementCtx) => {
  const error = assessmentValueError(data.assessmentType, data.value);
  if (error) ctx.addIssue({ code: "custom", path: ["value"], message: error });
};

export const createAssessmentSchema = z
  .object({
    clientId: z.string().min(1, "Client is required"),
    assessmentType: z.string().min(1, "Assessment type is required"),
    value: z.number().min(0, "Value must be positive"),
    unit: z.string().min(1, "Unit is required"),
    notes: z.string().max(2000).optional(),
  })
  .superRefine(valueWithinRange);

export type CreateAssessmentInput = z.infer<typeof createAssessmentSchema>;

/** Editing keeps the type and client; only the measurement and notes change. */
export const updateAssessmentSchema = z.object({
  value: z.number().min(0, "Value must be positive"),
  notes: z.string().max(2000).optional(),
});

export type UpdateAssessmentInput = z.infer<typeof updateAssessmentSchema>;
