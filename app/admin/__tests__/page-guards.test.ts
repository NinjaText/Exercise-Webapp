import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import path from "path";

/**
 * Every admin page must call requireSuperAdmin() itself, not rely on the
 * admin layout alone (layouts don't re-run on every navigation and are easy
 * to bypass by moving a route).
 */
function adminPages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "__tests__" ? [] : adminPages(full);
    return name === "page.tsx" ? [full] : [];
  });
}

describe("admin page guards", () => {
  const pages = adminPages(path.resolve(__dirname, ".."));

  it("finds the admin pages", () => {
    expect(pages.length).toBeGreaterThan(10);
  });

  it.each(pages.map((p) => [path.relative(process.cwd(), p), p]))("%s calls requireSuperAdmin()", (_, file) => {
    expect(readFileSync(file, "utf8")).toMatch(/await requireSuperAdmin\(\)/);
  });
});
