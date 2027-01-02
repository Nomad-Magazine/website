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
    // Payment Link must bill the new €9/mo Stripe Price (see STRIPE_PRICE_MONTHLY).
    checkoutUrl: 'https://pay.nomad-magazine.com/b/cNidR9eaF0792Oag4p8bS0Q',
    buyLabel: 'Buy monthly',
  },
  annual: {
    priceDisplay: '€90',
    periodLabel: '/year',
    // Payment Link must bill the new €90/yr Stripe Price (see STRIPE_PRICE_YEARLY).
    checkoutUrl: 'https://pay.nomad-magazine.com/b/fZudR94A5bPRcoKaK58bS0S',
    buyLabel: 'Buy annual',
    savingsNote: '2 months free',
  },
} as const