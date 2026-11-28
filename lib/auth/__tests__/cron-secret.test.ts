import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { requireCronSecret } from "../cron-secret";

const req = (auth?: string) =>
  new Request("http://localhost/api/cron/x", auth ? { headers: { Authorization: auth } } : undefined);

const original = process.env.CRON_SECRET;
beforeEach(() => {
  process.env.CRON_SECRET = "s3cret";
});
afterEach(() => {
  if (original === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = original;
});

describe("requireCronSecret", () => {
  it("allows the matching bearer token", () => {
    expect(requireCronSecret(req("Bearer s3cret"))).toBeNull();
  });

  it("refuses a missing or wrong token", () => {
    expect(requireCronSecret(req())?.status).toBe(401);
    expect(requireCronSecret(req("Bearer nope"))?.status).toBe(401);
    expect(requireCronSecret(req("s3cret"))?.status).toBe(401);
  });

  it("fails CLOSED when CRON_SECRET is unset (every call refused)", () => {
    delete process.env.CRON_SECRET;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(requireCronSecret(req())?.status).toBe(503);
    expect(requireCronSecret(req("Bearer s3cret"))?.status).toBe(503);
    expect(requireCronSecret(req("Bearer undefined"))?.status).toBe(503);
    err.mockRestore();
  });
});
