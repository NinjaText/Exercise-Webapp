import { describe, it, expect } from "vitest";
import { pluralize } from "../formatting";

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
