import { describe, it, expect } from "vitest";
import {
  statusRole,
  statusLabel,
  normalizeStatus,
  ROLE_CLASSES,
  STATUS_ROLES,
  COACHING_BADGE,
  ROLE_CSS_VAR,
  SESSION_STATUS_STYLE,
  sessionStatusStyle,
  statusBadgeClasses,
  statusDotColor,
} from "../status";

describe("normalizeStatus", () => {
  it("upper-snake-cases camelCase, spaces and dashes", () => {
    expect(normalizeStatus("onTrack")).toBe("ON_TRACK");
    expect(normalizeStatus("on track")).toBe("ON_TRACK");
    expect(normalizeStatus("on-track")).toBe("ON_TRACK");
    expect(normalizeStatus("IN_PROGRESS")).toBe("IN_PROGRESS");
  });
});

describe("statusRole", () => {
  it.each([
    ["SCHEDULED", "brand"],
    ["IN_PROGRESS", "warning"],
    ["DRAFT", "neutral"],
    ["STARTING_SOON", "info"],
    ["EARLY", "info"],
    ["COMPLETED", "success"],
    ["ACTIVE", "success"],
    ["ON_TRACK", "success"],
    ["ON_TIME", "success"],
    ["MISSED", "danger"],
    ["PAUSED", "warning"],
    ["ON_HOLD", "warning"],
    ["AT_RISK", "warning"],
    ["PAST_DUE", "warning"],
    ["TRIALING", "warning"],
    ["LATE", "warning"],
    ["DELAYED", "warning"],
    ["ABANDONED", "danger"],
    ["OFF_TRACK", "danger"],
    ["CANCELED", "danger"],
    ["UNPAID", "danger"],
    ["SKIPPED", "neutral"],
    ["CANCELLED", "neutral"],
    ["ARCHIVED", "neutral"],
    ["RESOURCE", "neutral"],
    ["TEMPLATE", "neutral"],
    ["INACTIVE", "neutral"],
    ["AI_GENERATED", "brand"],
    ["INSIGHT", "brand"],
    ["HIGH", "danger"],
    ["MEDIUM", "warning"],
    ["LOW", "success"],
    ["TRAINER", "brand"],
    ["CLIENT", "info"],
    ["SUPER_ADMIN", "brand"],
    ["PUBLIC", "success"],
    ["PRIVATE", "neutral"],
    ["PENDING", "warning"],
    ["ACCEPTED", "success"],
    ["REVOKED", "neutral"],
    ["EXPIRED", "neutral"],
    ["ONBOARDING", "info"],
  ])("maps %s to %s", (status, role) => {
    expect(statusRole(status)).toBe(role);
  });

  it("accepts camelCase and lower-case inputs", () => {
    expect(statusRole("offTrack")).toBe("danger");
    expect(statusRole("completed")).toBe("success");
  });

  it("falls back to neutral for unknown, null and undefined", () => {
    expect(statusRole("SOMETHING_NEW")).toBe("neutral");
    expect(statusRole(null)).toBe("neutral");
    expect(statusRole(undefined)).toBe("neutral");
  });
});

describe("statusLabel", () => {
  it("humanizes upper-snake status strings", () => {
    expect(statusLabel("IN_PROGRESS")).toBe("In progress");
    expect(statusLabel("COMPLETED")).toBe("Completed");
    expect(statusLabel("onTrack")).toBe("On track");
  });
});

describe("ROLE_CLASSES", () => {
  it("defines soft, text, dot and border classes for every role", () => {
    for (const role of STATUS_ROLES) {
      expect(ROLE_CLASSES[role].soft).toBe(`bg-${role}-soft`);
      expect(ROLE_CLASSES[role].text).toBe(`text-${role}-foreground`);
      expect(ROLE_CLASSES[role].dot).toBe(`bg-${role}`);
      expect(ROLE_CLASSES[role].border).toBe(`border-${role}-border`);
    }
  });
});

describe("COACHING_BADGE", () => {
  it("maps each coaching status to its trainer-facing label and role", () => {
    expect(COACHING_BADGE).toEqual({
      REQUESTED: { label: "Coaching requested", role: "warning" },
      ACCEPTED: { label: "Awaiting payment", role: "info" },
      ACTIVE: { label: "Coaching", role: "success" },
      PAST_DUE: { label: "Coaching paused", role: "danger" },
    });
  });
});

describe("session status helpers", () => {
  it("uses theme CSS vars, never hex", () => {
    for (const { dot } of Object.values(SESSION_STATUS_STYLE)) {
      expect(dot).toMatch(/^var\(--[a-z]+\)$/);
    }
    expect(Object.values(ROLE_CSS_VAR).every((v) => v.startsWith("var(--"))).toBe(true);
  });

  it("follows the standard: scheduled bronze, completed success, missed danger, skipped muted", () => {
    expect(statusDotColor("SCHEDULED")).toBe("var(--brand)");
    expect(statusDotColor("COMPLETED")).toBe("var(--success)");
    expect(statusDotColor("MISSED")).toBe("var(--danger)");
    expect(statusDotColor("SKIPPED")).toBe("var(--neutral)");
  });

  it("labels in sentence case and falls back to Scheduled", () => {
    expect(sessionStatusStyle("IN_PROGRESS").label).toBe("In progress");
    expect(sessionStatusStyle("WHATEVER")).toEqual(SESSION_STATUS_STYLE.SCHEDULED);
    expect(sessionStatusStyle(null)).toEqual(SESSION_STATUS_STYLE.SCHEDULED);
  });

  it("builds soft badge classes from ROLE_CLASSES", () => {
    expect(statusBadgeClasses("ACTIVE")).toBe("bg-success-soft text-success-foreground border-success-border");
  });
});
