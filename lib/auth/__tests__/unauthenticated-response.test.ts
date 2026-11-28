import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  SESSION_EXPIRED_MESSAGE,
  isServerActionRequest,
  unauthenticatedNonPageResponse,
} from "../unauthenticated-response";

const req = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(new URL(path, "http://localhost:3000"), init);

describe("unauthenticatedNonPageResponse", () => {
  it("answers a signed-out API fetch with 401 JSON instead of a sign-in redirect", async () => {
    const res = unauthenticatedNonPageResponse(req("/api/dashboard/ai-insights"));
    expect(res?.status).toBe(401);
    await expect(res?.json()).resolves.toEqual({ error: "Unauthorized" });
  });

  it("answers a signed-out server action with a readable text/plain 401", async () => {
    const res = unauthenticatedNonPageResponse(
      req("/clients", { method: "POST", headers: { "next-action": "abc123" } }),
    );
    expect(res?.status).toBe(401);
    expect(res?.headers.get("content-type")).toContain("text/plain");
    await expect(res?.text()).resolves.toBe(SESSION_EXPIRED_MESSAGE);
  });

  it("leaves page loads to Clerk's redirect", () => {
    expect(unauthenticatedNonPageResponse(req("/clients"))).toBeNull();
    expect(unauthenticatedNonPageResponse(req("/dashboard", { method: "POST" }))).toBeNull();
  });

  it("only treats a POST carrying the Next-Action header as a server action", () => {
    expect(isServerActionRequest(req("/clients", { method: "POST", headers: { "next-action": "x" } }))).toBe(true);
    expect(isServerActionRequest(req("/clients", { method: "GET", headers: { "next-action": "x" } }))).toBe(false);
    expect(isServerActionRequest(req("/clients", { method: "POST" }))).toBe(false);
  });
});
