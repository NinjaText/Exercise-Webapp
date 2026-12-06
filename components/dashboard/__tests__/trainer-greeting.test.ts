import { describe, it, expect, vi } from "vitest";
vi.mock("@/components/dashboard/trainer-dashboard-client", () => ({ TrainerDashboardClient: () => null }));
import { getGreeting } from "../trainer-dashboard";

describe("getGreeting", () => {
  it("greets by the hour on the viewer's clock, not the server's (UTC)", () => {
    const at = new Date("2026-12-04T17:00:00.000Z"); // 9 am Pacific, 10 pm Karachi
    expect(getGreeting("America/Los_Angeles", at)).toBe("Good morning");
    expect(getGreeting("Asia/Karachi", at)).toBe("Good evening");
  });

  it("falls back to the server clock for a missing or unknown zone", () => {
    const at = new Date("2026-12-04T17:00:00.000Z");
    expect(getGreeting(null, at)).toBe(getGreeting("Not/AZone", at));
  });
});
