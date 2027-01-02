/** Shape of `src/data/homepage-hero-paid.json`. See `src/data/homepage-hero-paid.md`. */
export type HomepageHeroPaidSlot = {
  /** Directory listing id (`#listing-<id>`). */
  listingId: string
  /** Inclusive start date `YYYY-MM-DD` (UTC). */
  start: string
  /** Inclusive end date `YYYY-MM-DD` (UTC). */
  end: string
  /**
   * Optional short display name for the hero chip.
   * Use when the listing title is longer than the widest original slot footprint.
   */
  label?: string
}

export type HomepageHeroPaidFile = {
  slots: HomepageHeroPaidSlot[]
}
