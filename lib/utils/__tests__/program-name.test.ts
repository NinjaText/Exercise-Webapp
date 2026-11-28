import { describe, it, expect } from 'vitest'
import { stripCopySuffix, clientProgramName } from '../program-name'

describe('stripCopySuffix', () => {
  it('removes a trailing " (Copy)"', () => {
    expect(stripCopySuffix('Knee Rehab (Copy)')).toBe('Knee Rehab')
  })

  it('removes stacked suffixes from copies of copies', () => {
    expect(stripCopySuffix('Knee Rehab (Copy) (Copy)')).toBe('Knee Rehab')
  })

  it('leaves names without the suffix alone, including "(Copy)" mid-name', () => {
    expect(stripCopySuffix('Knee Rehab')).toBe('Knee Rehab')
    expect(stripCopySuffix('Knee (Copy) Rehab')).toBe('Knee (Copy) Rehab')
  })

  it('never returns an empty string', () => {
    expect(stripCopySuffix('(Copy)')).toBe('(Copy)')
  })
})

describe('clientProgramName', () => {
  it('handles missing names', () => {
    expect(clientProgramName(null)).toBe('')
    expect(clientProgramName(undefined)).toBe('')
  })

  it('strips the suffix', () => {
    expect(clientProgramName('Base Build (Copy)')).toBe('Base Build')
  })
})
