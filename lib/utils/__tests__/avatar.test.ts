import { describe, expect, it } from "vitest";
import { initialsFromName, isRealAvatarUrl } from "../avatar";

const clerk = (descriptor: object) =>
  `https://img.clerk.com/${Buffer.from(JSON.stringify(descriptor)).toString("base64url")}`;

describe("isRealAvatarUrl", () => {
  it("rejects empty and malformed values", () => {
    expect(isRealAvatarUrl(null)).toBe(false);
    expect(isRealAvatarUrl("")).toBe(false);
    expect(isRealAvatarUrl("not a url")).toBe(false);
  });

  it("rejects Clerk's generated default image", () => {
    expect(isRealAvatarUrl(clerk({ type: "default", iid: "ins_1", rid: "user_1", initials: "YS" }))).toBe(false);
  });

  it("accepts Clerk uploaded/OAuth images", () => {
    expect(isRealAvatarUrl(clerk({ type: "proxy", src: "https://images.clerk.dev/uploaded/img_1" }))).toBe(true);
  });

  it("rejects a hashless gravatar mystery person, accepts real photos", () => {
    expect(isRealAvatarUrl("https://www.gravatar.com/avatar?d=mp")).toBe(false);
    expect(isRealAvatarUrl("https://www.gravatar.com/avatar/abc123?d=mp")).toBe(true);
    expect(isRealAvatarUrl("https://cdn.example.com/me.jpg")).toBe(true);
  });
});

describe("initialsFromName", () => {
  it("takes first and last word initials", () => {
    expect(initialsFromName("Ana de Souza")).toBe("AS");
    expect(initialsFromName("cher")).toBe("C");
    expect(initialsFromName("  ")).toBe("?");
  });
});
