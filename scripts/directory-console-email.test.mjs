import { describe, expect, test } from 'bun:test'
import {
  buildAdminSubmissionEmail,
  buildOwnerApprovalEmail,
  buildOwnerChangesRequestedEmail,
  emailContentSanityCheck,
  escapeHtml,
} from '../src/utils/directory-console-email.ts'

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
    expect(content.html).not.toMatch(/great news/i)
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
    emailContentSanityCheck(content)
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
})