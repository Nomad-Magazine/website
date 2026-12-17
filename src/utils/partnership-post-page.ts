import type { SupabaseClient } from '@supabase/supabase-js'
import {
  loadWorkspace,
  textField,
  workspaceError,
  type WorkspaceListing,
  type WorkspacePost,
} from './directory-workspace'
import { partnershipCanRenew } from './directory-partnership'

export type PartnershipIntroRow = {
  id: string
  post_id: string
  requester_name: string
  requester_email: string
  requester_company: string
  message: string
  created_at: string
}

export async function partnershipPostPage(client: SupabaseClient, request: Request) {
  const url = new URL(request.url)
  let listings: WorkspaceListing[] = []
  let posts: WorkspacePost[] = []
  let intros: PartnershipIntroRow[] = []
  let selected: WorkspacePost | undefined
  let error = ''
  let values: Record<string, string> = { type: 'barter' }
  let listingId = url.searchParams.get('listing') || ''
  let redirect = ''

  try {
    const workspace = await loadWorkspace(client)
    listings = workspace.listings
    posts = workspace.posts.filter((post) => post.kind === 'partnership')
    const id = url.searchParams.get('id')
    selected = posts.find((post) => post.id === id)
    if (id && !selected) throw new Error('Submission not found or not owned by this account.')
    values = { type: 'barter', ...(selected?.draft || {}) }
    listingId = selected?.listing_id || listingId || listings[0]?.id || ''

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

    if (request.method === 'POST') {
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

  return { listings, posts, selected, listingId, values, error, saved: url.searchParams.has('saved'), redirect, intros }
}
