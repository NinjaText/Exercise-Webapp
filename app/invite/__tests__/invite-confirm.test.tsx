import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@clerk/nextjs", () => ({ SignOutButton: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/lib/prisma", () => ({
  prisma: { organization: { findUnique: vi.fn(async () => ({ name: "QA Fitness Studio" })) } },
}));
vi.mock("@/actions/org-invitation-actions", () => ({ acceptOrgInvitationAction: vi.fn() }));
vi.mock("@/lib/services/branding.service", () => ({
  // Branding disabled: displayName is the product name.
  getOrgBranding: vi.fn(async () => ({ displayName: "MIA Performance" })),
}));
vi.mock("@/lib/branding/types", () => ({ toViewModel: (b: unknown) => b }));
vi.mock("@/components/branding/brand-style", () => ({ BrandStyle: () => null }));
vi.mock("@/components/auth/auth-shell", () => ({
  AuthShell: ({ children, headline, subhead }: { children: React.ReactNode; headline?: string; subhead?: string }) => (
    <div>
      <h1>{headline}</h1>
      <p>{subhead}</p>
      {children}
    </div>
  ),
}));

import { prisma } from "@/lib/prisma";
import { InviteConfirm } from "../invite-status";

describe("InviteConfirm", () => {
  it("names the inviting org (not the product) when branding is disabled", async () => {
    const html = renderToStaticMarkup(await InviteConfirm({ orgId: "org_1", invitationId: "inv1" }));
    expect(html).toContain("Join QA Fitness Studio");
    expect(html).toContain("invited to join QA Fitness Studio.");
    expect(html).toContain("Accepting adds your account to QA Fitness Studio");
    expect(html).not.toContain("MIA Performance");
  });

  it("falls back to branding displayName when the org row is missing", async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce(null);
    const html = renderToStaticMarkup(await InviteConfirm({ orgId: "org_1", invitationId: "inv1" }));
    expect(html).toContain("Join MIA Performance");
  });
});
