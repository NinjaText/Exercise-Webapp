import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { UserMenu } from "../user-menu";

const clerkDefault = `https://img.clerk.com/${Buffer.from(JSON.stringify({ type: "default" })).toString("base64url")}`;
let mockUser: Record<string, unknown> = {};

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@clerk/nextjs", () => ({
  useUser: () => ({ user: mockUser }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

describe("UserMenu trigger", () => {
  it("shows bronze initials, not Clerk's default image, for a user without a photo", () => {
    mockUser = { firstName: "Yahya", lastName: "Shah", hasImage: false, imageUrl: clerkDefault, fullName: "Yahya Shah" };
    const html = renderToStaticMarkup(<UserMenu />);
    expect(html).toContain("YS");
    expect(html).toContain("bg-primary/10");
    expect(html).not.toContain("img.clerk.com");
    expect(html).toContain('aria-label="Account menu"');
  });
});
