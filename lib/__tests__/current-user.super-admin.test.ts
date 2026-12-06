import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn(async () => ({ userId: "clerk_1", sessionClaims: {} })) }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: vi.fn() } } }));
vi.mock("@/lib/auth/super-admin-emails", () => ({ isSuperAdminEmail: (e: string) => e === "admin@x.com" }));
vi.mock("@/lib/activity/last-active", () => ({ touchLastActive: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "../current-user";

beforeEach(() => vi.clearAllMocks());

describe("requireSuperAdmin", () => {
  it("returns an active super admin", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "a1", email: "admin@x.com", isActive: true } as any);
    await expect(requireSuperAdmin()).resolves.toMatchObject({ id: "a1" });
  });

  it("rejects a deactivated super admin", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "a1", email: "admin@x.com", isActive: false } as any);
    await expect(requireSuperAdmin()).rejects.toThrow(/^REDIRECT:\/account-deactivated$/);
  });

  it("sends a non-admin to the dashboard", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "u1", email: "u@x.com", isActive: true } as any);
    await expect(requireSuperAdmin()).rejects.toThrow(/^REDIRECT:\/dashboard$/);
  });
});
