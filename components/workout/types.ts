export type SetLogEntry = {
  actualReps?: number;
  actualWeight?: number;
  actualDuration?: number;
  actualDistance?: number;
  actualRPE?: number;
  /** The set is resolved — logged with work, or skipped (see `skipped`). */
  completed: boolean;
  /** The client skipped this set; it is resolved but never counts as done. */
  skipped?: boolean;
};

// blockExerciseId -> setIndex -> entry
export type SetLogCache = Record<string, Record<number, SetLogEntry>>;

/** Reasons offered when a client skips an exercise; saved on the set log's notes for the trainer. */
export const SKIP_REASONS = ["Too painful", "Too difficult", "No equipment", "Too tired", "Other"] as const;
