const DIRECTORY_JOIN_FORM_ID = '8sFlvrVlDC'
const SMARTSUITE_FORM_BASE = `https://form.smartsuite.com/s4tmc086/${DIRECTORY_JOIN_FORM_ID}`

/** Post-submit landing page (SmartSuite `redirect` query param). */
export const DIRECTORY_JOIN_THANK_YOU_PATH = '/nomad_directory/thank-you/'

export function directoryJoinThankYouUrl(site: URL | string = 'https://nomad-magazine.com/'): string {
  return new URL(DIRECTORY_JOIN_THANK_YOU_PATH, site).href
}

/** SmartSuite hosted form; opens in a new tab from site CTAs. */
export function directoryJoinFormUrl(site: URL | string = 'https://nomad-magazine.com/'): string {
  const redirect = encodeURIComponent(directoryJoinThankYouUrl(site))
  return `${SMARTSUITE_FORM_BASE}?redirect=${redirect}`
}