import { describe, expect, it } from "vitest";
import { actionErrorMessage, callAction } from "../call-action";

describe("callAction", () => {
  it("passes a resolved result through untouched", async () => {
    const result = await callAction(async () => ({ success: true as const, data: 1 }));
    expect(result).toEqual({ success: true, data: 1 });
  });

  it("turns a thrown session-expired error into a failed result with its message", async () => {
    const result = await callAction<{ success: boolean }>(async () => {
      throw new Error("Your session has expired. Refresh the page and sign in again.");
    });
    expect(result).toEqual({
      success: false,
      error: "Your session has expired. Refresh the page and sign in again.",
    });
  });

  it("replaces Next.js's generic parse failure with a readable message", async () => {
    const result = await callAction<{ success: boolean }>(async () => {
      throw new Error("An unexpected response was received from the server.");
    });
    expect(result.success).toBe(false);
    expect((result as { error: string }).error).toMatch(/check your connection/i);
  });
});

describe("actionErrorMessage", () => {
  it("falls back for non-Error throws", () => {
    expect(actionErrorMessage("boom")).toMatch(/something went wrong/i);
    expect(actionErrorMessage(new Error(""))).toMatch(/something went wrong/i);
  });
});
