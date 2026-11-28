import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/services/member-trial-reminder.service", () => ({ sendDueTrialReminders: vi.fn() }));
vi.mock("@/lib/services/coaching.service", () => ({ sweepCoachingForExpiredTrials: vi.fn() }));

import { sendDueTrialReminders } from "@/lib/services/member-trial-reminder.service";
import { sweepCoachingForExpiredTrials } from "@/lib/services/coaching.service";
import { GET } from "../route";

const req = (auth: string | null = "Bearer s3cret") =>
  new Request("http://localhost/api/cron/member-trial-reminders", auth ? { headers: { Authorization: auth } } : undefined);

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CRON_SECRET = "s3cret";
  vi.mocked(sendDueTrialReminders).mockResolvedValue({ checked: 2, sent: 1 });
  vi.mocked(sweepCoachingForExpiredTrials).mockResolvedValue({ checked: 1, canceled: 1 });
});

describe("GET /api/cron/member-trial-reminders", () => {
  it("sends reminders and runs the expired-trial coaching sweep", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ checked: 2, sent: 1, coaching: { checked: 1, canceled: 1 } });
    expect(sweepCoachingForExpiredTrials).toHaveBeenCalledTimes(1);
  });

  it("still runs the sweep when reminders fail, and reports 500", async () => {
    vi.mocked(sendDueTrialReminders).mockRejectedValue(new Error("resend down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect(sweepCoachingForExpiredTrials).toHaveBeenCalledTimes(1);
  });

  it("reports 500 when the sweep itself fails", async () => {
    vi.mocked(sweepCoachingForExpiredTrials).mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await GET(req())).status).toBe(500);
  });

  it("requires the cron secret", async () => {
    expect((await GET(req(null))).status).toBe(401);
    expect((await GET(req("Bearer wrong"))).status).toBe(401);
    expect(sweepCoachingForExpiredTrials).not.toHaveBeenCalled();
    expect((await GET(req("Bearer s3cret"))).status).toBe(200);
  });

  it("fails closed when CRON_SECRET is not configured", async () => {
    delete process.env.CRON_SECRET;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await GET(req(null))).status).toBe(503);
    expect((await GET(req("Bearer s3cret"))).status).toBe(503);
    expect(sweepCoachingForExpiredTrials).not.toHaveBeenCalled();
    err.mockRestore();
  });
});
