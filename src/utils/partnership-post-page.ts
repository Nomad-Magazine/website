import type { SupabaseClient } from '@supabase/supabase-js'
import {
  loadWorkspace,
  textField,
  workspaceError,
  type WorkspaceListing,
  type WorkspacePost,
} from './directory-workspace'
import {
  filterMemberPartnerships,
  isDirectoryMember,
  isPartnershipNewForVisit,
  partnershipCanRenew,
  type MemberPartnership,
  type PartnershipPayload,
} from './directory-partnership'

export type PartnershipIntroRow = {
  id: string
  post_id: string
  requester_name: string
  requester_email: string
  requester_company: string
  message: string
  created_at: string
}

const MEMBER_GATE_ERROR =
  'The partnership feed is for Nomad Directory members. Once your listing is live in the directory, you can see and post invites.'

function normalizeFeedRows(rows: unknown[]): MemberPartnership[] {
  return (rows || []).map((row) => {
    const item = row as Record<string, unknown>
    const payload = (item.payload || {}) as PartnershipPayload
    return {
      id: String(item.id || ''),
      listing_id: String(item.listing_id || ''),
      listing_title: String(item.listing_title || ''),
      category: String(item.category || ''),
      image: String(item.image || ''),
      payload: {
        type: payload.type === 'affiliate' ? 'affiliate' : 'barter',
        headline: String(payload.headline || ''),
        offer: String(payload.offer || ''),
        looking_for: String(payload.looking_for || ''),
        commission: String(payload.commission || ''),
        url: String(payload.url || ''),
      },
      published_at: String(item.published_at || ''),
      expires_at: String(item.expires_at || ''),
      is_own: Boolean(item.is_own),
    }
  })
}

export async function partnershipPostPage(client: SupabaseClient, request: Request) {
  const url = new URL(request.url)
  let listings: WorkspaceListing[] = []
  let posts: WorkspacePost[] = []
  let intros: PartnershipIntroRow[] = []
  let feed: MemberPartnership[] = []
  let allFeed: MemberPartnership[] = []
  let selected: WorkspacePost | undefined
  let error = ''
  let values: Record<string, string> = { type: 'barter' }
  let listingId = url.searchParams.get('listing') || ''
  let redirect = ''
  let isMember = false
  let isAdmin = false
  let accountEmail = ''
  let defaultRequesterName = ''
  const feedType = (url.searchParams.get('type') || 'all').toLowerCase()
  const feedCategory = (url.searchParams.get('category') || 'all').trim()

  try {
    const {
      data: { user },
      error: userError,
    } = await client.auth.getUser()
    if (userError || !user) throw new Error('Sign in to manage your directory entries.')
    accountEmail = user.email || ''

    const { data: adminFlag } = await client.rpc('directory_is_admin')
    isAdmin = Boolean(adminFlag)

    const workspace = await loadWorkspace(client)
    listings = workspace.listings
    posts = workspace.posts.filter((post) => post.kind === 'partnership')

    const { data: memberFlag, error: memberError } = await client.rpc('directory_is_member')
    if (memberError) {
      // Fall back to local check if RPC is unavailable in older local fixtures.
      console.error('[partnership] membership rpc failed', { message: memberError.message })
      isMember = isDirectoryMember({ isAdmin, listings })
    } else {
      isMember = Boolean(memberFlag)
    }

    // No listing contact-name field today — leave blank; email comes from the account.
    defaultRequesterName = ''

    const id = url.searchParams.get('id')
    selected = posts.find((post) => post.id === id)
    if (id && !selected) throw new Error('Submission not found or not owned by this account.')
    values = { type: 'barter', ...(selected?.draft || {}) }
    listingId = selected?.listing_id || listingId || listings[0]?.id || ''

    if (isMember) {
      let lastSeenAt: string | null = null
      const { data: readRow, error: readError } = await client
        .from('directory_partnership_reads')
        .select('last_seen_at')
        .eq('user_id', user.id)
        .maybeSingle()
      if (readError) {
        console.error('[partnership] reads load failed', { message: readError.message })
      } else {
        lastSeenAt = readRow?.last_seen_at ? String(readRow.last_seen_at) : null
      }

      const { data: feedRows, error: feedError } = await client.rpc('directory_member_partnerships')
      if (feedError) {
        console.error('[partnership] feed load failed', { message: feedError.message })
      } else {
        allFeed = normalizeFeedRows((feedRows as unknown[]) || []).map((row) => ({
          ...row,
          is_new: isPartnershipNewForVisit(row, lastSeenAt),
        }))
        feed = filterMemberPartnerships(allFeed, {
          type: feedType,
          category: feedCategory,
        })
      }

      const postIds = posts.map((p) => p.id)
      if (postIds.length) {
        const { data: introRows, error: introError } = await client
          .from('directory_partnership_intros')
          .select('id, post_id, requester_name, requester_email, requester_company, message, created_at')
          .in('post_id', postIds)
          .order('created_at', { ascending: false })
          .limit(20)
        if (introError) {
          console.error('[partnership] intros load failed', { message: introError.message })
        } else {
          intros = (introRows as PartnershipIntroRow[]) || []
        }
      }

      // Mark seen after capturing which items were new for this visit.
      if (request.method !== 'POST') {
        const { error: markError } = await client.rpc('directory_partnership_mark_seen')
        if (markError) {
          console.error('[partnership] mark seen failed', { message: markError.message })
        }
      }
    }

    if (request.method === 'POST') {
      if (!isMember) throw new Error(MEMBER_GATE_ERROR)
      const form = await request.formData()
      const intent = textField(form, 'intent')
      const postId = textField(form, 'id')
      if (intent === 'withdraw') {
        if (!posts.some((post) => post.id === postId)) throw new Error('Submission unavailable')
        const result = await client.rpc('directory_withdraw_post', { p_id: postId })
        if (result.error) throw result.error
      } else if (intent === 'renew') {
        const post = posts.find((row) => row.id === postId)
        if (!post) throw new Error('Submission unavailable')
        if (!partnershipCanRenew(post.status, post.published_at ?? null)) {
          throw new Error('This invite cannot be renewed yet.')
        }
        const payload = { ...(post.published || post.draft) }
        const result = await client.rpc('directory_save_post', {
          p_id: post.id,
          p_listing_id: post.listing_id,
          p_kind: 'partnership',
          p_payload: payload,
          p_submit: true,
          p_version: post.version,
        })
        if (result.error) throw result.error
      } else {
        values = Object.fromEntries(
          Array.from(form.entries()).filter(([, value]) => typeof value === 'string'),
        ) as Record<string, string>
        listingId = textField(form, 'listing_id')
        const result = await client.rpc('directory_save_post', {
          p_id: postId || null,
          p_listing_id: listingId,
          p_kind: 'partnership',
          p_payload: values,
          p_submit: intent === 'submit',
          p_version: Number(form.get('version') || 0),
        })
        if (result.error) throw result.error
      }
      redirect = '/console/partnerships/?saved=1'
    }
  } catch (err) {
    error = workspaceError(err)
  }

  const categories = Array.from(
    new Set(
      allFeed
        .map((row) => row.category)
        .concat(feedCategory !== 'all' ? [feedCategory] : [])
        .filter(Boolean),
    ),
  ).sort((a, b) => a.localeCompare(b))

  return {
    listings,
    posts,
    selected,
    listingId,
    values,
    error,
    saved: url.searchParams.has('saved'),
    redirect,
    intros,
    feed,
    feedType: feedType === 'barter' || feedType === 'affiliate' ? feedType : 'all',
    feedCategory: feedCategory || 'all',
    feedCategories: categories,
    isMember,
    isAdmin,
    accountEmail,
    defaultRequesterName,
    memberGateMessage: MEMBER_GATE_ERROR,
  }
}
