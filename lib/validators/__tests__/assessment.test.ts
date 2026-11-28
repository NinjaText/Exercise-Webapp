import { describe, expect, it } from "vitest";
import { assessmentValueError, createAssessmentSchema } from "../assessment";

const base = { clientId: "c1", assessmentType: "pain_level", unit: "/10" };

describe("createAssessmentSchema", () => {
  it("rejects a pain level above 10", () => {
    const result = createAssessmentSchema.safeParse({ ...base, value: 15 });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(["value"]);
      expect(result.error.issues[0].message).toBe("Value must be between 0 and 10");
    }
  });

  it("accepts the ends of the pain scale", () => {
    expect(createAssessmentSchema.safeParse({ ...base, value: 0 }).success).toBe(true);
    expect(createAssessmentSchema.safeParse({ ...base, value: 10 }).success).toBe(true);
  });

  it("still rejects negative values on any type", () => {
    expect(createAssessmentSchema.safeParse({ ...base, value: -1 }).success).toBe(false);
    expect(
      createAssessmentSchema.safeParse({ ...base, assessmentType: "balance", unit: "seconds", value: -1 }).success,
    ).toBe(false);
  });

  it("leaves open measurements unbounded above", () => {
    expect(
      createAssessmentSchema.safeParse({ ...base, assessmentType: "range_of_motion", unit: "degrees", value: 180 })
        .success,
    ).toBe(true);
  });
});

describe("assessmentValueError", () => {
  it("bounds the closed scales and not the open ones", () => {
    expect(assessmentValueError("strength", 6)).toBe("Value must be between 0 and 5");
    expect(assessmentValueError("functional_score", 100)).toBeNull();
    expect(assessmentValueError("flexibility", 999)).toBeNull();
    expect(assessmentValueError("pain_level", Number.NaN)).toBe("Enter a number");
  });
});
