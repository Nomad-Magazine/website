/** Public step-by-step add-listing form (replaces the SmartSuite join form CTAs). */
export const DIRECTORY_JOIN_FORM_PATH = '/nomad-directory-add/'

/** Post-submit landing page kept for legacy confirmation redirects. */
export const DIRECTORY_JOIN_CONFIRMATION_PATH = '/nomad-directory-confirmation/'

export function directoryJoinConfirmationUrl(site: URL | string = 'https://nomad-magazine.com/'): string {
  return new URL(DIRECTORY_JOIN_CONFIRMATION_PATH, site).href
}

/** Alias kept for callers that named the post-submit URL “thank you”. */
export const directoryJoinThankYouUrl = directoryJoinConfirmationUrl

/** Add-listing form path used by site CTAs. */
export function directoryJoinFormUrl(_site: URL | string = 'https://nomad-magazine.com/'): string {
  return DIRECTORY_JOIN_FORM_PATH
}
