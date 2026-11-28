import { describe, it, expect } from "vitest";
import {
  summarizeSetLogs,
  deriveExerciseLogStatus,
  isSkippedSetLog,
  prescribedSetCount,
  clampSetCount,
  MAX_SETS_PER_EXERCISE,
} from "../exercise-log-status";

const done = (setIndex: number) => ({ setIndex, actualReps: 10 });
const skip = (setIndex: number) => ({ setIndex, actualReps: 0 });

describe("isSkippedSetLog", () => {
  it("is a 0-rep log with no duration or distance", () => {
    expect(isSkippedSetLog({ actualReps: 0 })).toBe(true);
    expect(isSkippedSetLog({ actualReps: 0, actualDuration: null })).toBe(true);
  });

  it("is not a timed or distance set that happens to carry 0 reps", () => {
    expect(isSkippedSetLog({ actualReps: 0, actualDuration: 30 })).toBe(false);
    expect(isSkippedSetLog({ actualReps: 0, actualDistance: 1.5 })).toBe(false);
    expect(isSkippedSetLog({ actualReps: 8 })).toBe(false);
    expect(isSkippedSetLog({})).toBe(false);
  });
});

describe("deriveExerciseLogStatus", () => {
  it("is PENDING with no logs", () => {
    expect(deriveExerciseLogStatus(3, [])).toBe("PENDING");
  });

  it("is IN_PROGRESS while sets remain", () => {
    expect(deriveExerciseLogStatus(3, [done(0)])).toBe("IN_PROGRESS");
    expect(deriveExerciseLogStatus(3, [skip(0), done(1)])).toBe("IN_PROGRESS");
  });

  it("is COMPLETED only when every prescribed set has real work", () => {
    expect(deriveExerciseLogStatus(3, [done(0), done(1), done(2)])).toBe("COMPLETED");
    expect(deriveExerciseLogStatus(1, [done(0)])).toBe("COMPLETED");
  });

  it("is SKIPPED when every set is resolved and at least one was skipped", () => {
    expect(deriveExerciseLogStatus(3, [skip(0), skip(1), skip(2)])).toBe("SKIPPED");
    // Guided mode skips the remaining sets after the client logged a couple.
    expect(deriveExerciseLogStatus(3, [done(0), done(1), skip(2)])).toBe("SKIPPED");
  });

  it("ignores extra sets beyond the prescription", () => {
    expect(deriveExerciseLogStatus(2, [done(0), done(1), skip(2)])).toBe("COMPLETED");
    expect(deriveExerciseLogStatus(2, [done(0), done(5)])).toBe("IN_PROGRESS");
  });

  it("treats a zero-set prescription as complete once anything is logged", () => {
    expect(deriveExerciseLogStatus(0, [])).toBe("PENDING");
    expect(deriveExerciseLogStatus(0, [done(0)])).toBe("COMPLETED");
  });

  it("reports done/skipped counts", () => {
    expect(summarizeSetLogs(3, [done(0), skip(1)])).toEqual({ done: 1, skipped: 1, status: "IN_PROGRESS" });
  });
});

describe("prescribedSetCount", () => {
  it("uses the round count for circuit-style blocks", () => {
    expect(prescribedSetCount({ type: "CIRCUIT", rounds: 3 }, { sets: [{}] })).toBe(3);
    expect(prescribedSetCount({ type: "warmup", rounds: null }, { sets: [{}, {}] })).toBe(1);
  });

  it("uses the set count for normal blocks and interval runs", () => {
    expect(prescribedSetCount({ type: "NORMAL", rounds: 3 }, { sets: [{}, {}] })).toBe(2);
    expect(prescribedSetCount({ type: "CIRCUIT", rounds: 3 }, { activityType: "INTERVAL_RUN", sets: [{}, {}, {}, {}] })).toBe(4);
  });
});

describe("clampSetCount", () => {
  it("clamps to [1, MAX_SETS_PER_EXERCISE] and rejects garbage", () => {
    expect(clampSetCount(0)).toBe(1);
    expect(clampSetCount(-5)).toBe(1);
    expect(clampSetCount(NaN)).toBe(1);
    expect(clampSetCount(Infinity)).toBe(1);
    expect(clampSetCount(3.7)).toBe(3);
    expect(clampSetCount(10_000)).toBe(MAX_SETS_PER_EXERCISE);
  });
});
