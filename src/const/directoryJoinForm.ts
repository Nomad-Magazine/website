const DIRECTORY_JOIN_FORM_ID = '8sFlvrVlDC'
const SMARTSUITE_FORM_BASE = `https://form.smartsuite.com/s4tmc086/${DIRECTORY_JOIN_FORM_ID}`

/** Post-submit landing page (SmartSuite `redirect` query param). */
export const DIRECTORY_JOIN_CONFIRMATION_PATH = '/nomad-directory-confirmation/'

export function directoryJoinConfirmationUrl(site: URL | string = 'https://nomad-magazine.com/'): string {
  return new URL(DIRECTORY_JOIN_CONFIRMATION_PATH, site).href
}

/** Alias kept for callers that named the post-submit URL “thank you”. */
export const directoryJoinThankYouUrl = directoryJoinConfirmationUrl

/** SmartSuite hosted form; opens in a new tab from site CTAs. */
export function directoryJoinFormUrl(site: URL | string = 'https://nomad-magazine.com/'): string {
  const redirect = encodeURIComponent(directoryJoinConfirmationUrl(site))
  return `${SMARTSUITE_FORM_BASE}?redirect=${redirect}`
}