import { describe, expect, it } from "vitest";
import {
  ACTIVE_NOW_WINDOW_MS,
  LAST_ACTIVE_THROTTLE_MS,
  NEW_VISIT_GAP_MS,
  lastActiveStatus,
} from "@/lib/activity/constants";
import { deviceFromUserAgent, isLastActiveStale, isNewVisit } from "@/lib/activity/last-active";

const NOW = new Date("2026-11-12T12:00:00Z").getTime();

describe("isLastActiveStale", () => {
  it("is stale when never recorded", () => {
    expect(isLastActiveStale(null, NOW)).toBe(true);
    expect(isLastActiveStale(undefined, NOW)).toBe(true);
  });
  it("skips the write inside the throttle window", () => {
    expect(isLastActiveStale(new Date(NOW - LAST_ACTIVE_THROTTLE_MS + 1000), NOW)).toBe(false);
  });
  it("writes once the throttle window has passed", () => {
    expect(isLastActiveStale(new Date(NOW - LAST_ACTIVE_THROTTLE_MS), NOW)).toBe(true);
  });
});

describe("isNewVisit", () => {
  it("treats the first activity ever as a visit", () => {
    expect(isNewVisit(null, NOW)).toBe(true);
  });
  it("keeps activity inside the gap in the same visit", () => {
    expect(isNewVisit(new Date(NOW - NEW_VISIT_GAP_MS + 1000), NOW)).toBe(false);
  });
  it("starts a new visit once the gap has passed", () => {
    expect(isNewVisit(new Date(NOW - NEW_VISIT_GAP_MS), NOW)).toBe(true);
  });
});

describe("deviceFromUserAgent", () => {
  it("labels phones, tablets and computers", () => {
    expect(deviceFromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148")).toBe("Phone");
    expect(deviceFromUserAgent("Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile Safari/537.36")).toBe("Phone");
    expect(deviceFromUserAgent("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)")).toBe("Tablet");
    expect(deviceFromUserAgent("Mozilla/5.0 (Linux; Android 15; SM-X710) Safari/537.36")).toBe("Tablet");
    expect(deviceFromUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15")).toBe("Computer");
  });
  it("returns nothing without a user-agent", () => {
    expect(deviceFromUserAgent(null)).toBeUndefined();
  });
});

describe("lastActiveStatus", () => {
  it("reports never for missing or invalid values", () => {
    expect(lastActiveStatus(null, NOW).kind).toBe("never");
    expect(lastActiveStatus("not a date", NOW).kind).toBe("never");
  });
  it("reports active now inside the window", () => {
    expect(lastActiveStatus(new Date(NOW - ACTIVE_NOW_WINDOW_MS + 1000), NOW).kind).toBe("now");
  });
  it("reports past outside the window", () => {
    expect(lastActiveStatus(new Date(NOW - ACTIVE_NOW_WINDOW_MS), NOW).kind).toBe("past");
  });
});
