import { SPOTLIGHT_MAX_SPONSORED } from './directory-spotlight'

export type BoostAvailabilityPayload = {
  sold_out: boolean
  max: number
  occupied: number
  spots_left: number
}

/** Derive public availability fields from occupied sales slots (same cap as checkout). */
export function boostAvailabilityFromOccupied(
  occupied: number,
  maxSpots = SPOTLIGHT_MAX_SPONSORED,
): BoostAvailabilityPayload {
  const safeOccupied = Math.max(0, Math.min(Math.floor(occupied), maxSpots))
  const spots_left = Math.max(0, maxSpots - safeOccupied)
  return {
    sold_out: spots_left === 0,
    max: maxSpots,
    occupied: safeOccupied,
    spots_left,
  }
}

/** Live scarcity line for sales surfaces, e.g. "3 of 4 spots left". */
export function featuredSpotsLeftLabel(spotsLeft: number, maxSpots = SPOTLIGHT_MAX_SPONSORED): string {
  const left = Math.max(0, Math.min(Math.floor(spotsLeft), maxSpots))
  if (left === 0) return `0 of ${maxSpots} spots left`
  return `${left} of ${maxSpots} spots left`
}
