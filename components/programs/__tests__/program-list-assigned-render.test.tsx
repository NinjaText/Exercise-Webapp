import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/programs",
  useSearchParams: () => search,
}));
vi.mock("@/actions/program-actions", () => ({}));
vi.mock("@/actions/collection-actions", () => ({}));

import { ProgramListClient } from "../program-list-client";

function program(id: string, name: string, status: string) {
  return {
    id,
    name,
    status,
    description: null,
    isTemplate: false,
    isGlobal: false,
    isPublic: false,
    updatedAt: new Date("2026-11-01"),
    createdAt: new Date("2026-10-01"),
    startDate: new Date("2026-10-01"),
    clientId: "client_1",
    trainer: { id: "t1", firstName: "Jane", lastName: "Doe" },
    client: { id: "client_1", firstName: "Casey", lastName: "Client", email: "c@example.com" },
    workouts: [],
    _count: { workouts: 0 },
    tags: [],
    activities: [],
    goals: [],
    bodyAreas: [],
  };
}

const programs = [
  program("p_active", "Running Plan", "ACTIVE"),
  program("p_archived", "Withdrawn Plan", "ARCHIVED"),
] as never;

describe("ProgramListClient — Assigned tab", () => {
  beforeEach(() => {
    search = new URLSearchParams();
  });

  it("hides archived client programs from All and counts them under their own chip", () => {
    search = new URLSearchParams("tab=programs");
    const html = renderToStaticMarkup(<ProgramListClient programs={programs} />);
    expect(html).toContain("Running Plan");
    expect(html).not.toContain("Withdrawn Plan");
    expect(html).toMatch(/Archived<span[^>]*>1<\/span>/);
  });

  it("labels an archived client program Archived (not Draft) under the Archived chip", () => {
    search = new URLSearchParams("tab=programs&status=ARCHIVED");
    const html = renderToStaticMarkup(<ProgramListClient programs={programs} />);
    expect(html).toContain("Withdrawn Plan");
    expect(html).not.toContain("Running Plan");
    expect(html).not.toContain(">Draft<");
  });
});
