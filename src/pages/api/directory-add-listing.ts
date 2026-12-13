import type { APIRoute } from 'astro'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import { sendDirectoryLogin } from '~/utils/directory-auth'
import { notifyAdminListingSubmitted } from '~/utils/directory-console-notify'
import { DIRECTORY_CATEGORIES } from '~/utils/smartsuite-directory'
import { textField, uploadListingLogo, workspaceError } from '~/utils/directory-workspace'
import {
  addListingBoostNote,
  addListingPayload,
  emptyAddListing,
  validateAddListing,
  type AddListingBoost,
  type AddListingValues,
} from '~/utils/directory-add-listing'
import { subscribeToNewsletter } from '~/utils/bento'

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

const categories = DIRECTORY_CATEGORIES.map((category) => category.label)
const addPage = '/nomad-directory-add/'

/**
 * Public add-listing wizard backend.
 * intent=send-link: emails a sign-in link that returns to the wizard, which then submits the saved form.
 * intent=submit: signed-in, verified owners only; saves the listing as pending through the same RPC and admin email as the console form.
 */
export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ error: 'Invalid request origin.' }, 403)
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }
  const supabase = createSupabaseServerClient(request, cookies)
  const intent = textField(form, 'intent')

  if (intent === 'send-link') {
    const email = textField(form, 'email').toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Enter a valid email address.' }, 400)
    const loginUrl = new URL(addPage, url.origin)
    loginUrl.searchParams.set('next', addPage + '?verified=1')
    const { error } = await sendDirectoryLogin(supabase, cookies, loginUrl, email)
    if (error) {
      const message = /invalid format|unable to validate email/i.test(error.message) ? 'Enter a valid email address.' : error.message
      return json({ error: message }, 400)
    }
    return json({ ok: true })
  }

  if (intent === 'submit') {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user || !user.email_confirmed_at) return json({ error: 'Verify your email first.', code: 'signed_out' }, 401)
    const values: AddListingValues = {
      ...emptyAddListing,
      ...Object.fromEntries((['title', 'category', 'website', 'description', 'location', 'special_offer'] as const).map((key) => [key, textField(form, key)])),
      boost: (textField(form, 'boost') || 'free') as AddListingBoost,
      contact_first_name: textField(form, 'contact_first_name'),
      contact_last_name: textField(form, 'contact_last_name'),
      newsletter_opt_in: textField(form, 'newsletter_opt_in') === 'true',
    }
    const errors = validateAddListing(values, categories)
    const firstError = Object.values(errors)[0]
    if (firstError) return json({ error: firstError, errors }, 400)
    try {
      const image = (await uploadListingLogo(supabase, user.id, form.get('logo'))) || ''
      const payload = addListingPayload(values, image)
      const contactFirstName = values.contact_first_name.trim()
      const contactLastName = values.contact_last_name.trim()
      
      // Try new RPC signature with newsletter opt-in; fall back to old signature if function not yet updated
      let listingId: string | null = null
      let saveError: any = null
      
      const newRpcResult = await supabase.rpc('directory_save_listing', {
        p_id: null,
        p_payload: payload,
        p_submit: true,
        p_version: 0,
        p_contact_first_name: contactFirstName,
        p_contact_last_name: contactLastName,
        p_newsletter_opt_in: values.newsletter_opt_in,
      })
      
      if (newRpcResult.error && (/unknown parameter|does not exist|PGRST202|Could not find the function/i.test(String(newRpcResult.error.message)) || /PGRST202/i.test(String(newRpcResult.error.code)))) {
        // Try signature without newsletter_opt_in
        const midRpcResult = await supabase.rpc('directory_save_listing', {
          p_id: null,
          p_payload: payload,
          p_submit: true,
          p_version: 0,
          p_contact_first_name: contactFirstName,
          p_contact_last_name: contactLastName,
        })
        
        if (midRpcResult.error && (/unknown parameter|does not exist|PGRST202|Could not find the function/i.test(String(midRpcResult.error.message)) || /PGRST202/i.test(String(midRpcResult.error.code)))) {
          // Old function signature without contact names - save listing without them
          const oldRpcResult = await supabase.rpc('directory_save_listing', {
            p_id: null,
            p_payload: payload,
            p_submit: true,
            p_version: 0,
          })
          listingId = oldRpcResult.data
          saveError = oldRpcResult.error
        } else {
          listingId = midRpcResult.data
          saveError = midRpcResult.error
        }
      } else {
        listingId = newRpcResult.data
        saveError = newRpcResult.error
      }
      
      if (saveError) throw saveError
      
      // Subscribe to newsletter if opted in (fail-safe, awaited)
      if (values.newsletter_opt_in && user.email) {
        try {
          await subscribeToNewsletter({
            email: user.email,
            firstName: contactFirstName || undefined,
            tags: 'Nomad_directory_form',
            fields: {
              last_name: contactLastName || '',
              source: 'directory_listing',
              business_name: values.title.trim(),
            },
          })
        } catch (error) {
          console.error('[DIRECTORY] Newsletter subscription failed for', user.email, error)
        }
      }
      
      await notifyAdminListingSubmitted({
        title: payload.title,
        isNewListing: true,
        origin: url.origin,
        note: addListingBoostNote(values.boost),
      })
      return json({ ok: true, id: listingId })
    } catch (err) {
      return json({ error: workspaceError(err) }, 400)
    }
  }

  return json({ error: 'Invalid request.' }, 400)
}
