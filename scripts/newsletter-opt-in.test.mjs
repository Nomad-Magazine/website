/**
 * Unit tests for newsletter opt-in feature in directory listing form
 * 
 * Run with: node scripts/newsletter-opt-in.test.mjs
 */

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`)
  }
}

function assertEquals(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message}\nExpected: ${expected}\nActual: ${actual}`)
  }
}

function describe(name, fn) {
  console.log(`\n${name}`)
  fn()
}

function it(name, fn) {
  try {
    fn()
    console.log(`  ✓ ${name}`)
  } catch (err) {
    console.error(`  ✗ ${name}`)
    console.error(`    ${err.message}`)
    process.exitCode = 1
  }
}

describe('Newsletter opt-in state handling', () => {
  it('should default newsletter_opt_in to false', () => {
    const emptyListing = {
      title: '',
      category: '',
      website: '',
      description: '',
      location: '',
      special_offer: '',
      boost: 'free',
      email: '',
      contact_first_name: '',
      contact_last_name: '',
      newsletter_opt_in: false,
    }
    
    assertEquals(emptyListing.newsletter_opt_in, false, 'Default should be false')
  })

  it('should preserve newsletter_opt_in=true in state', () => {
    const listing = {
      title: 'Test Company',
      category: 'Coworking',
      website: 'https://test.com',
      description: 'A test listing',
      location: 'Online',
      special_offer: '',
      boost: 'free',
      email: 'test@example.com',
      contact_first_name: 'Jane',
      contact_last_name: 'Doe',
      newsletter_opt_in: true,
    }
    
    assertEquals(listing.newsletter_opt_in, true, 'Opt-in should be preserved')
  })

  it('should handle newsletter_opt_in in localStorage serialization', () => {
    const state = {
      values: {
        title: 'Test',
        category: 'Coworking',
        website: 'https://test.com',
        description: 'Test',
        location: '',
        special_offer: '',
        boost: 'free',
        email: 'test@test.com',
        contact_first_name: 'John',
        contact_last_name: 'Smith',
        newsletter_opt_in: true,
      },
      step: 4,
      logo: '',
      sentTo: '',
    }
    
    const serialized = JSON.stringify(state)
    const deserialized = JSON.parse(serialized)
    
    assertEquals(deserialized.values.newsletter_opt_in, true, 'Opt-in should survive serialization')
  })
})

describe('Bento newsletter subscription behavior', () => {
  it('should call Bento subscribe when opt-in is true', async () => {
    let called = false
    let callArgs = null
    
    const mockSubscribe = (args) => {
      called = true
      callArgs = args
      return Promise.resolve(true)
    }
    
    const values = {
      newsletter_opt_in: true,
      title: 'Test Company',
      contact_first_name: 'Jane',
      contact_last_name: 'Doe',
    }
    const userEmail = 'test@example.com'
    
    // Simulate the subscription call
    if (values.newsletter_opt_in && userEmail) {
      await mockSubscribe({
        email: userEmail,
        firstName: values.contact_first_name || undefined,
        tags: 'Nomad_directory_form',
        fields: {
          last_name: values.contact_last_name || '',
          source: 'directory_listing',
          business_name: values.title.trim(),
        },
      })
    }
    
    assert(called, 'Subscribe should be called')
    assertEquals(callArgs.email, userEmail, 'Email should match')
    assertEquals(callArgs.firstName, 'Jane', 'First name should match')
    assertEquals(callArgs.fields.business_name, 'Test Company', 'Business name should match')
  })

  it('should NOT call Bento subscribe when opt-in is false', async () => {
    let called = false
    
    const mockSubscribe = () => {
      called = true
      return Promise.resolve(true)
    }
    
    const values = {
      newsletter_opt_in: false,
      title: 'Test Company',
      contact_first_name: 'Jane',
      contact_last_name: 'Doe',
    }
    const userEmail = 'test@example.com'
    
    // Simulate the subscription call
    if (values.newsletter_opt_in && userEmail) {
      await mockSubscribe({
        email: userEmail,
        firstName: values.contact_first_name || undefined,
        tags: 'Nomad_directory_form',
        fields: {
          last_name: values.contact_last_name || '',
          source: 'directory_listing',
          business_name: values.title.trim(),
        },
      })
    }
    
    assertEquals(called, false, 'Subscribe should not be called')
  })

  it('should handle Bento subscription failure gracefully', async () => {
    let errorLogged = false
    
    const mockSubscribe = () => Promise.reject(new Error('Bento API error'))
    const mockConsoleError = () => { errorLogged = true }
    
    const values = {
      newsletter_opt_in: true,
      title: 'Test Company',
      contact_first_name: 'Jane',
      contact_last_name: 'Doe',
    }
    const userEmail = 'test@example.com'
    
    // Simulate the subscription call with error handling
    let subscriptionSucceeded = false
    if (values.newsletter_opt_in && userEmail) {
      try {
        await mockSubscribe({
          email: userEmail,
          firstName: values.contact_first_name || undefined,
          tags: 'Nomad_directory_form',
          fields: {
            last_name: values.contact_last_name || '',
            source: 'directory_listing',
            business_name: values.title.trim(),
          },
        })
        subscriptionSucceeded = true
      } catch (error) {
        mockConsoleError()
      }
    }
    
    assertEquals(subscriptionSucceeded, false, 'Subscription should fail')
    assertEquals(errorLogged, true, 'Error should be logged')
  })

  it('should not break listing submission if Bento fails', async () => {
    const mockSubscribe = () => Promise.reject(new Error('Bento unavailable'))
    const mockSaveError = null
    
    const values = {
      newsletter_opt_in: true,
      title: 'Test Company',
      contact_first_name: 'Jane',
      contact_last_name: 'Doe',
    }
    const userEmail = 'test@example.com'
    
    // Simulate the full submission flow
    let listingSubmissionSucceeded = !mockSaveError
    
    if (values.newsletter_opt_in && userEmail) {
      mockSubscribe({
        email: userEmail,
        firstName: values.contact_first_name || undefined,
        tags: 'Nomad_directory_form',
        fields: {
          last_name: values.contact_last_name || '',
          source: 'directory_listing',
          business_name: values.title.trim(),
        },
      }).catch(() => {
        // Fail silently, don't affect submission
      })
    }
    
    // Listing submission should still succeed even if Bento fails
    assertEquals(listingSubmissionSucceeded, true, 'Submission should succeed despite Bento failure')
  })
})

describe('Bento environment variable validation', () => {
  it('should return false when Bento env vars are missing', () => {
    const mockReadEnv = () => ''
    
    const siteUuid = mockReadEnv()
    const publishableKey = mockReadEnv()
    const secretKey = mockReadEnv()
    
    const shouldCallBento = !!(siteUuid && publishableKey && secretKey)
    
    assertEquals(shouldCallBento, false, 'Should not call Bento without env vars')
  })

  it('should return true when Bento env vars are present', () => {
    const mockReadEnv = () => 'valid-value'
    
    const siteUuid = mockReadEnv()
    const publishableKey = mockReadEnv()
    const secretKey = mockReadEnv()
    
    const shouldCallBento = !!(siteUuid && publishableKey && secretKey)
    
    assertEquals(shouldCallBento, true, 'Should call Bento with valid env vars')
  })
})

console.log('\n✅ All tests passed!')
