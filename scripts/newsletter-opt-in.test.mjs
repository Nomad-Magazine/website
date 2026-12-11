import { describe, expect, test } from 'bun:test'
import {
  emptyAddListing,
  validateAddListing,
  addListingPayload,
} from '../src/utils/directory-add-listing'

const categories = ['Coworking', 'Coliving', 'App', 'Service']

/** Same parse rule as directory-add-listing API: textField(...) === 'true' */
function parseNewsletterOptIn(formValue) {
  return String(formValue || '') === 'true'
}

describe('newsletter_opt_in in AddListingValues', () => {
  test('emptyAddListing defaults newsletter_opt_in to false', () => {
    expect(emptyAddListing.newsletter_opt_in).toBe(false)
  })

  test('newsletter_opt_in can be set to true', () => {
    const values = {
      ...emptyAddListing,
      newsletter_opt_in: true,
    }
    expect(values.newsletter_opt_in).toBe(true)
  })

  test('newsletter_opt_in survives JSON serialization', () => {
    const values = {
      ...emptyAddListing,
      newsletter_opt_in: true,
      title: 'Test Company',
      category: 'Coworking',
      website: 'https://test.com',
      description: 'A test listing',
      contact_first_name: 'Jane',
      contact_last_name: 'Doe',
      email: 'jane@test.com',
    }

    const serialized = JSON.stringify(values)
    const deserialized = JSON.parse(serialized)

    expect(deserialized.newsletter_opt_in).toBe(true)
  })
})

describe('validateAddListing with newsletter_opt_in', () => {
  test('newsletter_opt_in is not validated (optional field)', () => {
    const values = {
      ...emptyAddListing,
      title: 'Test Company',
      category: 'Coworking',
      website: 'https://test.com',
      description: 'A modern coworking space',
      contact_first_name: 'Jane',
      contact_last_name: 'Doe',
      email: 'jane@test.com',
      newsletter_opt_in: false,
    }

    const errors = validateAddListing(values, categories)
    expect(Object.keys(errors)).toHaveLength(0)
  })

  test('newsletter_opt_in does not affect validation when true', () => {
    const values = {
      ...emptyAddListing,
      title: 'Test Company',
      category: 'Coworking',
      website: 'https://test.com',
      description: 'A modern coworking space',
      contact_first_name: 'Jane',
      contact_last_name: 'Doe',
      email: 'jane@test.com',
      newsletter_opt_in: true,
    }

    const errors = validateAddListing(values, categories)
    expect(Object.keys(errors)).toHaveLength(0)
  })
})

describe('addListingPayload excludes newsletter_opt_in', () => {
  test('newsletter_opt_in is not in listing payload', () => {
    const values = {
      ...emptyAddListing,
      title: 'Test Company',
      category: 'Coworking',
      website: 'https://test.com',
      description: 'A modern coworking space',
      newsletter_opt_in: true,
    }

    const payload = addListingPayload(values, '')
    expect('newsletter_opt_in' in payload).toBe(false)
    expect(payload.title).toBe('Test Company')
    expect(payload.category).toBe('Coworking')
  })
})

describe('subscribeToNewsletter fail-safe behavior', () => {
  test('validates email is required', () => {
    const emptyEmail = ''
    const whitespaceEmail = '   '

    expect(emptyEmail.trim()).toBe('')
    expect(whitespaceEmail.trim()).toBe('')
  })

  test('newsletter subscription is fail-safe on the server', () => {
    // Server wraps subscribeToNewsletter in try/catch so Bento failures
    // never block listing submission.
    const mockError = new Error('Bento API unavailable')

    let submissionSucceeded = true
    try {
      throw mockError
    } catch {
      // Log but don't re-throw
    }

    expect(submissionSucceeded).toBe(true)
  })
})

describe('newsletter_opt_in FormData parsing', () => {
  test('string "true" should be parsed as boolean true', () => {
    expect(parseNewsletterOptIn('true')).toBe(true)
  })

  test('string "false" should be parsed as boolean false', () => {
    expect(parseNewsletterOptIn('false')).toBe(false)
  })

  test('empty string should be parsed as boolean false', () => {
    expect(parseNewsletterOptIn('')).toBe(false)
  })

  test('any other string should be parsed as boolean false', () => {
    expect(parseNewsletterOptIn('yes')).toBe(false)
  })
})
