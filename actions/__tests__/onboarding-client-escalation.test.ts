import { describe, it, expect, vi, beforeEach } from "vitest";

const clerk = vi.hoisted(() => ({
  createOrganization: vi.fn(async () => ({ id: "org_new" })),
}));
const stripeCustomers = vi.hoisted(() => ({ create: vi.fn() }));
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
  },
}));
vi.mock("@/lib/services/audit-log.service", () => ({ logUserAudit: vi.fn(), AUDIT_ACTIONS: {} }));
vi.mock("@/lib/orgs/pending-invite-redirect", () => ({ pendingInviteRedirect: vi.fn() }));
vi.mock("@/lib/stripe", () => ({ stripe: { customers: stripeCustomers } }));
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
import { completeTrainerOnboarding } from "../onboarding-actions";

const trainerForm = {
  firstName: "A",
  lastName: "B",
  organizationName: "Clinic",
  professionalRole: "physical_therapist",
  phiAttested: true,
};
const trainerOrgCaps = getUserCapabilities({ orgType: "TRAINER", role: "TRAINER", coachingActive: false });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(auth).mockResolvedValue({ userId: "clerk_1", orgId: null } as any);
  vi.mocked(currentUser).mockResolvedValue({ emailAddresses: [{ emailAddress: "a@x.com" }], imageUrl: "" } as any);
  vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
  vi.mocked(pendingInviteRedirect).mockResolvedValue(null);
  vi.mocked(prisma.user.upsert).mockResolvedValue({ id: "u1" } as any);
  vi.mocked(prisma.organization.findUnique).mockResolvedValue(null);
  vi.mocked(prisma.trainerSubscription.findUnique).mockResolvedValue(null);
  vi.mocked(getCapabilitiesForUser).mockResolvedValue(trainerOrgCaps);
  stripeCustomers.create.mockResolvedValue({ id: "cus_1" });
});

const expectNoWrites = () => {
  expect(clerk.createOrganization).not.toHaveBeenCalled();
  expect(prisma.user.upsert).not.toHaveBeenCalled();
  expect(prisma.organization.create).not.toHaveBeenCalled();
};

describe("completeTrainerOnboarding refuses client → trainer escalation", () => {
  it("refuses an existing CLIENT of a trainer org", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "c1", role: "CLIENT", onboarded: true, clerkOrgId: "org_t",
    } as any);
    vi.mocked(getCapabilitiesForUser).mockResolvedValue(
      getUserCapabilities({ orgType: "TRAINER", role: "CLIENT", coachingActive: false }),
    );
    const result = await completeTrainerOnboarding(trainerForm);
    expect(result).toEqual({ success: false, error: "This account is a client account." });
    expectNoWrites();
  });

  it("refuses a not-yet-onboarded CLIENT row", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "c1", role: "CLIENT", onboarded: false, clerkOrgId: null } as any);
    const result = await completeTrainerOnboarding(trainerForm);
    expect(result.success).toBe(false);
    expectNoWrites();
  });

  it("trainer onboarding refused when a pending invite exists", async () => {
    vi.mocked(pendingInviteRedirect).mockResolvedValue("/invite/accept?id=inv_1");
    const result = await completeTrainerOnboarding(trainerForm);
    expect(result).toEqual({ success: false, error: "This account is a client account." });
    expectNoWrites();
  });

  it("refuses an onboarded trainer that already has a subscription", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "t1", role: "TRAINER", onboarded: true, clerkOrgId: "org_t" } as any);
    vi.mocked(prisma.trainerSubscription.findUnique).mockResolvedValue({ id: "s1" } as any);
    const result = await completeTrainerOnboarding(trainerForm);
    expect(result).toEqual({ success: false, error: "This account is already set up." });
    expectNoWrites();
  });

  it("still lets an onboarded trainer with no subscription finish setup", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "t1", role: "TRAINER", onboarded: true, clerkOrgId: "org_t" } as any);
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({ clerkOrgId: "org_t" } as any);
    await expect(completeTrainerOnboarding(trainerForm)).rejects.toThrow(/^REDIRECT:\/billing$/);
    expect(prisma.trainerSubscription.create).toHaveBeenCalled();
  });

  it("still allows a brand-new user with no pending invite", async () => {
    await expect(completeTrainerOnboarding(trainerForm)).rejects.toThrow(/^REDIRECT:\/billing$/);
  });
});
