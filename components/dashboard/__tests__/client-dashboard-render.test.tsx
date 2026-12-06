import { describe, it, expect, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/actions/coaching-actions", () => ({ requestCoachingAction: vi.fn(), withdrawCoachingRequestAction: vi.fn() }));
vi.mock("@/actions/journal-actions", () => ({ saveTodaysReflectionEntryAction: vi.fn() }));
import { renderToStaticMarkup } from "react-dom/server";
import { ClientDashboard } from "../client-dashboard";

/**
 * Static-render smoke test for the client dashboard's "Up next" states.
 *
 * The controller can't sign in as a CLIENT-role user in this environment, so
 * this exercises the three mutually-exclusive branches (today's workout /
 * future session / nothing scheduled) directly against a minimal fixture,
 * without a browser. `ClientDashboard` is a "use client" component built
 * entirely from a single render pass (no effects needed to produce this
 * markup), so `renderToStaticMarkup` is sufficient here.
 */

type DashboardProps = React.ComponentProps<typeof ClientDashboard>;
type Session = DashboardProps["upcomingSessions"][number];

// Scheduled dates are UTC-midnight calendar days (lib/utils/calendar-date.ts),
// and the viewer's day is passed in explicitly — a fixture built from the
// local `new Date()` broke whenever the local and UTC dates differed.
const TODAY = new Date(Date.UTC(2026, 8, 15));
const utcDay = (offsetDays: number) => new Date(Date.UTC(2026, 8, 15 + offsetDays));

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: "session-1",
    scheduledDate: TODAY,
    status: "SCHEDULED",
    workout: {
      name: "Upper Body Strength",
      dayIndex: 0,
      weekIndex: 0,
      estimatedMinutes: 45,
      blocks: [{ exercises: [{ id: "e1" }, { id: "e2" }] }],
    },
    ...overrides,
  };
}

const baseProps: DashboardProps = {
  firstName: "Jamie",
  viewerToday: TODAY,
  upcomingSessions: [],
  calendarSessions: [],
  currentStreak: 3,
  workoutsCompleted: 5,
  exercisesCompleted: 20,
  minutesExercised: 120,
  unreadTrainerMessage: null,
  resources: [
    {
      id: "res-1",
      name: "Morning Mobility",
      workoutCount: 4,
      estimatedMinutes: 15,
      tags: [],
      activities: [],
      goals: [],
      bodyAreas: [],
    },
  ],
  // Minimal shape matching `getInboxThreads`'s resolved rows — the inbox
  // card only reads these fields.
  inboxThreads: [] as unknown as DashboardProps["inboxThreads"],
};

describe("ClientDashboard static render", () => {
  it("renders today's workout in the Up next hero with a Start action", () => {
    const html = renderToStaticMarkup(
      <ClientDashboard {...baseProps} upcomingSessions={[makeSession()]} />
    );

    expect(html).toContain("Week 1: Upper Body Strength");
    expect(html).toContain("Start workout");
    expect(html).toContain("Today");
    expect(html).toContain('aria-label="Up next"');
    expect((html.match(/data-slot="section-card"/g) ?? []).length).toBe(3);
  });

  it("uses the workoutsCompleted fixture value on the Workouts completed stat", () => {
    const html = renderToStaticMarkup(
      <ClientDashboard {...baseProps} upcomingSessions={[makeSession()]} />
    );

    // StatCard renders the label (caption) above the value (spec §2.3).
    expect(html).toMatch(/>Workouts completed<\/p>\s*<p[^>]*>5<\/p>/);
  });

  it("renders a future session in the Up next hero with a Preview action", () => {
    const html = renderToStaticMarkup(
      <ClientDashboard
        {...baseProps}
        upcomingSessions={[makeSession({ id: "future-1", scheduledDate: utcDay(3) })]}
      />
    );

    expect(html).toContain("Week 1: Upper Body Strength");
    expect(html).toContain("Preview");
    expect(html).toContain('aria-label="Up next"');
    expect((html.match(/data-slot="section-card"/g) ?? []).length).toBe(3);
  });

  it("offers yesterday's still-open session as a catch-up with a Start action", () => {
    const html = renderToStaticMarkup(
      <ClientDashboard {...baseProps} upcomingSessions={[makeSession({ id: "late-1", scheduledDate: utcDay(-1) })]} />
    );

    expect(html).toContain("Catch up · Mon, Sep 14");
    expect(html).toContain("Start workout");
    expect(html).toContain('href="/sessions/late-1"');
  });

  it("prefers today's session over a still-open catch-up", () => {
    const html = renderToStaticMarkup(
      <ClientDashboard
        {...baseProps}
        upcomingSessions={[makeSession({ id: "late-1", scheduledDate: utcDay(-1) }), makeSession({ id: "today-1" })]}
      />
    );

    expect(html).toContain('href="/sessions/today-1"');
    expect(html).not.toContain("Catch up");
  });

  it("never offers Start on a day with no exercises", () => {
    const empty = makeSession({
      id: "empty-1",
      workout: { name: "Rest", dayIndex: 0, weekIndex: 0, estimatedMinutes: null, blocks: [] },
    });
    const html = renderToStaticMarkup(<ClientDashboard {...baseProps} upcomingSessions={[empty]} />);

    expect(html).not.toContain("Start workout");
    expect(html).toContain("Nothing scheduled right now");
  });

  it("puts the stat cards above the 'Up next' card", () => {
    const html = renderToStaticMarkup(
      <ClientDashboard {...baseProps} upcomingSessions={[makeSession()]} />
    );

    expect(html.indexOf("Current streak")).toBeGreaterThan(-1);
    expect(html.indexOf("Current streak")).toBeLessThan(html.indexOf("Up next"));
  });

  it("drops the program-progress, weekly-compliance and assessment sections but keeps the week strip", () => {
    const html = renderToStaticMarkup(
      <ClientDashboard {...baseProps} upcomingSessions={[makeSession()]} />
    );

    expect(html).not.toContain("Program progress");
    expect(html).not.toContain("This week");
    expect(html).not.toContain("Assessments");
    expect(html).toContain("Your week");
  });

  it("orders the page stats -> Up next -> Resources/Inbox -> week strip", () => {
    const html = renderToStaticMarkup(
      <ClientDashboard {...baseProps} upcomingSessions={[makeSession()]} />
    );

    const order = ["Current streak", "Up next", "Resources", "Inbox", "Your week"].map((label) =>
      html.indexOf(label)
    );

    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("gives Resources and Inbox a matching height so the row reads as a pair", () => {
    const html = renderToStaticMarkup(
      <ClientDashboard {...baseProps} upcomingSessions={[]} />
    );

    // Both cards stretch to the grid row's height rather than sitting at their
    // natural heights — a regression here is what makes the pair look ragged.
    // (`items-start` is deliberately not asserted against: PageHeader and
    // SectionCard's own header both use it for unrelated reasons.)
    expect((html.match(/data-slot="section-card"[^>]*\bh-full\b/g) ?? []).length).toBe(2);
  });

  it("gives the inbox the full width when the client has no resources", () => {
    const withResources = renderToStaticMarkup(
      <ClientDashboard {...baseProps} upcomingSessions={[]} />
    );
    const withoutResources = renderToStaticMarkup(
      <ClientDashboard {...baseProps} upcomingSessions={[]} resources={[]} />
    );

    expect(withResources).toContain("lg:grid-cols-2");
    expect(withResources).toContain("Morning Mobility");
    expect(withoutResources).not.toContain("lg:grid-cols-2");
    expect(withoutResources).not.toContain("Morning Mobility");
  });

  it("renders the empty state when nothing is scheduled", () => {
    const html = renderToStaticMarkup(<ClientDashboard {...baseProps} upcomingSessions={[]} />);

    expect(html).toContain("Nothing scheduled right now");
    // The empty "Up next" is a single compact row (not a section card) that
    // points the client to their programs.
    expect(html).toContain('href="/programs"');
    expect((html.match(/data-slot="section-card"/g) ?? []).length).toBe(3);
  });

  it("hides the Inbox card and trainer banner when messaging is off (club members)", () => {
    const html = renderToStaticMarkup(
      <ClientDashboard
        {...baseProps}
        showInbox={false}
        unreadTrainerMessage={{
          trainerId: "t1", trainerName: "Coach", preview: "hi", sentAt: new Date(), unreadCount: 1,
        }}
      />
    );

    expect(html).not.toContain("Inbox");
    expect(html).not.toContain("/messages");
    // Resources get the full width instead of sharing a row with nothing.
    expect(html).not.toContain("lg:grid-cols-2");
    expect(html).toContain("Morning Mobility");
  });

  it("keeps the Inbox by default (trainer-org clients unchanged)", () => {
    const html = renderToStaticMarkup(<ClientDashboard {...baseProps} />);
    expect(html).toContain("Inbox");
    expect(html).toContain('href="/messages"');
  });
});

describe("ClientDashboard coaching card", () => {
  it("renders nothing coaching-related without a view-model", () => {
    expect(renderToStaticMarkup(<ClientDashboard {...baseProps} />)).not.toContain("Coaching");
    expect(renderToStaticMarkup(<ClientDashboard {...baseProps} coaching={null} />)).not.toContain("Coaching");
  });

  it("renders the card when coaching is offered", () => {
    const html = renderToStaticMarkup(
      <ClientDashboard {...baseProps} coaching={{ status: null, priceLabel: "$49.00 / month" }} />
    );
    expect(html).toContain("Request coaching");
  });
});
