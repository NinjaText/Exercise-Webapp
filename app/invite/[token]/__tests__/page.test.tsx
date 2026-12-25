import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const clerkProps = vi.hoisted(() => ({ signIn: [] as Record<string, unknown>[], signUp: [] as Record<string, unknown>[] }));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));
vi.mock("@clerk/nextjs/server", () => ({ auth: vi.fn(async () => ({ userId: null })), currentUser: vi.fn() }));
vi.mock("@clerk/nextjs", () => ({
  SignIn: (props: Record<string, unknown>) => {
    clerkProps.signIn.push(props);
    return "SIGN_IN";
  },
}));
vi.mock("@/components/auth/consented-sign-up", () => ({
  ConsentedSignUp: (props: Record<string, unknown>) => {
    clerkProps.signUp.push(props);
    return "SIGN_UP";
  },
}));
vi.mock("@/lib/services/branding.service", () => ({
  getOrgBranding: vi.fn(async () => ({ displayName: "Pine Valley" })),
}));
vi.mock("@/lib/ui/clerk-appearance", () => ({ clerkAuthAppearance: () => ({}) }));
vi.mock("@/lib/branding/types", () => ({ toViewModel: (b: unknown) => b }));
vi.mock("@/components/branding/brand-style", () => ({ BrandStyle: () => null }));
vi.mock("@/components/auth/auth-shell", () => ({
  AuthShell: ({ children, subhead, headline }: { children: React.ReactNode; subhead?: string; headline?: string }) => (
    <div>
      <h1>{headline}</h1>
      <p>{subhead}</p>
      {children}
    </div>
  ),
}));
vi.mock("@/lib/services/org-invitation.service", () => ({
  findInvitationByToken: vi.fn(),
  checkOrgInvitationAcceptable: vi.fn(),
}));
vi.mock("../../invite-status", () => ({ InviteStatus: () => "STATUS", InviteConfirm: () => "CONFIRM", getInviteOrgName: vi.fn(async () => "QA Fitness Studio") }));

import { findInvitationByToken } from "@/lib/services/org-invitation.service";
import InvitePage from "../page";

const invitation = (o: Record<string, unknown> = {}) => ({
  id: "inv1", clerkOrgId: "org_1", email: "secret-invitee@example.com", clerkInvitationId: null, ...o,
});

const render = async (mode?: string) =>
  renderToStaticMarkup(
    await InvitePage({
      params: Promise.resolve({ token: "tok" }),
      searchParams: Promise.resolve(mode ? { mode } : {}),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  clerkProps.signIn.length = 0;
  clerkProps.signUp.length = 0;
});

describe("invite page, signed out", () => {
  it("leads with sign-in when the invitee already had a Clerk account (no ticket)", async () => {
    vi.mocked(findInvitationByToken).mockResolvedValue({ state: "valid", invitation: invitation() } as any);
    const html = await render();
    expect(clerkProps.signUp).toHaveLength(0);
    expect(clerkProps.signIn[0]).toMatchObject({
      routing: "hash",
      forceRedirectUrl: "/invite/tok",
      signUpUrl: "/invite/tok?mode=signup",
    });
    expect(html).toContain('href="/invite/tok?mode=signup"');
    expect(html).toContain("Create an account");
    expect(html).not.toContain("secret-invitee");
    expect(html).toContain("Join QA Fitness Studio");
    expect(html).not.toContain("Pine Valley");
  });

  it("shows sign-up on ?mode=signup with a link back to sign-in on the same page", async () => {
    vi.mocked(findInvitationByToken).mockResolvedValue({ state: "valid", invitation: invitation() } as any);
    const html = await render("signup");
    expect(clerkProps.signIn).toHaveLength(0);
    expect(clerkProps.signUp[0]).toMatchObject({ forceRedirectUrl: "/invite/tok", signInForceRedirectUrl: "/invite/tok" });
    expect(html).toContain('href="/invite/tok"');
    expect(html).not.toContain("secret-invitee");
  });

  it("keeps sign-up first when a silent Clerk invitation (ticket) exists", async () => {
    vi.mocked(findInvitationByToken).mockResolvedValue({
      state: "valid", invitation: invitation({ clerkInvitationId: "cinv1" }),
    } as any);
    const html = await render();
    expect(clerkProps.signIn).toHaveLength(0);
    expect(clerkProps.signUp[0]).toMatchObject({ forceRedirectUrl: "/invite/tok" });
    expect(html).toContain(`href="/sign-in?redirect_url=${encodeURIComponent("/invite/tok")}"`);
    expect(html).not.toContain("secret-invitee");
  });
});
