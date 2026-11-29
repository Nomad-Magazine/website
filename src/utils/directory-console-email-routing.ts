export const DEFAULT_DIRECTORY_EMAIL_TEST_TO = 'lera@nomadgossip.com'

export type DirectoryEmailEnv = {
  DIRECTORY_EMAIL_MODE?: string
  DIRECTORY_EMAIL_TEST_TO?: string
}

export function isDirectoryEmailLive(mode?: string): boolean {
  return mode?.trim().toLowerCase() === 'live'
}

/** Fail-safe: every console notification stays on Valeria's inbox until DIRECTORY_EMAIL_MODE=live. */
export function resolveConsoleNotificationRecipient(
  env: DirectoryEmailEnv,
  liveRecipient: string,
): { to: string; testMode: boolean } {
  if (isDirectoryEmailLive(env.DIRECTORY_EMAIL_MODE)) {
    return { to: liveRecipient.trim(), testMode: false }
  }
  const override = env.DIRECTORY_EMAIL_TEST_TO?.trim()
  const to =
    override && override.toLowerCase() !== 'live' ? override : DEFAULT_DIRECTORY_EMAIL_TEST_TO
  return { to, testMode: true }
}

export function applyDirectoryEmailSubject(subject: string, testMode: boolean): string {
  if (!testMode) return subject
  return subject.startsWith('[TEST] ') ? subject : `[TEST] ${subject}`
}