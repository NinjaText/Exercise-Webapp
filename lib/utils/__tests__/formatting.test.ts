import { describe, it, expect } from "vitest";
import { formatBlockType, formatExercisePhase, formatProgramStatus, formatSessionStatus, pluralize } from "../formatting";

describe("pluralize", () => {
  it("uses the singular for exactly one", () => {
    expect(pluralize(1, "workout")).toBe("1 workout");
    expect(pluralize(1, "metric type")).toBe("1 metric type");
  });

  it("adds an s otherwise, including zero", () => {
    expect(pluralize(0, "photo")).toBe("0 photos");
    expect(pluralize(3, "note")).toBe("3 notes");
  });

  it("takes an irregular plural and formats large counts", () => {
    expect(pluralize(2, "bonus", "bonuses")).toBe("2 bonuses");
    expect(pluralize(1200, "program")).toBe("1,200 programs");
  });
});

describe("enum label helpers", () => {
  it("formatBlockType", () => {
    expect(formatBlockType("WARMUP")).toBe("Warm-up");
    expect(formatBlockType("COOLDOWN")).toBe("Cool-down");
    expect(formatBlockType("SUPERSET")).toBe("Superset");
    expect(formatBlockType("AMRAP")).toBe("AMRAP");
    expect(formatBlockType("NORMAL")).toBe("Standard");
    expect(formatBlockType(null)).toBe("Standard");
    expect(formatBlockType("NEW_KIND")).toBe("New kind");
  });

  it("formatExercisePhase", () => {
    expect(formatExercisePhase("WARMUP")).toBe("Warm-up");
    expect(formatExercisePhase("COOLDOWN")).toBe("Cool-down");
    expect(formatExercisePhase("STRENGTHENING")).toBe("Strengthening");
  });

  it("formatSessionStatus / formatProgramStatus match StatusBadge labels", () => {
    expect(formatSessionStatus("IN_PROGRESS")).toBe("In progress");
    expect(formatSessionStatus("MISSED")).toBe("Missed");
    expect(formatProgramStatus("ACTIVE")).toBe("Active");
    expect(formatProgramStatus("DRAFT")).toBe("Draft");
  });
});
