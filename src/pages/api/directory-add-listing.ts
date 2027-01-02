import type { APIRoute } from 'astro'
import { createSupabaseServerClient } from '~/utils/supabase-server'
import { DIRECTORY_EMAIL_OTP_FAILED_COPY, sendDirectoryLogin } from '~/utils/directory-auth'
import { notifyAdminBoostWaitlist, notifyAdminListingSubmitted } from '~/utils/directory-console-notify'
import { upsertBoostWaitlistEntry } from '~/utils/directory-boost-waitlist-store'
import { createListing, DIRECTORY_CATEGORIES } from '~/utils/smartsuite-directory'
import { textField, uploadListingLogo, uploadListingScreenshot, workspaceError } from '~/utils/directory-workspace'
import {
  ADD_LISTING_BOOST_PLANS,
  addListingBoostNote,
  addListingBoostWaitlistNote,
  addListingPayload,
  emptyAddListing,
  normalizeEmailOtp,
  validateAddListing,
  type AddListingBoost,
  type AddListingValues,
} from '~/utils/directory-add-listing'
import { sponsoredSalesCapReached } from '~/utils/directory-boost-checkout'
import { serviceClient } from '~/utils/directory-vote-cast'
import {
  isValidBoostPlan,
  mapListingToSmartSuiteFields,
  requireSubmittedLogo,
} from '~/utils/directory-smartsuite-sync'
import { attachLegacyIdAsService } from '~/utils/directory-smartsuite-publish'
import { subscribeToNewsletter } from '~/utils/bento'
import { env } from 'cloudflare:workers'
import {
  DIRECTORY_PUBLISH_FEE_CONFIG,
  DIRECTORY_PUBLISH_FEE_ENABLED_ENV,
  isDirectoryPublishFeeEnabled,
  readPublishFeeTiersEnabledFromEnv,
  requiresFeaturedProfilePayment,
  requiresPublishFee,
} from '~/utils/directory-publish-fee'
import { setListingAwaitingPublishFee } from '~/utils/directory-publish-fee-store'

function publishFeeRuntimeConfig() {
  const envRecord = env as unknown as Record<string, string | undefined>
  const enabled = isDirectoryPublishFeeEnabled(envRecord[DIRECTORY_PUBLISH_FEE_ENABLED_ENV])
  const tiersEnabled = readPublishFeeTiersEnabledFromEnv(envRecord)
  return { ...DIRECTORY_PUBLISH_FEE_CONFIG, enabled, tiersEnabled }
}

export const prerender = false

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })

const categories = DIRECTORY_CATEGORIES.map((category) => category.label)
const addPage = '/nomad-directory-add/'

function logoFileFromForm(value: FormDataEntryValue | null): File | null {
  return value instanceof File && value.size > 0 ? value : null
}

/**
 * Public add-listing wizard backend.
 * intent=send-link: emails a sign-in link (and OTP when the Auth template includes {{ .Token }}) that returns to the wizard.
 * intent=verify-otp: confirms the 6-digit email code in this browser (avoids cross-browser PKCE loss).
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

  if (intent === 'verify-otp') {
    const email = textField(form, 'email').toLowerCase()
    const token = normalizeEmailOtp(textField(form, 'token'))
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Enter a valid email address.' }, 400)
    if (!token) return json({ error: 'Enter the 6-digit code from your email.' }, 400)
    const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' })
    if (error) {
      return json({ error: DIRECTORY_EMAIL_OTP_FAILED_COPY }, 400)
    }
    return json({ ok: true })
  }

  if (intent === 'submit') {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user || !user.email_confirmed_at) return json({ error: 'Verify your email first.', code: 'signed_out' }, 401)
    const boostRaw = textField(form, 'boost') || 'free'
    if (!isValidBoostPlan(boostRaw)) {
      return json({ error: 'Choose a listing option.', errors: { boost: 'Choose a listing option.' } }, 400)
    }
    const values: AddListingValues = {
      ...emptyAddListing,
      ...Object.fromEntries((['title', 'category', 'website', 'description', 'location', 'special_offer'] as const).map((key) => [key, textField(form, key)])),
      boost: boostRaw as AddListingBoost,
      contact_first_name: textField(form, 'contact_first_name'),
      contact_last_name: textField(form, 'contact_last_name'),
      newsletter_opt_in: textField(form, 'newsletter_opt_in') === 'true',
    }
    const errors = validateAddListing(values, categories, undefined, { hasLogo: Boolean(logoFileFromForm(form.get('logo'))) })
    const firstError = Object.values(errors)[0]
    if (firstError) return json({ error: firstError, errors }, 400)
    try {
      const logoFile = logoFileFromForm(form.get('logo'))
      const image = (await uploadListingLogo(supabase, user.id, logoFile)) || ''
      const logoError = requireSubmittedLogo(image)
      if (logoError) return json({ error: logoError, errors: { logo: logoError } }, 400)
      const screenshotFile = logoFileFromForm(form.get('screenshot'))
      const screenshot = (await uploadListingScreenshot(supabase, user.id, screenshotFile)) || ''
      const payload = addListingPayload(values, image, screenshot)
      const contactFirstName = values.contact_first_name.trim()
      const contactLastName = values.contact_last_name.trim()
      // Test 4: gated creates stay draft until the €19 publish fee is paid.
      // Test 5: basic is free (pending); Featured Profile add-on holds draft until €19 is paid.
      const feeConfig = publishFeeRuntimeConfig()
      const publishTierRaw = textField(form, 'publish_tier')
      const needsFeaturedPayment = requiresFeaturedProfilePayment({
        publishTier: publishTierRaw,
        hadPublished: false,
        config: feeConfig,
      })
      const needsPublishFee =
        needsFeaturedPayment ||
        requiresPublishFee({
          category: values.category,
          isNewListing: true,
          hadPublished: false,
          config: feeConfig,
        })
      const submitForReview = !needsPublishFee

      // Prefer full RPC signature; fall back through older overloads still present in some environments.
      let listingId: string | null = null
      let saveError: any = null

      const fullRpc = await supabase.rpc('directory_save_listing', {
        p_id: null,
        p_payload: payload,
        p_submit: submitForReview,
        p_version: 0,
        p_contact_first_name: contactFirstName,
        p_contact_last_name: contactLastName,
        p_newsletter_opt_in: values.newsletter_opt_in,
        p_boost_plan: values.boost,
      })

      if (fullRpc.error && (/unknown parameter|does not exist|PGRST202|Could not find the function/i.test(String(fullRpc.error.message)) || /PGRST202/i.test(String(fullRpc.error.code)))) {
        const midRpc = await supabase.rpc('directory_save_listing', {
          p_id: null,
          p_payload: payload,
          p_submit: submitForReview,
          p_version: 0,
          p_contact_first_name: contactFirstName,
          p_contact_last_name: contactLastName,
          p_newsletter_opt_in: values.newsletter_opt_in,
        })
        if (midRpc.error && (/unknown parameter|does not exist|PGRST202|Could not find the function/i.test(String(midRpc.error.message)) || /PGRST202/i.test(String(midRpc.error.code)))) {
          const contactRpc = await supabase.rpc('directory_save_listing', {
            p_id: null,
            p_payload: payload,
            p_submit: submitForReview,
            p_version: 0,
            p_contact_first_name: contactFirstName,
            p_contact_last_name: contactLastName,
          })
          if (contactRpc.error && (/unknown parameter|does not exist|PGRST202|Could not find the function/i.test(String(contactRpc.error.message)) || /PGRST202/i.test(String(contactRpc.error.code)))) {
            const oldRpc = await supabase.rpc('directory_save_listing', {
              p_id: null,
              p_payload: payload,
              p_submit: submitForReview,
              p_version: 0,
            })
            listingId = oldRpc.data
            saveError = oldRpc.error
          } else {
            listingId = contactRpc.data
            saveError = contactRpc.error
          }
        } else {
          listingId = midRpc.data
          saveError = midRpc.error
        }
      } else {
        listingId = fullRpc.data
        saveError = fullRpc.error
      }

      if (saveError) throw saveError

      if (needsPublishFee && listingId) {
        try {
          await setListingAwaitingPublishFee(listingId, true)
        } catch (flagError) {
          console.error('[DIRECTORY] Failed to set awaiting_publish_fee', listingId, flagError)
          return json({ error: 'Could not prepare publish fee checkout. Please try again.' }, 500)
        }
      }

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

      // Push unpublished SmartSuite card immediately so cache syncs match by legacy_id (non-fatal).
      if (listingId && user.email) {
        try {
          const categoryValue = DIRECTORY_CATEGORIES.find((category) => category.label === payload.category)?.value || ''
          const fields = mapListingToSmartSuiteFields({
            draft: payload,
            categoryValue,
            contactFirstName,
            contactLastName,
            email: user.email,
            boostPlan: values.boost,
            newsletterOptIn: values.newsletter_opt_in,
            published: false,
            source: 'nomad-directory-add',
          })
          const created = await createListing(
            {
              title: fields.title,
              description: fields.description,
              website: fields.website,
              specialOffer: fields.specialOffer,
              categoryValue: fields.categoryValue,
              contactName: fields.contactName,
              email: fields.email,
              location: fields.location,
              notes: fields.notes,
              published: false,
            },
            { logo: logoFile },
          )
          if (created.ok && created.listing?.id) {
            try {
              // Service-role only — never call an authenticated RPC that could re-point another company's id.
              await attachLegacyIdAsService(listingId, created.listing.id)
            } catch (attachError) {
              console.error('[DIRECTORY] Failed to attach SmartSuite legacy_id', listingId, created.listing.id, attachError)
            }
          } else {
            console.error('[DIRECTORY] SmartSuite create on submit failed', listingId, created.error)
          }
        } catch (error) {
          console.error('[DIRECTORY] SmartSuite push on submit threw', listingId, error)
        }
      }

      let adminNote = addListingBoostNote(values.boost)
      const waitlistPlanRaw = textField(form, 'boost_waitlist_plan')
      const waitlistPlan =
        waitlistPlanRaw === 'yearly' || waitlistPlanRaw === 'monthly' ? waitlistPlanRaw : null
      let soldOut = false
      try {
        const { data: capRows } = await serviceClient()
          .from('directory_sponsorships')
          .select('status')
          .in('status', ['active', 'trialing'])
        soldOut = sponsoredSalesCapReached(capRows ?? [])
      } catch {
        soldOut = false
      }
      const waitlistOptIn = textField(form, 'boost_waitlist_opt_in') === 'true'
      if (values.boost === 'free' && waitlistOptIn && (waitlistPlan || soldOut) && listingId) {
        const preferred = waitlistPlan || 'yearly'
        const waitlistLine = addListingBoostWaitlistNote(preferred)
        adminNote = `${adminNote} ${waitlistLine}`
        try {
          await upsertBoostWaitlistEntry({
            listingId,
            ownerId: user.id,
            preferredPlan: preferred,
          })
        } catch (err) {
          console.error('[directory-waitlist] upsert on submit failed', {
            message: err instanceof Error ? err.message : 'unknown',
          })
        }
        if (user.email) {
          await notifyAdminBoostWaitlist({
            title: payload.title,
            ownerEmail: user.email,
            preferredPlan: `${ADD_LISTING_BOOST_PLANS[preferred].label} (${ADD_LISTING_BOOST_PLANS[preferred].price})`,
            note: waitlistLine,
            origin: url.origin,
          })
        }
      }
      // Unpaid gated drafts must not email/admin-queue until Stripe confirms payment.
      if (!needsPublishFee) {
        await notifyAdminListingSubmitted({
          title: payload.title,
          isNewListing: true,
          origin: url.origin,
          note: adminNote,
          ownerId: user.id,
          managedListingId: listingId ?? undefined,
        })
      }
      return json({
        ok: true,
        id: listingId,
        requires_publish_fee: needsPublishFee,
        requires_featured_profile: needsFeaturedPayment,
        publish_tier: needsFeaturedPayment ? 'featured_profile' : 'basic',
        category: values.category,
      })
    } catch (err) {
      return json({ error: workspaceError(err) }, 400)
    }
  }

  return json({ error: 'Invalid request.' }, 400)
}
