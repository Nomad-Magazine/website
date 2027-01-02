import type {
  HomepageHeroChip,
  HomepageHeroListing,
  HomepageHeroPaidSlot,
} from '../utils/homepage-hero'
import {
  HOMEPAGE_HERO_PAID_CHECK_MS,
  HOMEPAGE_HERO_SWAP_ANIM_MS,
  pickHomepageHeroSwap,
  reconcileHomepageHeroChips,
} from '../utils/homepage-hero'

type HeroClientData = {
  listings: HomepageHeroListing[]
  paidSlots: HomepageHeroPaidSlot[]
  swapMs: number
  slotCount: number
}

function readData(): HeroClientData | null {
  const node = document.getElementById('homepage-hero-data')
  if (!node?.textContent) return null
  try {
    return JSON.parse(node.textContent) as HeroClientData
  } catch {
    return null
  }
}

function chipsFromDom(nodes: HTMLAnchorElement[]): HomepageHeroChip[] {
  return nodes.map((node) => ({
    id: node.dataset.listingId || '',
    title: node.querySelector('[data-hero-chip-title]')?.textContent?.trim() || '',
    image: node.querySelector('img')?.getAttribute('src') || '',
    href: node.getAttribute('href') || '',
    paid: node.dataset.paid === 'true',
    darkLogo: node.querySelector('.sticker-logo')?.classList.contains('sticker-logo-dark') === true,
  }))
}

function applyChip(node: HTMLAnchorElement, chip: HomepageHeroChip) {
  node.href = chip.href
  node.dataset.listingId = chip.id
  node.dataset.paid = chip.paid ? 'true' : 'false'
  node.dataset.trackLabel = chip.title
  node.setAttribute('aria-label', `${chip.title} in the Nomad Directory`)
  const logo = node.querySelector<HTMLElement>('.sticker-logo')
  if (logo) logo.classList.toggle('sticker-logo-dark', chip.darkLogo)
  const img = node.querySelector('img')
  if (img) img.src = chip.image
  const title = node.querySelector('[data-hero-chip-title]')
  if (title) title.textContent = chip.title
}

function visibleChipIndexes(nodes: HTMLAnchorElement[]): number[] {
  return nodes
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => {
      const style = window.getComputedStyle(node)
      return style.display !== 'none' && style.visibility !== 'hidden'
    })
    .map(({ index }) => index)
}

function applyChipList(nodes: HTMLAnchorElement[], chips: HomepageHeroChip[]) {
  nodes.forEach((node, index) => {
    if (chips[index]) applyChip(node, chips[index])
  })
}

/** Freeze each chip's box after first paint so mobile flex swaps don't reflow neighbours. */
function reserveChipSizes(nodes: HTMLAnchorElement[]) {
  nodes.forEach((node) => {
    if (node.dataset.sizeReserved === 'true') return
    const rect = node.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    node.style.minWidth = `${Math.ceil(rect.width)}px`
    node.style.minHeight = `${Math.ceil(rect.height)}px`
    node.dataset.sizeReserved = 'true'
  })
}

function startHomepageHeroRotation() {
  const data = readData()
  const collage = document.querySelector<HTMLElement>('[data-homepage-hero-collage]')
  if (!data || !collage) return

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let chipNodes = Array.from(collage.querySelectorAll<HTMLAnchorElement>('[data-hero-chip]'))
  if (chipNodes.length === 0) return

  const runReconcile = () => {
    chipNodes = Array.from(collage.querySelectorAll<HTMLAnchorElement>('[data-hero-chip]'))
    const chips = reconcileHomepageHeroChips({
      chips: chipsFromDom(chipNodes),
      entries: data.listings,
      paidSlots: data.paidSlots,
      slotCount: data.slotCount || chipNodes.length,
      now: new Date(),
      visibleIndexes: visibleChipIndexes(chipNodes),
    })
    applyChipList(chipNodes, chips)
    reserveChipSizes(chipNodes)
    return chips
  }

  let chips = runReconcile()
  // After fonts/layout settle, reserve again so min sizes match final content-sized chips.
  window.requestAnimationFrame(() => reserveChipSizes(chipNodes))

  let swapTimer: ReturnType<typeof setInterval> | null = null
  let paidTimer: ReturnType<typeof setInterval> | null = null
  let swapping = false

  const swapOnce = () => {
    if (swapping || document.hidden || reducedMotion.matches) return
    chips = runReconcile()

    const pick = pickHomepageHeroSwap({
      chips,
      entries: data.listings,
      paidSlots: data.paidSlots,
      now: new Date(),
      visibleIndexes: visibleChipIndexes(chipNodes),
    })
    if (!pick) return
    const node = chipNodes[pick.slotIndex]
    if (!node) return
    const style = window.getComputedStyle(node)
    if (style.display === 'none' || style.visibility === 'hidden') return

    const inner = node.querySelector<HTMLElement>('.sticker-inner')
    swapping = true

    const commit = () => {
      applyChip(node, pick.next)
      chips[pick.slotIndex] = pick.next
      reserveChipSizes([node])
    }

    if (!inner) {
      commit()
      swapping = false
      return
    }

    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      inner.removeEventListener('animationend', onEnd)
      inner.classList.remove('is-swapping')
      swapping = false
    }
    const onEnd = (event: AnimationEvent) => {
      if (event.target !== inner) return
      finish()
    }

    inner.classList.remove('is-swapping')
    void inner.offsetWidth
    inner.classList.add('is-swapping')
    window.setTimeout(commit, Math.floor(HOMEPAGE_HERO_SWAP_ANIM_MS / 2))
    inner.addEventListener('animationend', onEnd)
    window.setTimeout(finish, HOMEPAGE_HERO_SWAP_ANIM_MS + 80)
  }

  const startSwapTimer = () => {
    if (swapTimer || document.hidden || reducedMotion.matches) return
    swapTimer = setInterval(swapOnce, data.swapMs || 4200)
  }

  const stopSwapTimer = () => {
    if (!swapTimer) return
    clearInterval(swapTimer)
    swapTimer = null
  }

  const startPaidTimer = () => {
    if (paidTimer || document.hidden) return
    paidTimer = setInterval(() => {
      chips = runReconcile()
    }, HOMEPAGE_HERO_PAID_CHECK_MS)
  }

  const stopPaidTimer = () => {
    if (!paidTimer) return
    clearInterval(paidTimer)
    paidTimer = null
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopSwapTimer()
      stopPaidTimer()
    } else {
      chips = runReconcile()
      startPaidTimer()
      startSwapTimer()
    }
  })

  reducedMotion.addEventListener('change', () => {
    chips = runReconcile()
    if (reducedMotion.matches) stopSwapTimer()
    else startSwapTimer()
  })

  // Reduced-motion users still get paid window updates, just without animated swaps.
  startPaidTimer()
  startSwapTimer()
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startHomepageHeroRotation, { once: true })
} else {
  startHomepageHeroRotation()
}
