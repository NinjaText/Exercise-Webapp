import { describe, it, expect } from "vitest";
import { newOrgId } from "../org-id";

describe("newOrgId", () => {
  it("matches org_ + 27 base62", () => {
    expect(newOrgId()).toMatch(/^org_[0-9A-Za-z]{27}$/);
  });

  it("is unique across 1000 calls", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newOrgId()));
    expect(ids.size).toBe(1000);
  });
});
