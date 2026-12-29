import { getSupabaseConfig } from './supabase-config'
export function directoryImageUrl(value: string): string {
  if (!value.startsWith('storage://')) return value
  return `${getSupabaseConfig().url}/storage/v1/object/public/directory-owner-logos/${value.slice(10)}`
}
export async function readPublicDirectory<T>(
  name:
    | 'directory_public_listings'
    | 'directory_public_updates'
    | 'directory_vote_counts'
    | 'directory_public_awards'
    | 'directory_award_leaderboard'
    | 'directory_public_active_sponsorships'
    | 'directory_public_active_verified'
    | 'directory_owner_hidden_listing_ids'
    | 'directory_public_featured_profile'
    | 'directory_public_featured_profile_ids',
  args: Record<string, unknown> = {},
): Promise<T[]> {
  const { url, anonKey } = getSupabaseConfig()
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    console.error(`Directory RPC ${name} failed`, response.status, detail)
    throw new Error('Directory publication data is unavailable')
  }
  return (await response.json()) as T[]
}
export type PublicUpdate = { id: string; listing_id: string; listing_title: string; payload: { title: string; body: string; url: string }; published_at: string }
