/**
 * The AI program prompts name periodization phases by their enum spelling
 * (BASE_BUILD, GENERAL_FITNESS, EARLY_REHAB…), and the model happily echoes
 * those tokens back inside program descriptions and workout names. This turns
 * them into words wherever prose is shown or stored.
 */
const PHASE_WORDS: Record<string, string> = {
  BASE_BUILD: "Base Build",
  BUILD: "Build",
  PEAK: "Peak",
  TAPER: "Taper",
  GENERAL_FITNESS: "General Fitness",
  EARLY_REHAB: "Early Rehab",
  MID_REHAB: "Mid Rehab",
  LATE_REHAB: "Late Rehab",
  MAINTENANCE: "Maintenance",
};

// Only the underscored tokens are matched as bare words: a plain "BUILD" or
// "PEAK" in prose could be an ordinary shouted word, and "Peak week" reads
// fine either way, so those are only rewritten when they sit in the
// "<PHASE> phase/week/block" pattern the prompt teaches the model.
const UNDERSCORED = /\b(BASE_BUILD|GENERAL_FITNESS|EARLY_REHAB|MID_REHAB|LATE_REHAB)\b/g;
const BARE_WITH_NOUN = /\b(BUILD|PEAK|TAPER|MAINTENANCE)(?=\s+(?:phase|week|block|stage)s?\b)/g;

export function humanizeTrainingPhases(text: string): string;
export function humanizeTrainingPhases(text: string | undefined): string | undefined;
export function humanizeTrainingPhases(text: string | null | undefined): string | null | undefined;
export function humanizeTrainingPhases(text: string | null | undefined) {
  if (!text) return text;
  return text
    .replace(UNDERSCORED, (token) => PHASE_WORDS[token] ?? token)
    .replace(BARE_WITH_NOUN, (token) => PHASE_WORDS[token] ?? token);
}
