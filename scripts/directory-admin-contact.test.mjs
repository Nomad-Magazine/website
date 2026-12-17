import { describe, expect, test } from 'bun:test'
import {
  adminListingContactFromRow,
  contactDisplayName,
} from '../src/utils/directory-admin-contact.ts'

describe('contactDisplayName', () => {
  test('joins first and last name', () => {
    expect(contactDisplayName('Zoey', 'Lee')).toBe('Zoey Lee')
  })

  test('trims empty parts', () => {
    expect(contactDisplayName('Zoey', '')).toBe('Zoey')
    expect(contactDisplayName('', 'Lee')).toBe('Lee')
    expect(contactDisplayName('  ', '  ')).toBe('')
  })
})

describe('adminListingContactFromRow', () => {
  test('maps listing columns and owner email for admin review', () => {
    const emails = new Map([['owner-1', 'zoey@tryglintz.com']])
    expect(
      adminListingContactFromRow(
        {
          owner_id: 'owner-1',
          contact_first_name: 'Zoey',
          contact_last_name: 'Lee',
          newsletter_opt_in: false,
        },
        emails,
      ),
    ).toEqual({
      firstName: 'Zoey',
      lastName: 'Lee',
      email: 'zoey@tryglintz.com',
      newsletterOptIn: false,
    })
  })

  test('leaves email empty when owner is missing from the map', () => {
    expect(
      adminListingContactFromRow(
        {
          owner_id: 'unknown',
          contact_first_name: 'Zoey',
          contact_last_name: 'Lee',
          newsletter_opt_in: true,
        },
        new Map(),
      ),
    ).toEqual({
      firstName: 'Zoey',
      lastName: 'Lee',
      email: '',
      newsletterOptIn: true,
    })
  })
})

describe('admin review page keeps contact email admin-only', () => {
  test('admin review loads owner emails via service-role helper', async () => {
    const source = await Bun.file(new URL('../src/pages/console/admin/directory.astro', import.meta.url)).text()
    expect(source).toContain('resolveDirectoryOwnerEmails')
    expect(source).toContain('directory-admin-contact-server')
    expect(source).toContain('adminListingContactFromRow')
    expect(source).toContain('data-admin-contact')
    expect(source).toContain('Contact email:')
    expect(source).toContain('Newsletter:')
  })

  test('owner and public console pages do not import admin email resolver', async () => {
    const files = [
      '../src/pages/console/index.astro',
      '../src/pages/console/directory-submission.astro',
      '../src/pages/nomad_directory/index.astro',
      '../src/utils/directory-workspace.ts',
    ]
    for (const relative of files) {
      const source = await Bun.file(new URL(relative, import.meta.url)).text()
      expect(source.includes('resolveDirectoryOwnerEmails')).toBe(false)
      expect(source.includes('directory-admin-contact-server')).toBe(false)
      expect(source.includes('adminListingContactFromRow')).toBe(false)
    }
  })
})
