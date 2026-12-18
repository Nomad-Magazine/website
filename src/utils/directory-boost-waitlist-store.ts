import { serviceClient } from './directory-vote-cast'
import type { BoostWaitlistPlan } from './directory-boost-waitlist'

/** Upsert waitlist interest. Resets notified_at when the owner re-opts in after a prior notify. */
export async function upsertBoostWaitlistEntry(options: {
  listingId: string
  ownerId: string
  preferredPlan: BoostWaitlistPlan
}): Promise<void> {
  const { error } = await serviceClient().from('directory_boost_waitlist').upsert(
    {
      listing_id: options.listingId,
      owner_id: options.ownerId,
      preferred_plan: options.preferredPlan,
      notified_at: null,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'listing_id' },
  )
  if (error) throw error
}
