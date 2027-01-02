export const SPONSORED_HIGHLIGHT_OFFER = {
  name: 'Sponsored Highlight',
  description:
    'Featured placement in the Digital Nomad Directory block on the homepage and in the Spotlight row on the directory page.',
  placements: [
    {
      label: 'Homepage',
      imageSrc: '/images/sponsored-highlight/preview-homepage.webp',
      alt: 'Homepage Digital Nomad Directory section with featured spotlight listings in a horizontal carousel',
    },
    {
      label: 'Directory',
      imageSrc: '/images/sponsored-highlight/preview-directory.webp',
      alt: 'Nomad Directory page Spotlight on the directory row with featured and sponsored listings',
    },
  ],
  monthly: {
    priceDisplay: '€9',
    periodLabel: '/month',
    // Payment Link bills the €9/mo Stripe Price (price_1UtTsoEJuUtwGv3RcrCSsdqs).
    checkoutUrl: 'https://pay.nomad-magazine.com/b/eVq5kD3w1aLNewSf0l8bS0V',
    buyLabel: 'Buy monthly',
  },
  annual: {
    priceDisplay: '€90',
    periodLabel: '/year',
    // Payment Link bills the €90/yr Stripe Price (price_1UtTspEJuUtwGv3R5sDbKMFc).
    checkoutUrl: 'https://pay.nomad-magazine.com/b/7sY4gz9UpcTV1K66tP8bS0W',
    buyLabel: 'Buy annual',
    savingsNote: '2 months free',
  },
} as const