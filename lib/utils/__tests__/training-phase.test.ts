import { describe, it, expect } from 'vitest'
import { humanizeTrainingPhases } from '../training-phase'

describe('humanizeTrainingPhases', () => {
  it('rewrites underscored phase enums anywhere in prose', () => {
    expect(humanizeTrainingPhases('Weeks 1-2 are BASE_BUILD, then GENERAL_FITNESS.')).toBe(
      'Weeks 1-2 are Base Build, then General Fitness.'
    )
    expect(humanizeTrainingPhases('EARLY_REHAB focus')).toBe('Early Rehab focus')
  })

  it('rewrites bare enums only in the "<PHASE> phase/week" pattern', () => {
    expect(humanizeTrainingPhases('A BUILD phase then a PEAK week and TAPER block')).toBe(
      'A Build phase then a Peak week and Taper block'
    )
    expect(humanizeTrainingPhases('BUILD strength')).toBe('BUILD strength')
  })

  it('passes empty values through', () => {
    expect(humanizeTrainingPhases('')).toBe('')
    expect(humanizeTrainingPhases(null)).toBeNull()
    expect(humanizeTrainingPhases(undefined)).toBeUndefined()
  })
})
