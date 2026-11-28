import { describe, it, expect, vi } from "vitest";

// The tracker imports Server Actions whose module graph now reaches
// `lib/email/branding` (server-only). Next swaps those for references in a
// real build; under Vitest the marker must be stubbed.
vi.mock("server-only", () => ({}));
// The wrapper itself refreshes the page after "Start today" reschedules the
// session, so the app router has to exist even for a static render.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
import { renderToStaticMarkup } from "react-dom/server";
import { WorkoutModeWrapper } from "../workout-mode-wrapper";

/**
 * Static-render smoke test for the workout mode-pick screen (the default
 * "pick" mode `WorkoutModeWrapper` renders before a tracker is chosen).
 *
 * `session` is typed `any` on the component, so a minimal fixture is enough
 * to reach the picker without needing a full WorkoutSessionV2 shape. Neither
 * `WorkoutSessionTracker` nor `WorkoutChecklistTracker` render in this mode.
 */

function makeSession() {
  return {
    status: "SCHEDULED",
    scheduledDate: new Date(),
    exerciseLogs: [],
    workout: {
      name: "Upper Body Strength",
      blocks: [
        {
          id: "block-1",
          type: "STRENGTH",
          name: "Main Block",
          rounds: 1,
          exercises: [
            {
              id: "ex-1",
              sets: [{ targetReps: 10 }, { targetReps: 10 }, { targetReps: 10 }],
              exercise: { name: "Goblet Squat", imageUrl: null, videoUrl: null, media: [] },
            },
          ],
        },
      ],
    },
  };
}

describe("WorkoutModeWrapper static render", () => {
  it("renders both mode options with no filled-primary Button on the pick screen", () => {
    const html = renderToStaticMarkup(<WorkoutModeWrapper session={makeSession()} />);

    expect(html).toContain("Quick Checklist");
    expect(html).toContain("Guided Workout");

    // Every exercise is previewable before starting, with its prescription.
    expect(html).toContain("Goblet Squat");
    expect(html).toContain("3 sets × 10 reps");

    // The mode-pick screen intentionally has no `variant="default"` Button —
    // both options are custom cards styled with the success/info roles (see
    // `workout-tokens.ts`'s WORKOUT_STATE.completed/current), not the
    // primary/brand color. This asserts that stays true rather than
    // asserting a filled-primary count that the current design doesn't have.
    const filledButtonMatches = html.match(/bg-primary text-primary-foreground/g) ?? [];
    expect(filledButtonMatches).toHaveLength(0);
  });

  it("shows a completed session as a record, with no way to start it again", () => {
    // Regression: re-running a completed session overwrote completedAt and
    // inflated "minutes exercised" by days.
    const session = {
      ...makeSession(),
      status: "COMPLETED",
      startedAt: new Date("2026-11-25T10:00:00.000Z"),
      completedAt: new Date("2026-11-25T10:41:00.000Z"),
      overallRPE: 7,
      overallNotes: "Felt strong",
      exerciseLogs: [{ blockExerciseId: "ex-1", status: "COMPLETED", setLogs: [] }],
    };
    const html = renderToStaticMarkup(<WorkoutModeWrapper session={session} />);

    expect(html).toContain("Completed");
    expect(html).toContain("Felt strong");
    expect(html).toContain("41 min");
    expect(html).toContain("1/1");
    expect(html).not.toContain("Quick Checklist");
    expect(html).not.toContain("Guided Workout");
    expect(html).not.toContain("Choose how to train");
  });

  it("offers to resume, and reports skipped exercises separately, when returning to an in-progress session", () => {
    const session = {
      ...makeSession(),
      status: "IN_PROGRESS",
      exerciseLogs: [
        {
          blockExerciseId: "ex-1",
          status: "SKIPPED",
          setLogs: [
            { setIndex: 0, actualReps: 0 },
            { setIndex: 1, actualReps: 0 },
            { setIndex: 2, actualReps: 0 },
          ],
        },
      ],
    };
    const html = renderToStaticMarkup(<WorkoutModeWrapper session={session} />);

    expect(html).toContain("0 of 1 done · 1 skipped — continuing");
    expect(html).toContain("Resume");
    expect(html).toContain("Pick up where you left off");
  });
});
