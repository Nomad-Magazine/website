import { serviceClient } from '~/utils/directory-vote-cast'

/** Resolve owner inbox emails for admin review only (auth.users via service role). */
export async function resolveDirectoryOwnerEmails(ownerIds: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ownerIds.map((id) => id.trim()).filter(Boolean))]
  const emails = new Map<string, string>()
  if (!unique.length) return emails

  await Promise.all(
    unique.map(async (ownerId) => {
      try {
        const { data, error } = await serviceClient().auth.admin.getUserById(ownerId)
        if (error) {
          console.error('[DIRECTORY] Owner email lookup failed', ownerId, error.message)
          return
        }
        const email = data.user?.email?.trim()
        if (email) emails.set(ownerId, email)
      } catch (err) {
        console.error('[DIRECTORY] Owner email lookup error', ownerId, err instanceof Error ? err.message : err)
      }
    }),
  )

  return emails
}
