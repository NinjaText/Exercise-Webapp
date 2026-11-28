import { describe, expect, it } from "vitest";
import { escapeRegExp } from "@/lib/utils/regex";

describe("escapeRegExp", () => {
  it("leaves plain text alone", () => {
    expect(escapeRegExp("Follow Along")).toBe("Follow Along");
  });

  it("escapes metacharacters so they match literally", () => {
    const pattern = new RegExp(escapeRegExp("Follow-Along (Copy) 1.5x [beta]"));
    expect(pattern.test("Follow-Along (Copy) 1.5x [beta]")).toBe(true);
    expect(new RegExp(escapeRegExp("(Copy)")).test("Copy")).toBe(false);
    expect(new RegExp(escapeRegExp("a.c")).test("abc")).toBe(false);
  });
});
