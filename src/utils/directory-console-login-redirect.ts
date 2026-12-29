import { directoryReturnTo } from './directory-votes'

/**
 * Build the signed-out /console/ → login redirect so UTMs and other query params
 * survive login via `next=` (post-auth return) and as top-level utm_* on the login
 * URL (GA4 reads landing-page query params; nested next= is ignored).
 */
export function unsignedConsoleHomeLoginRedirect(searchParams: URLSearchParams): string {
  const nextUrl = new URL('https://nomad-magazine.com/console/')
  for (const [key, value] of searchParams.entries()) {
    nextUrl.searchParams.append(key, value)
  }
  const nextPath = directoryReturnTo(nextUrl.pathname + nextUrl.search)
  const loginParams = new URLSearchParams({ next: nextPath })
  for (const [key, value] of searchParams.entries()) {
    if (/^utm_/i.test(key) && value.trim()) loginParams.append(key, value)
  }
  return `/nomad-directory-edit/?${loginParams}`
}

/** True when login `next` will land back on the owner console home (with optional query). */
export function isConsoleHomeReturnNext(next: string | null | undefined): boolean {
  const resolved = directoryReturnTo(next ?? null)
  try {
    const url = new URL(resolved, 'https://nomad-magazine.com')
    return url.pathname === '/console/' || url.pathname === '/console'
  } catch {
    return false
  }
}
