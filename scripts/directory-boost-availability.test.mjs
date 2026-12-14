import { describe, expect, test } from 'bun:test'
import {
  boostAvailabilityFromOccupied,
  featuredSpotsLeftLabel,
} from '../src/utils/directory-boost-availability.ts'

describe('boostAvailabilityFromOccupied', () => {
  test('reports spots left under the 4-cap', () => {
    expect(boostAvailabilityFromOccupied(0)).toEqual({
      sold_out: false,
      max: 4,
      occupied: 0,
      spots_left: 4,
    })
    expect(boostAvailabilityFromOccupied(1)).toEqual({
      sold_out: false,
      max: 4,
      occupied: 1,
      spots_left: 3,
    })
    expect(boostAvailabilityFromOccupied(4)).toEqual({
      sold_out: true,
      max: 4,
      occupied: 4,
      spots_left: 0,
    })
  })

  test('clamps over-cap occupied counts', () => {
    expect(boostAvailabilityFromOccupied(9).occupied).toBe(4)
    expect(boostAvailabilityFromOccupied(-2).occupied).toBe(0)
  })
})

describe('featuredSpotsLeftLabel', () => {
  test('formats live scarcity copy', () => {
    expect(featuredSpotsLeftLabel(4)).toBe('4 of 4 spots left')
    expect(featuredSpotsLeftLabel(1)).toBe('1 of 4 spots left')
    expect(featuredSpotsLeftLabel(0)).toBe('0 of 4 spots left')
  })
})
