import { chromium } from 'playwright'
import { mkdir } from 'fs/promises'

const assetsDir = new URL('../pr-assets/', import.meta.url)
await mkdir(assetsDir, { recursive: true })

const browser = await chromium.launch({ headless: true })

// Mock data to fill up to Step 5
const mockData = {
  title: 'Example Coworking Space',
  category: 'Coworking Spaces',
  website: 'https://example.com',
  description: 'A modern coworking space for digital nomads with high-speed internet, comfortable workstations, and a vibrant community.',
  location: 'Lisbon, Portugal',
  contact_first_name: 'Jane',
  contact_last_name: 'Doe',
  email: 'jane@example.com',
}

async function captureStep5(width, label) {
  const context = await browser.newContext({
    viewport: { width, height: 1200 },
    deviceScaleFactor: 2,
  })
  const page = await context.newPage()

  // Navigate to the form
  await page.goto('http://localhost:4321/nomad-directory-add/', { waitUntil: 'networkidle' })
  
  // Fill Step 1 (Business)
  await page.fill('#title', mockData.title)
  await page.selectOption('#category', 'Coworking')
  await page.fill('#website', mockData.website)
  await page.click('#wizard-next')
  await page.waitForTimeout(500)
  
  // Fill Step 2 (About)
  await page.fill('#description', mockData.description)
  await page.fill('#location', mockData.location)
  await page.click('#wizard-next')
  await page.waitForTimeout(500)
  
  // Skip Step 3 (Logo)
  await page.click('#wizard-next')
  await page.waitForTimeout(500)
  
  // Skip Step 4 (Boost)
  await page.click('#skip-boost')
  await page.waitForTimeout(500)
  
  // Now on Step 5 - capture before scrolling to show newsletter toggle
  await page.evaluate(() => {
    const verifySection = document.querySelector('[data-step="verify"]')
    if (verifySection) {
      const newsletterToggle = verifySection.querySelector('#newsletter_opt_in')
      if (newsletterToggle) {
        newsletterToggle.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }
  })
  await page.waitForTimeout(1000)
  
  // Capture full Step 5 section
  const verifySection = await page.locator('[data-step="verify"]')
  await verifySection.screenshot({
    path: new URL(`step5-newsletter-opt-in-${label}.png`, assetsDir).pathname,
  })
  
  console.log(`✓ Captured Step 5 screenshot: ${label}`)
  
  await context.close()
}

// Desktop (1280px wide)
await captureStep5(1280, 'desktop-1280px')

// Mobile (390px wide)
await captureStep5(390, 'mobile-390px')

await browser.close()
console.log('\n✅ Screenshots saved to pr-assets/')
