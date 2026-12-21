import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')

const {
  formatTestimonialTitle,
  testimonialRateLimited,
  validateTestimonialSubmitPayload,
  TESTIMONIAL_IP_DAILY_CAP,
} = await import('../src/utils/site-testimonials.ts')

describe('site testimonials validation', () => {
  test('accepts a clean submission', () => {
    const result = validateTestimonialSubmitPayload({
      author_name: 'Ada Lovelace',
      author_role: 'Writer',
      company_name: 'Analytical Engine',
      author_url: 'https://example.com/ada/',
      quote: 'Nomad Magazine is the print companion I pack for every long stay abroad.',
      company_site: '',
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.payload.author_name).toBe('Ada Lovelace')
      expect(result.payload.author_url).toContain('https://example.com/ada/')
    }
  })

  test('honeypot trips return silent success shape', () => {
    const result = validateTestimonialSubmitPayload({
      author_name: 'Bot',
      quote: 'This is long enough to pass the quote minimum length check easily.',
      company_site: 'https://spam.example/',
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe(200)
      expect(result.error).toBe('')
    }
  })

  test('rejects short quotes and invalid urls', () => {
    const short = validateTestimonialSubmitPayload({
      author_name: 'Sam',
      quote: 'Too short',
      company_site: '',
    })
    expect(short.ok).toBe(false)

    const badUrl = validateTestimonialSubmitPayload({
      author_name: 'Sam Reader',
      quote: 'Nomad Magazine keeps me connected to the community wherever I work from.',
      author_url: 'javascript:alert(1)',
      company_site: '',
    })
    expect(badUrl.ok).toBe(false)
  })

  test('formats title lines and rate limits', () => {
    expect(formatTestimonialTitle('Writer', 'Nomad Cruise')).toBe('WRITER @ NOMAD CRUISE')
    expect(formatTestimonialTitle('Editor', '')).toBe('EDITOR')
    expect(formatTestimonialTitle('', 'Mapmelon')).toBe('MAPMELON')
    expect(testimonialRateLimited(TESTIMONIAL_IP_DAILY_CAP)).toBe(true)
    expect(testimonialRateLimited(TESTIMONIAL_IP_DAILY_CAP - 1)).toBe(false)
  })
})

describe('site testimonials pages and APIs', () => {
  test('add-testimonials uses native form and no SmartSuite iframe or NGM/boost copy', () => {
    const page = readFileSync(join(root, 'src/pages/add-testimonials.astro'), 'utf8')
    expect(page).toContain('data-testimonial-form')
    expect(page).toContain('/api/testimonials/submit/')
    expect(page).toContain('Thank you')
    expect(page).toContain('waiting for review')
    expect(page).not.toContain('smartsuite.com')
    expect(page).not.toMatch(/\bNGM\b/)
    expect(page.toLowerCase()).not.toContain('boost')
  })

  test('admin testimonials page and nav are wired', () => {
    const admin = readFileSync(join(root, 'src/pages/console/admin/testimonials.astro'), 'utf8')
    const layout = readFileSync(join(root, 'src/layouts/console/ConsoleLayout.astro'), 'utf8')
    expect(admin).toContain('Approve')
    expect(admin).toContain('Reject')
    expect(admin).toContain('Unpublish')
    expect(admin).toContain('Delete')
    expect(admin).toContain('Save &amp; Approve')
    expect(layout).toContain('/console/admin/testimonials/')
    expect(layout).toContain('Testimonials')
  })

  test('public approved API and testimonials component fall back safely', () => {
    const api = readFileSync(join(root, 'src/pages/api/testimonials/approved.ts'), 'utf8')
    const submit = readFileSync(join(root, 'src/pages/api/testimonials/submit.ts'), 'utf8')
    const component = readFileSync(join(root, 'src/components/Testimonials.astro'), 'utf8')
    const migration = readFileSync(
      join(root, 'supabase/migrations/20261221000004_site_testimonials.sql'),
      'utf8',
    )
    expect(api).toContain('site_testimonials_approved')
    expect(submit).toContain('validateTestimonialSubmitPayload')
    expect(component).toContain('/api/testimonials/approved/')
    expect(component).toContain('data-static-testimonial')
    expect(migration).toContain('create table if not exists public.site_testimonials')
    expect(migration).toContain("check (status in ('pending', 'approved', 'rejected'))")
    expect(migration).not.toMatch(/boost/i)
  })
})
