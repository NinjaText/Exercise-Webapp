import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { resolveBranding, type BrandingRecord } from "@/lib/branding/resolve";

const mockAuth = vi.fn();
const mockFindUnique = vi.fn();
const mockRedirect = vi.fn((path: string) => {
  // Mirrors Next's real `redirect`: it never returns, it throws.
  throw new Error(`NEXT_REDIRECT:${path}`);
});
const mockGetOrgBranding = vi.fn();

vi.mock("@clerk/nextjs/server", () => ({ auth: mockAuth }));
vi.mock("@clerk/nextjs", () => ({
  SignUp: (p: { forceRedirectUrl: string; routing: string }) =>
    React.createElement("div", { "data-testid": "sign-up", "data-redirect": p.forceRedirectUrl, "data-routing": p.routing }),
}));
const mockPending = vi.fn(async (): Promise<string | null> => null);
vi.mock("@/lib/orgs/pending-invite-redirect", () => ({ pendingInviteRedirect: mockPending }));
vi.mock("next/navigation", () => ({ redirect: mockRedirect }));
const mockOrgFindUnique = vi.fn(async () => null);
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: mockFindUnique }, organization: { findUnique: mockOrgFindUnique } },
}));
vi.mock("@/lib/services/branding.service", () => ({ getOrgBranding: mockGetOrgBranding }));
vi.mock("@/components/onboarding/client-onboarding-form", () => ({
  ClientOnboardingForm: () => React.createElement("div", { "data-testid": "onboarding-form" }),
}));

// Imported after the mocks above so the module under test picks them up.
const { default: ClientOnboardingPage } = await import("../page");

const brandedRecord: BrandingRecord = {
  clerkOrgId: "org_123",
  name: "Acme Physio LLC",
  tagline: "Move well.",
  brandingEnabled: true,
  brandDisplayName: "Acme Physio",
  brandPrimaryColor: "#1d4ed8",
  brandLogoOnLightUrl: null,
  brandLogoOnDarkUrl: null,
  brandMarkUrl: null,
  brandFaviconUrl: null,
  brandAppleIconUrl: null,
};

const brandedBranding = resolveBranding(brandedRecord);
const unbrandedBranding = resolveBranding(null);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ClientOnboardingPage", () => {
  it("renders Clerk's SignUp when unauthenticated, without touching branding", async () => {
    mockAuth.mockResolvedValue({ userId: null, orgId: null });

    const html = renderToStaticMarkup(await ClientOnboardingPage());

    expect(html).toContain('data-testid="sign-up"');
    expect(html).toContain('data-redirect="/onboarding/client"');
    expect(html).toContain('data-routing="hash"');
    expect(html).toContain('data-slot="auth-shell"');
    expect(mockFindUnique).not.toHaveBeenCalled();
    expect(mockGetOrgBranding).not.toHaveBeenCalled();
  });

  it("redirects an already-onboarded client to /dashboard", async () => {
    mockAuth.mockResolvedValue({ userId: "user_1", orgId: "org_2" });
    mockFindUnique.mockResolvedValue({ clerkOrgId: "org_2", onboarded: true });

    await expect(ClientOnboardingPage()).rejects.toThrow("NEXT_REDIRECT:/dashboard");
    expect(mockRedirect).toHaveBeenCalledWith("/dashboard");
  });

  it("looks up branding by the DB user's org, and personalizes copy/copyright when enabled", async () => {
    mockAuth.mockResolvedValue({ userId: "user_1", orgId: "org_stale_claim" });
    mockFindUnique.mockResolvedValue({ clerkOrgId: "org_123", onboarded: false });
    mockGetOrgBranding.mockResolvedValue(brandedBranding);

    const html = renderToStaticMarkup(await ClientOnboardingPage());

    expect(mockGetOrgBranding).toHaveBeenCalledWith("org_123");
    expect(html).toContain("so Acme Physio can personalize your program");
    // AuthShell's brand-panel copyright line carries the org's name.
    expect(html).toContain("© Acme Physio");
    expect(html).not.toContain("your coach can personalize");
    // BrandStyle emits the derived theme <style> tag.
    expect(html).toContain('id="org-brand"');
    // The panel follows the brand via the sidebar gradient tokens, not a
    // hard-coded hex gradient.
    expect(html).toContain("bg-sidebar-gradient");
    expect(html).not.toContain("#0f172a");
    // The step form sits in AuthShell's wide (640px) form column.
    expect(html).toMatch(/data-slot="auth-form-column" data-size="wide"/);
    expect(html).toContain('data-testid="onboarding-form"');
  });

  it("sends a row-less user with a pending invitation to accept it first", async () => {
    mockAuth.mockResolvedValue({ userId: "user_1" });
    mockFindUnique.mockResolvedValue(null);
    mockPending.mockResolvedValueOnce("/invite/accept?id=inv_1");

    await expect(ClientOnboardingPage()).rejects.toThrow("NEXT_REDIRECT:/invite/accept?id=inv_1");
  });

  it("sends an org-less CLIENT row with a pending invitation to accept it first", async () => {
    mockAuth.mockResolvedValue({ userId: "user_1" });
    mockFindUnique.mockResolvedValue({ role: "CLIENT", clerkOrgId: null, onboarded: false });
    mockPending.mockResolvedValueOnce("/invite/accept?id=inv_1");

    await expect(ClientOnboardingPage()).rejects.toThrow("NEXT_REDIRECT:/invite/accept?id=inv_1");
  });

  it("shows product branding to a row-less user with no pending invitation", async () => {
    mockAuth.mockResolvedValue({ userId: "user_1" });
    mockFindUnique.mockResolvedValue(null);
    mockGetOrgBranding.mockResolvedValue(unbrandedBranding);

    await ClientOnboardingPage();

    expect(mockGetOrgBranding).toHaveBeenCalledWith(null);
  });

  it("keeps the product copy and MIA Performance name when branding is disabled", async () => {
    mockAuth.mockResolvedValue({ userId: "user_1", orgId: "org_2" });
    mockFindUnique.mockResolvedValue({ clerkOrgId: "org_2", onboarded: false });
    mockGetOrgBranding.mockResolvedValue(unbrandedBranding);

    const html = renderToStaticMarkup(await ClientOnboardingPage());

    expect(html).toContain("so your coach can personalize your program");
    expect(html).toContain("© MIA Performance");
    expect(html).not.toContain('id="org-brand"');
  });
});
