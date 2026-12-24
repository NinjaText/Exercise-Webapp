import { describe, it, expect, vi, beforeEach } from "vitest";

const clerk = vi.hoisted(() => ({
  createOrganization: vi.fn(async () => ({ id: "org_new" })),
}));
vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(),
  currentUser: vi.fn(),
  clerkClient: vi.fn(async () => ({ organizations: { createOrganization: clerk.createOrganization } })),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { upsert: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    organization: { create: vi.fn(), findUnique: vi.fn() },
    trainerSubscription: { findUnique: vi.fn(), create: vi.fn() },
    clientProfile: { upsert: vi.fn() },
  },
}));
vi.mock("@/lib/services/audit-log.service", () => ({ logUserAudit: vi.fn(), AUDIT_ACTIONS: {} }));
vi.mock("@/lib/orgs/pending-invite-redirect", () => ({ pendingInviteRedirect: vi.fn() }));
vi.mock("@/lib/stripe", () => ({ stripe: { customers: { create: vi.fn(async () => ({ id: "cus_1" })) } } }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));
vi.mock("@/lib/org-capabilities.server", () => ({ getCapabilitiesForUser: vi.fn() }));
const cookieJar = vi.hoisted(() => ({ value: undefined as string | undefined, delete: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: () => (cookieJar.value ? { value: cookieJar.value } : undefined),
    delete: cookieJar.delete,
  })),
}));
const checkout = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/lib/services/stripe-billing.service", () => ({ createTrainerCheckoutSession: checkout.create }));

import { auth, currentUser } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { pendingInviteRedirect } from "@/lib/orgs/pending-invite-redirect";
import { getCapabilitiesForUser } from "@/lib/org-capabilities.server";
import { getUserCapabilities } from "@/lib/org-capabilities";
import { completeTrainerOnboarding, completeClientOnboarding } from "../onboarding-actions";

const clubCaps = (role: "TRAINER" | "CLIENT") => getUserCapabilities({ orgType: "CLUB", role, coachingActive: false });
const trainerOrgCaps = getUserCapabilities({ orgType: "TRAINER", role: "TRAINER", coachingActive: false });
const trainerForm = {
  firstName: "A",
  lastName: "B",
  organizationName: "Clinic",
  professionalRole: "physical_therapist",
  phiAttested: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(auth).mockResolvedValue({ userId: "clerk_1", orgId: null } as any);
  vi.mocked(currentUser).mockResolvedValue({ emailAddresses: [{ emailAddress: "a@x.com" }], imageUrl: "" } as any);
  vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
  vi.mocked(pendingInviteRedirect).mockResolvedValue(null);
  vi.mocked(prisma.user.upsert).mockResolvedValue({ id: "u1" } as any);
  vi.mocked(prisma.trainerSubscription.findUnique).mockResolvedValue(null);
});

describe("completeTrainerOnboarding club guard", () => {
  it.each([["club house coach", "TRAINER"], ["club member", "CLIENT"]] as const)(
    "refuses an existing %s without creating an org",
    async (_l, role) => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "u1", role, clerkOrgId: "org_club" } as any);
      vi.mocked(getCapabilitiesForUser).mockResolvedValue(clubCaps(role));
      expect(await completeTrainerOnboarding(trainerForm)).toEqual({
        success: false,
        error: "This account already belongs to a club.",
      });
      expect(clerk.createOrganization).not.toHaveBeenCalled();
      expect(prisma.user.upsert).not.toHaveBeenCalled();
    }
  );

  it("first-time trainer-org signup is unchanged (regression)", async () => {
    await expect(completeTrainerOnboarding(trainerForm)).rejects.toThrow(/^REDIRECT:\/billing$/);
    expect(getCapabilitiesForUser).not.toHaveBeenCalled();
    expect(clerk.createOrganization).not.toHaveBeenCalled();
    expect(prisma.organization.create).toHaveBeenCalledWith({
      data: { clerkOrgId: expect.stringMatching(/^org_/), name: "Clinic" },
    });
    expect(prisma.trainerSubscription.create).toHaveBeenCalled();
  });

  it("an existing trainer-org user may still finish signup", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "u1", role: "TRAINER", clerkOrgId: null } as any);
    vi.mocked(getCapabilitiesForUser).mockResolvedValue(trainerOrgCaps);
    await expect(completeTrainerOnboarding(trainerForm)).rejects.toThrow(/^REDIRECT:\/billing$/);
    expect(clerk.createOrganization).not.toHaveBeenCalled();
    expect(prisma.organization.create).toHaveBeenCalledWith({
      data: { clerkOrgId: expect.stringMatching(/^org_/), name: "Clinic" },
    });
  });
});

describe("completeClientOnboarding", () => {
  it("creates an org-less client when no invite is pending", async () => {
    await expect(completeClientOnboarding({ firstName: "A", lastName: "B" })).rejects.toThrow(/^REDIRECT:\/dashboard$/);
    expect(prisma.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ role: "CLIENT", clerkOrgId: null }) })
    );
  });
});
