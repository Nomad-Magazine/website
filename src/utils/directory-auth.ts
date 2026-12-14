import type { AstroCookies } from 'astro'
import type { SupabaseClient } from '@supabase/supabase-js'
import { directoryReturnTo } from './directory-votes'

const returnCookie = 'nomad-directory-return'
const callbackPath = '/auth/callback/'

export async function sendDirectoryLogin(supabase: SupabaseClient, cookies: AstroCookies, url: URL, email: string) {
  // Supabase matches the entire redirect URL. Keep it identical to the allowed callback;
  // the same-browser PKCE flow carries the destination in an HttpOnly cookie instead.
  const result = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: new URL(callbackPath, url.origin).href, shouldCreateUser: true },
  })
  if (!result.error) {
    cookies.set(returnCookie, directoryReturnTo(url.searchParams.get('next')), {
      path: callbackPath,
      httpOnly: true,
      secure: url.protocol === 'https:',
      sameSite: 'lax',
      maxAge: 3600,
    })
  }
  return result
}

export function consumeDirectoryReturn(cookies: AstroCookies, url: URL) {
  // Continue supporting existing token-hash links with an explicit next parameter.
  const next = directoryReturnTo(url.searchParams.get('next') ?? cookies.get(returnCookie)?.value ?? null)
  cookies.delete(returnCookie, { path: callbackPath })
  return next
}

/** Vote-email confirm returns to a category/country/continent slug, not owner console or main index vote page. */
export function isDirectoryVoteEmailReturn(next: string): boolean {
  try {
    const path = new URL(next, 'https://nomad-magazine.com').pathname
    if (!path.startsWith('/nomad_directory/')) return false
    if (path === '/nomad_directory/' || path.startsWith('/nomad_directory/vote')) return false
    return path.split('/').filter(Boolean).length >= 2
  } catch {
    return false
  }
}

export function isAddListingAuthReturn(next: string): boolean {
  try {
    return new URL(next, 'https://nomad-magazine.com').pathname === '/nomad-directory-add/'
  } catch {
    return false
  }
}

/** Supabase PKCE fails when the email link opens in another browser/device than the one that requested the OTP. */
export function isPkceVerifierError(message: string): boolean {
  return /pkce|code verifier/i.test(message)
}

/** @deprecated Prefer isPkceVerifierError — kept for existing vote-email call sites and tests. */
export function isVoteEmailPkceError(message: string): boolean {
  return isPkceVerifierError(message)
}

export function directoryVoteCrossDeviceNoticeUrl(next: string, origin: string): string {
  const url = new URL(next, origin)
  url.searchParams.set('vote_email_notice', 'cross_device')
  return url.pathname + url.search + url.hash
}

/** Friendly screen on the add-listing wizard when the verify link opened without the PKCE verifier / draft. */
export function directoryAddCrossBrowserNoticeUrl(): string {
  return '/nomad-directory-add/?auth_notice=cross_browser'
}

/** Friendly screen on the owner login page (never surface raw PKCE developer errors). */
export function directoryOwnerLoginCrossBrowserNoticeUrl(next: string): string {
  const params = new URLSearchParams({ auth_notice: 'cross_browser' })
  if (next && next !== '/console/') params.set('next', next)
  return `/nomad-directory-edit/?${params}`
}

export const DIRECTORY_ADD_CROSS_BROWSER_COPY =
  "Go back to the browser or device where you started, tap Resend code, then enter the new 6-digit code. Opening the link here used up the code from that email."

export const DIRECTORY_OWNER_LOGIN_CROSS_BROWSER_COPY =
  'Go back to the browser or device where you started, or enter your email below and tap Resend login link to get a new one. Opening the link here used up the previous login email.'

/** Shown when email OTP verify fails — Supabase uses the same error for wrong and expired codes. */
export const DIRECTORY_EMAIL_OTP_FAILED_COPY =
  "That code didn't work. Check it, or tap Resend code to get a new one."
