import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { resolveBranding, type BrandingRecord } from "@/lib/branding/resolve";

const mockGetPurchaseBySessionId = vi.fn();
const mockGetOrgBranding = vi.fn();
const mockClaimTicketSecondsLeft = vi.fn();
const mockCreateSignInToken = vi.fn(async () => ({ token: "sign-in-token" }));
const mockGetUser = vi.fn(async () => ({ id: "clerk_buyer" }));
const mockRetrieveSession = vi.fn();
const stripeNotFound = Object.assign(new Error("No such checkout.session"), {
  type: "StripeInvalidRequestError",
});

vi.mock("@/lib/services/program-purchase.service", () => ({
  getPurchaseBySessionId: mockGetPurchaseBySessionId,
  claimTicketSecondsLeft: mockClaimTicketSecondsLeft,
  NEEDS_REVIEW_STATUS: "NEEDS_REVIEW",
  FULFILLMENT_FAILED_STATUS: "FULFILLMENT_FAILED",
}));
vi.mock("@/lib/stripe", () => ({
  stripe: { checkout: { sessions: { retrieve: mockRetrieveSession } } },
}));
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: vi.fn(async () => ({
    users: { getUser: mockGetUser },
    signInTokens: { createSignInToken: mockCreateSignInToken },
  })),
}));
vi.mock("@/lib/services/branding.service", () => ({ getOrgBranding: mockGetOrgBranding }));
vi.mock("../claim-account", () => ({
  ClaimAccount: () => React.createElement("div", { "data-testid": "claim-account" }),
}));
vi.mock("../pending-status", () => ({
  PendingStatus: () => React.createElement("div", { "data-testid": "pending-status" }),
}));

// Imported after the mocks above so the module under test picks them up.
const { default: SuccessPage, generateMetadata } = await import("../page");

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
  mockRetrieveSession.mockRejectedValue(stripeNotFound);
});

describe("SuccessPage", () => {
  it("looks up branding by the purchase's org (via the cached loader) and renders the identity block", async () => {
    mockGetPurchaseBySessionId.mockResolvedValue({
      status: "PENDING",
      buyerClerkId: null,
      accountClaimedAt: null,
      buyerEmail: "buyer@example.com",
      orgId: "org_123",
    });
    mockGetOrgBranding.mockResolvedValue(brandedBranding);

    const html = renderToStaticMarkup(
      await SuccessPage({ searchParams: Promise.resolve({ session_id: "cs_test_1" }) })
    );

    expect(mockGetPurchaseBySessionId).toHaveBeenCalledWith("cs_test_1");
    expect(mockGetOrgBranding).toHaveBeenCalledWith("org_123");
    expect(html).toContain("Acme Physio");
    expect(html).toContain('id="org-brand"');
    expect(html).toContain('data-testid="pending-status"');
  });

  it("passes null branding when there is no purchase (unbranded product default)", async () => {
    mockGetPurchaseBySessionId.mockResolvedValue(null);
    mockGetOrgBranding.mockResolvedValue(unbrandedBranding);

    const html = renderToStaticMarkup(
      await SuccessPage({ searchParams: Promise.resolve({ session_id: "cs_missing" }) })
    );

    expect(mockGetOrgBranding).toHaveBeenCalledWith(null);
    expect(html).toContain("MIA Performance");
    expect(html).not.toContain('id="org-brand"');
  });

  it("passes null branding when there is no session_id at all, without calling the purchase loader", async () => {
    mockGetOrgBranding.mockResolvedValue(unbrandedBranding);

    await SuccessPage({ searchParams: Promise.resolve({}) });

    expect(mockGetPurchaseBySessionId).not.toHaveBeenCalled();
    expect(mockGetOrgBranding).toHaveBeenCalledWith(null);
  });
});

describe("SuccessPage sign-in ticket gating", () => {
  const completed = {
    stripeCheckoutSessionId: "cs_test_1",
    status: "COMPLETED",
    buyerClerkId: "clerk_buyer",
    accountClaimedAt: null,
    buyerEmail: "buyer@example.com",
    orgId: "org_123",
  };

  beforeEach(() => {
    mockGetOrgBranding.mockResolvedValue(unbrandedBranding);
    mockGetPurchaseBySessionId.mockResolvedValue(completed);
  });

  it("mints a ticket only while the purchase-created account is claimable, and only for its remaining window", async () => {
    mockClaimTicketSecondsLeft.mockReturnValue(600);

    const html = renderToStaticMarkup(
      await SuccessPage({ searchParams: Promise.resolve({ session_id: "cs_test_1" }) })
    );

    expect(mockGetUser).toHaveBeenCalledWith("clerk_buyer");
    expect(mockCreateSignInToken).toHaveBeenCalledWith({ userId: "clerk_buyer", expiresInSeconds: 600 });
    expect(html).toContain('data-testid="claim-account"');
  });

  it("never mints a ticket for a pre-existing (or expired) account and tells the buyer to sign in", async () => {
    mockClaimTicketSecondsLeft.mockReturnValue(0);

    const html = renderToStaticMarkup(
      await SuccessPage({ searchParams: Promise.resolve({ session_id: "cs_test_1" }) })
    );

    expect(mockCreateSignInToken).not.toHaveBeenCalled();
    expect(html).not.toContain('data-testid="claim-account"');
    expect(html).not.toContain('data-testid="pending-status"');
    expect(html).toContain("Sign in to access your program");
  });

  it("falls back to sign-in (no ticket) when the Clerk lookup fails", async () => {
    mockGetUser.mockRejectedValueOnce(new Error("clerk down"));

    const html = renderToStaticMarkup(
      await SuccessPage({ searchParams: Promise.resolve({ session_id: "cs_test_1" }) })
    );

    expect(mockCreateSignInToken).not.toHaveBeenCalled();
    expect(html).toContain("Sign in to access your program");
  });
});

describe("SuccessPage before the webhook creates the purchase row", () => {
  const render = async (sessionId: string) =>
    renderToStaticMarkup(await SuccessPage({ searchParams: Promise.resolve({ session_id: sessionId }) }));

  beforeEach(() => {
    mockGetOrgBranding.mockResolvedValue(unbrandedBranding);
    mockGetPurchaseBySessionId.mockResolvedValue(null);
  });

  it("shows the processing state (polling) when Stripe confirms a paid program checkout", async () => {
    mockRetrieveSession.mockResolvedValue({ payment_status: "paid", metadata: { purchaseType: "program" } });

    const html = await render("cs_test_abc123");

    expect(mockRetrieveSession).toHaveBeenCalledWith("cs_test_abc123");
    expect(html).toContain('data-testid="pending-status"');
    expect(html).toContain("Payment received");
    expect(html).not.toContain("couldn&#x27;t find that purchase");
    expect(html).not.toContain("Payment successful");
  });

  it("shows not-found (and not 'Payment successful') when Stripe says the session isn't paid", async () => {
    mockRetrieveSession.mockResolvedValue({ payment_status: "unpaid", metadata: { purchaseType: "program" } });

    const html = await render("cs_test_abc123");

    expect(html).not.toContain('data-testid="pending-status"');
    expect(html).toContain("Purchase not found");
    expect(html).not.toContain("Payment successful");
  });

  it("shows not-found for a paid session that isn't a program purchase", async () => {
    mockRetrieveSession.mockResolvedValue({ payment_status: "paid", metadata: { purchaseType: "member" } });

    const html = await render("cs_test_abc123");

    expect(html).toContain("Purchase not found");
  });

  it("shows not-found when Stripe has no such session", async () => {
    const html = await render("cs_test_abc123");

    expect(html).toContain("Purchase not found");
    expect(html).not.toContain('data-testid="pending-status"');
  });

  it("never calls Stripe for a malformed session id", async () => {
    const html = await render("not-a-session");

    expect(mockRetrieveSession).not.toHaveBeenCalled();
    expect(html).toContain("Purchase not found");
  });

  it("shows the (time-limited) processing state when Stripe itself is unreachable", async () => {
    mockRetrieveSession.mockRejectedValue(new Error("ECONNRESET"));

    const html = await render("cs_live_abc123");

    expect(html).toContain('data-testid="pending-status"');
  });
});

describe("SuccessPage failed / refunded purchases", () => {
  const render = async () =>
    renderToStaticMarkup(await SuccessPage({ searchParams: Promise.resolve({ session_id: "cs_test_1" }) }));
  const row = (status: string) => ({
    status,
    buyerClerkId: null,
    accountClaimedAt: null,
    buyerEmail: "buyer@example.com",
    orgId: "org_123",
  });

  beforeEach(() => {
    mockGetOrgBranding.mockResolvedValue(unbrandedBranding);
  });

  it("does not spin on a FAILED purchase: says it is retrying and to contact the coach", async () => {
    mockGetPurchaseBySessionId.mockResolvedValue(row("FAILED"));

    const html = await render();

    expect(html).not.toContain('data-testid="pending-status"');
    expect(html).toContain("We hit a problem setting up your program");
    expect(html).toContain("retrying automatically");
    expect(html).toContain("contact your coach");
    expect(html).not.toContain("Payment successful");
  });

  it("tells the buyer to contact the coach once the retries gave up", async () => {
    mockGetPurchaseBySessionId.mockResolvedValue(row("FULFILLMENT_FAILED"));

    const html = await render();

    expect(html).not.toContain('data-testid="pending-status"');
    expect(html).not.toContain("retrying automatically");
    expect(html).toContain("Please contact your coach");
  });

  it("shows a refunded state instead of spinning", async () => {
    mockGetPurchaseBySessionId.mockResolvedValue(row("REFUNDED"));

    const html = await render();

    expect(html).not.toContain('data-testid="pending-status"');
    expect(html).toContain("This purchase was refunded");
  });
});

describe("generateMetadata", () => {
  it("titles the page with the purchase's org brand, via the same cached loader", async () => {
    mockGetPurchaseBySessionId.mockResolvedValue({ orgId: "org_123" });
    mockGetOrgBranding.mockResolvedValue(brandedBranding);

    const metadata = await generateMetadata({
      searchParams: Promise.resolve({ session_id: "cs_test_1" }),
    });

    expect(mockGetPurchaseBySessionId).toHaveBeenCalledWith("cs_test_1");
    expect(metadata.title).toEqual({ absolute: "Your purchase | Acme Physio" });
  });

  it("falls back to product branding with no session_id, without calling the purchase loader", async () => {
    mockGetOrgBranding.mockResolvedValue(unbrandedBranding);

    const metadata = await generateMetadata({ searchParams: Promise.resolve({}) });

    expect(mockGetPurchaseBySessionId).not.toHaveBeenCalled();
    expect(metadata.title).toEqual({ absolute: "Your purchase | MIA Performance" });
    expect("icons" in metadata).toBe(false);
  });

  it("uses the purchase org's brand favicon and apple icon", async () => {
    mockGetPurchaseBySessionId.mockResolvedValue({ orgId: "org_123" });
    mockGetOrgBranding.mockResolvedValue({
      ...brandedBranding,
      faviconUrl: "https://assets.test/branding/org_123/favicon-32.png",
      appleIconUrl: null,
    });

    const metadata = await generateMetadata({
      searchParams: Promise.resolve({ session_id: "cs_test_1" }),
    });

    expect(metadata.icons).toEqual({
      icon: [{ url: "https://assets.test/branding/org_123/favicon-32.png", sizes: "32x32", type: "image/png" }],
      apple: undefined,
    });
  });
});
