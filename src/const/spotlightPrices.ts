/**
 * Directory Spotlight / sponsorship Checkout Price IDs.
 * Not secrets — baked into the repo so deploy does not depend on GitHub Actions secrets.
 *
 * Product: Nomad Directory — Sponsored Listing (prod_VihWzzZ2YiBP8X).
 * Do NOT use Payment Link product prices (prod_VjIORlwxtmjshv / price_1UtTso… / price_1UtTsp…).
 */
export const SPOTLIGHT_CHECKOUT_PRODUCT_ID = 'prod_VihWzzZ2YiBP8X'

/** New checkout Prices (€9 / month, €90 / year). */
export const SPOTLIGHT_PRICE_MONTHLY = 'price_1UtTseEJuUtwGv3RRUjDPlbX'
export const SPOTLIGHT_PRICE_YEARLY = 'price_1UtTsfEJuUtwGv3RJjPOZjJF'

/**
 * Legacy Checkout Prices still on existing subscribers (€19 / month, €190 / year).
 * Keep for webhook plan mapping only — never charge new checkouts with these.
 */
export const SPOTLIGHT_LEGACY_PRICE_MONTHLY = 'price_1UhG7gEJuUtwGv3RJ3bjQsvP'
export const SPOTLIGHT_LEGACY_PRICE_YEARLY = 'price_1UhG7gEJuUtwGv3RK743dtem'

export const SPOTLIGHT_MONTHLY_PRICE_IDS = [
  SPOTLIGHT_PRICE_MONTHLY,
  SPOTLIGHT_LEGACY_PRICE_MONTHLY,
] as const

export const SPOTLIGHT_YEARLY_PRICE_IDS = [
  SPOTLIGHT_PRICE_YEARLY,
  SPOTLIGHT_LEGACY_PRICE_YEARLY,
] as const
