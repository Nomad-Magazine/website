import { describe, expect, test } from 'bun:test'
import {
  resetDirectoryAddBoostSelectedDedupe,
  resetDirectoryAddPublishFeeNoticeDedupe,
  resetDirectoryAddVariantImpressionDedupe,
  setDirectoryAddFormVariant,
  trackDirectoryAddBoostSelected,
  trackDirectoryAddError,
  trackDirectoryAddEvent,
  trackDirectoryAddPublishFeeCheckout,
  trackDirectoryAddPublishFeeNotice,
  trackDirectoryAddPublishFeePaid,
  trackDirectoryAddStepComplete,
  trackDirectoryAddStepView,
  trackDirectoryAddVariantImpression,
} from '../src/utils/directory-add-analytics'

describe('directory add GA4 funnel helpers', () => {
  test('sends step and funnel events without PII keys', () => {
    resetDirectoryAddBoostSelectedDedupe()
    resetDirectoryAddVariantImpressionDedupe()
    setDirectoryAddFormVariant(null)
    const events = []
    globalThis.window = {
      gtag: (command, name, params) => {
        events.push({ command, name, params })
      },
    }
    trackDirectoryAddVariantImpression('single_page')
    trackDirectoryAddStepView('verify', 5)
    trackDirectoryAddStepComplete('business', 1)
    trackDirectoryAddBoostSelected('yearly')
    trackDirectoryAddEvent('directory_add_verification_email_sent')
    trackDirectoryAddEvent('directory_add_email_verified', { method: 'otp' })
    trackDirectoryAddEvent('directory_add_submitted', { boost_plan: 'free' })
    trackDirectoryAddEvent('directory_add_checkout_redirect', { boost_plan: 'monthly' })
    trackDirectoryAddError('cross_browser_fallback')
    trackDirectoryAddError('validation_step', 'verify')

    expect(events.every((e) => e.command === 'event')).toBe(true)
    expect(events.map((e) => e.name)).toEqual([
      'directory_add_variant_impression',
      'directory_add_step_view',
      'directory_add_step_complete',
      'directory_add_boost_selected',
      'directory_add_verification_email_sent',
      'directory_add_email_verified',
      'directory_add_submitted',
      'directory_add_checkout_redirect',
      'directory_add_error',
      'directory_add_error',
    ])
    const paramsBlob = JSON.stringify(events.map((e) => e.params))
    expect(paramsBlob).not.toMatch(/@/)
    expect(paramsBlob.toLowerCase()).not.toMatch(/first_name|last_name|contact_/)
    expect(events[0].params).toEqual({ form_variant: 'single_page', copy_version: 'value_v1' })
    expect(events[1].params).toEqual({
      form_variant: 'single_page',
      copy_version: 'value_v1',
      step_name: 'verify',
      step_number: 5,
    })
    expect(events[3].params).toEqual({
      form_variant: 'single_page',
      copy_version: 'value_v1',
      boost_plan: 'yearly',
    })
    expect(events[8].params).toEqual({
      form_variant: 'single_page',
      copy_version: 'value_v1',
      error_type: 'cross_browser_fallback',
    })
    expect(events[9].params).toEqual({
      form_variant: 'single_page',
      copy_version: 'value_v1',
      error_type: 'validation_step',
      step_name: 'verify',
    })
  })

  test('directory_add_boost_selected fires once per choice', () => {
    resetDirectoryAddBoostSelectedDedupe()
    const events = []
    globalThis.window = {
      gtag: (command, name, params) => {
        events.push({ command, name, params })
      },
    }
    trackDirectoryAddBoostSelected('yearly')
    trackDirectoryAddBoostSelected('yearly')
    trackDirectoryAddBoostSelected('monthly')
    trackDirectoryAddBoostSelected('monthly')
    trackDirectoryAddBoostSelected('free')
    expect(events.map((e) => e.params.boost_plan)).toEqual(['yearly', 'monthly', 'free'])
  })

  test('no-ops when gtag is missing', () => {
    globalThis.window = {}
    expect(() => trackDirectoryAddStepView('logo', 3)).not.toThrow()
  })

  test('publish fee events include category and dedupe the notice', () => {
    resetDirectoryAddPublishFeeNoticeDedupe()
    setDirectoryAddFormVariant(null)
    const events = []
    globalThis.window = {
      gtag: (command, name, params) => {
        events.push({ command, name, params })
      },
    }
    trackDirectoryAddPublishFeeNotice('eSim')
    trackDirectoryAddPublishFeeNotice('eSim')
    trackDirectoryAddPublishFeeCheckout('eSim')
    trackDirectoryAddPublishFeePaid('TravelTech')
    expect(events.map((e) => e.name)).toEqual([
      'directory_add_publish_fee_notice',
      'directory_add_publish_fee_checkout',
      'directory_add_publish_fee_paid',
    ])
    expect(events[0].params).toEqual({
      category: 'eSim',
      fee_scope: 'all_categories',
      copy_version: 'value_v1',
    })
    expect(events[2].params).toEqual({
      category: 'TravelTech',
      fee_scope: 'all_categories',
      copy_version: 'value_v1',
    })
  })
})
