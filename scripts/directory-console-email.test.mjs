import { describe, expect, test } from 'bun:test'
import {
  buildAdminSubmissionEmail,
  buildAdminVisibilityEmail,
  buildOwnerApprovalEmail,
  buildOwnerBoostOverCapRefundEmail,
  buildOwnerChangesRequestedEmail,
  buildOwnerListingRejectedEmail,
  emailContentSanityCheck,
  escapeHtml,
} from '../src/utils/directory-console-email.ts'
import {
  DEFAULT_DIRECTORY_EMAIL_TEST_TO,
  applyDirectoryEmailSubject,
  resolveConsoleNotificationRecipient,
} from '../src/utils/directory-console-email-routing.ts'

describe('directory console email templates', () => {
  test('escapeHtml neutralizes markup', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;')
  })

  test('approval email for first publish', () => {
    const content = buildOwnerApprovalEmail({
      title: 'Cafe Nomad',
      firstPublish: true,
      directoryUrl: 'https://nomad-magazine.com/nomad_directory/',
      consoleUrl: 'https://nomad-magazine.com/console/',
    })
    expect(content.subject).toBe('Cafe Nomad is now live in the Nomad Directory')
    expect(content.text).toContain('Cafe Nomad is now live in the Nomad Directory.')
    expect(content.text).toContain('— Valeria')
    expect(content.text).toContain('https://nomad-magazine.com/console/boost/')
    expect(content.text).toContain(
      'Want more nomads to notice Cafe Nomad? Spotlight puts your project in one of 4 spots at the front of our homepage directory section and the Nomad Directory, with a direct link to your site. €9/month, or €90/year with 2 months free. Claim a Spotlight spot: https://nomad-magazine.com/console/boost/',
    )
    expect(content.html).toContain(
      'Want more nomads to notice Cafe Nomad? Spotlight puts your project in one of 4 spots at the front of our homepage directory section and the Nomad Directory, with a direct link to your site. €9/month, or €90/year with 2 months free. <a href="https://nomad-magazine.com/console/boost/">Claim a Spotlight spot</a>.',
    )
    expect(content.text).not.toMatch(/Get Featured|Sponsored Spotlight/)
    expect(content.html).not.toContain('Get Featured')
    expect(content.html).toContain('Claim a Spotlight spot')
    expect(content.text).toContain('https://nomad-magazine.com/console/badges/#featured')
    expect(content.html).toContain('https://nomad-magazine.com/console/badges/#featured')
    expect(content.text).toContain('Optional: add a Nomad Directory badge (award tile or compact bar) to your site')
    expect(content.html).not.toMatch(/great news/i)
    expect(content.html).not.toContain('Sponsored Spotlight')
    expect(content.text).not.toContain('Sponsored Spotlight')
    expect(content.text.toLowerCase()).not.toMatch(/\bseo\b|ranking|pagerank|ahrefs/)
    emailContentSanityCheck(content)
  })

  test('approval email for listing edit', () => {
    const content = buildOwnerApprovalEmail({
      title: 'Cafe Nomad',
      firstPublish: false,
      directoryUrl: 'https://nomad-magazine.com/nomad_directory/',
      consoleUrl: 'https://nomad-magazine.com/console/',
    })
    expect(content.subject).toBe('Cafe Nomad is updated in the Nomad Directory')
    expect(content.text).not.toContain('https://nomad-magazine.com/console/badges/#featured')
    emailContentSanityCheck(content)
  })

  test('approval email replaces upsell when Boost is already active', () => {
    const content = buildOwnerApprovalEmail({
      title: 'Cafe Nomad',
      firstPublish: true,
      boostActive: true,
      directoryUrl: 'https://nomad-magazine.com/nomad_directory/',
      consoleUrl: 'https://nomad-magazine.com/console/',
    })
    expect(content.text).toContain(
      'Your Spotlight spot is now active: Cafe Nomad is one of the 4 Sponsored listings on the homepage directory section and at the front of the Nomad Directory.',
    )
    expect(content.text).not.toContain('https://nomad-magazine.com/console/boost/')
    expect(content.text).not.toContain('€9/month')
    emailContentSanityCheck(content, { boostActive: true })
  })

  test('over-cap Boost refund email is honest about spots and refund', () => {
    const content = buildOwnerBoostOverCapRefundEmail({
      title: 'Cafe Nomad',
      consoleUrl: 'https://nomad-magazine.com/console/',
      refunded: true,
    })
    expect(content.text).toContain('filled up just before your payment')
    expect(content.text).toContain('full refund')
    expect(content.text).toContain('free listing')
    expect(content.text).toContain('— Valeria')
  })

  test('rejection email mentions publish fee refund only when it happened', () => {
    const base = {
      title: 'Cafe Nomad',
      feedback: 'Not a fit.',
      consoleUrl: 'https://nomad-magazine.com/console/',
    }
    const noRefund = buildOwnerListingRejectedEmail(base)
    expect(noRefund.text).not.toMatch(/€19 publish fee was refunded/i)
    expect(noRefund.text).not.toMatch(/Featured payment was fully refunded/i)

    const feeOnly = buildOwnerListingRejectedEmail({ ...base, publishFeeRefunded: true })
    expect(feeOnly.html).toContain('Your €19 publish fee was refunded in full.')
    expect(feeOnly.text).toContain('Your €19 publish fee was refunded in full.')
    expect(feeOnly.text).not.toMatch(/Featured payment was fully refunded/i)

    const both = buildOwnerListingRejectedEmail({
      ...base,
      publishFeeRefunded: true,
      boostRefunded: true,
    })
    expect(both.text).toContain('Your €19 publish fee was refunded in full.')
    expect(both.text).toContain('Your Featured payment was fully refunded.')
    expect(feeOnly.html).toContain('— Valeria')
    expect(feeOnly.text).not.toMatch(/\bboost\b/i)
  })

  test('changes requested email escapes feedback', () => {
    const content = buildOwnerChangesRequestedEmail({
      title: 'Cafe <Nomad>',
      feedback: 'Add <b>hours</b> to the description.',
      consoleUrl: 'https://nomad-magazine.com/console/',
    })
    expect(content.html).toContain('Cafe &lt;Nomad&gt;')
    expect(content.html).toContain('Add &lt;b&gt;hours&lt;/b&gt;')
    expect(content.text).toContain('— Valeria')
  })

  test('changes requested email says the update, not the listing, is waiting when already live', () => {
    const base = { title: 'Cafe Nomad', feedback: 'Add hours.', consoleUrl: 'https://nomad-magazine.com/console/' }
    const live = buildOwnerChangesRequestedEmail({ ...base, isLive: true })
    expect(live.text).toContain('before your update goes live')
    expect(live.html).toContain('before your update goes live')
    const fresh = buildOwnerChangesRequestedEmail(base)
    expect(fresh.text).toContain('before it can go live')
  })

  test('admin submission email types', () => {
    const edit = buildAdminSubmissionEmail({
      title: 'Workspace One',
      submissionType: 'Listing edit',
      reviewQueueUrl: 'https://nomad-magazine.com/console/admin/directory/',
    })
    expect(edit.text).toContain('Listing edit')
    const fresh = buildAdminSubmissionEmail({
      title: 'Workspace Two',
      submissionType: 'New listing',
      reviewQueueUrl: 'https://nomad-magazine.com/console/admin/directory/',
    })
    expect(fresh.text).toContain('New listing')
  })

  test('admin visibility email for hide and show', () => {
    const hide = buildAdminVisibilityEmail({
      title: 'Workspace One',
      action: 'hide',
      consoleUrl: 'https://nomad-magazine.com/console/',
      note: 'Boost ends at period end.',
    })
    expect(hide.subject).toContain('hidden')
    expect(hide.text).toContain('Boost ends at period end.')
    const show = buildAdminVisibilityEmail({
      title: 'Workspace One',
      action: 'show',
      consoleUrl: 'https://nomad-magazine.com/console/',
    })
    expect(show.subject).toContain('shown again')
  })
})

describe('directory console email routing', () => {
  test('test mode cannot target real owner inboxes', () => {
    for (const intended of ['owner@business.test', 'other@nomad.test', 'hey@nomad-magazine.com']) {
      const { to, testMode } = resolveConsoleNotificationRecipient({}, intended)
      expect(to).toBe(DEFAULT_DIRECTORY_EMAIL_TEST_TO)
      expect(to).toBe('lera@nomadgossip.com')
      expect(testMode).toBe(true)
      expect(to).not.toBe(intended)
    }
  })

  test('live mode delivers to intended recipient', () => {
    const { to, testMode } = resolveConsoleNotificationRecipient(
      { DIRECTORY_EMAIL_MODE: 'live' },
      'owner@business.test',
    )
    expect(to).toBe('owner@business.test')
    expect(testMode).toBe(false)
  })

  test('test subject prefix', () => {
    expect(applyDirectoryEmailSubject('Hello', true)).toBe('[TEST] Hello')
    expect(applyDirectoryEmailSubject('Hello', false)).toBe('Hello')
  })
})