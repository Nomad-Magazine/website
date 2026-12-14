import { describe, expect, test } from 'bun:test'
import { isListingPublicId } from '../src/utils/directory-sponsorship.ts'

describe('isListingPublicId', () => {
  test('accepts legacy and uuid-style ids', () => {
    expect(isListingPublicId('6857167d82358a0f5e038c3f')).toBe(true)
    expect(isListingPublicId('a1b2c3d4-e5f6-4789-a012-3456789abcde')).toBe(true)
  })

  test('rejects empty or unsafe values', () => {
    expect(isListingPublicId('')).toBe(false)
    expect(isListingPublicId('has spaces')).toBe(false)
    expect(isListingPublicId('<script>')).toBe(false)
    expect(isListingPublicId('x'.repeat(101))).toBe(false)
  })
})