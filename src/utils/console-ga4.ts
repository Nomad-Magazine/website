/**
 * Console GA4 helpers. Never send tokens, codes or emails in page_location.
 */

/** Strip query (and keep path + hash) for /console/ page views. */
export function consoleGtagPageFields(
  href: string,
): { page_path: string; page_location: string } {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return { page_path: '/console/', page_location: 'https://nomad-magazine.com/console/' }
  }
  const pagePath = `${url.pathname}${url.hash || ''}`
  return {
    page_path: pagePath,
    page_location: `${url.origin}${pagePath}`,
  }
}
