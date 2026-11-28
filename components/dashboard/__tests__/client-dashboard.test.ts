import { describe, it, expect, vi } from 'vitest'
vi.mock("@/actions/coaching-actions", () => ({ requestCoachingAction: vi.fn(), withdrawCoachingRequestAction: vi.fn() }));
vi.mock("@/actions/journal-actions", () => ({ saveTodaysReflectionEntryAction: vi.fn() }));
import { formatDayLabel, formatWorkoutMetaLine, countExercises } from '../client-dashboard'

describe('formatDayLabel', () => {
  // dayIndex is a weekday offset, not an ordinal — "Day 5" for a Friday workout
  // contradicted the program page's "Day 3" — so it never appears in the label.
  it('never numbers the day from a weekday-offset dayIndex', () => {
    expect(formatDayLabel({ dayIndex: 1, name: 'Upper Body + Shoulder Stability' })).toBe(
      'Upper Body + Shoulder Stability'
    )
    expect(formatDayLabel({ dayIndex: 2, name: 'Lower Body' })).toBe('Lower Body')
  })

  it('falls back to "Workout Session" when there is no workout', () => {
    expect(formatDayLabel(null)).toBe('Workout Session')
    expect(formatDayLabel(undefined)).toBe('Workout Session')
  })

  it('falls back to "Workout Session" when the workout has no name', () => {
    expect(formatDayLabel({ dayIndex: 0, name: null })).toBe('Workout Session')
  })

  it('returns just the name when there is no week index', () => {
    expect(formatDayLabel({ name: 'Mobility Flow' })).toBe('Mobility Flow')
  })

  it('composes "Week M: name" from a 0-indexed weekIndex', () => {
    expect(
      formatDayLabel({ weekIndex: 0, dayIndex: 1, name: 'Upper Body + Shoulder Stability' })
    ).toBe('Week 1: Upper Body + Shoulder Stability')
    expect(formatDayLabel({ weekIndex: 2, name: null })).toBe('Week 3: Workout Session')
  })
})

describe('formatWorkoutMetaLine', () => {
  it('includes duration when estimatedMinutes is set', () => {
    expect(formatWorkoutMetaLine(40, 10)).toBe('~40 min • 10 exercises')
  })

  it('uses singular "exercise" for a count of 1', () => {
    expect(formatWorkoutMetaLine(15, 1)).toBe('~15 min • 1 exercise')
  })

  it('omits duration when estimatedMinutes is null', () => {
    expect(formatWorkoutMetaLine(null, 8)).toBe('8 exercises')
  })

  it('omits duration when estimatedMinutes is undefined', () => {
    expect(formatWorkoutMetaLine(undefined, 8)).toBe('8 exercises')
  })
})

describe('countExercises', () => {
  it('sums exercises across all blocks', () => {
    expect(
      countExercises({
        blocks: [{ exercises: [{ id: '1' }, { id: '2' }] }, { exercises: [{ id: '3' }] }],
      })
    ).toBe(3)
  })

  it('returns 0 for a null/undefined workout', () => {
    expect(countExercises(null)).toBe(0)
    expect(countExercises(undefined)).toBe(0)
  })

  it('returns 0 for a workout with no blocks', () => {
    expect(countExercises({ blocks: [] })).toBe(0)
  })
})
