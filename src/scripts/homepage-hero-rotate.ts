import type {
  HomepageHeroChip,
  HomepageHeroListing,
  HomepageHeroPaidSlot,
} from '../utils/homepage-hero'
import {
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

function startHomepageHeroRotation() {
  const data = readData()
  const collage = document.querySelector<HTMLElement>('[data-homepage-hero-collage]')
  if (!data || !collage) return

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let chipNodes = Array.from(collage.querySelectorAll<HTMLAnchorElement>('[data-hero-chip]'))
  if (chipNodes.length === 0) return

  let chips = reconcileHomepageHeroChips({
    chips: chipsFromDom(chipNodes),
    entries: data.listings,
    paidSlots: data.paidSlots,
    slotCount: data.slotCount || chipNodes.length,
    now: new Date(),
  })
  applyChipList(chipNodes, chips)

  // Reduced motion: still apply paid window changes on load, but never animate/swap.
  if (reducedMotion.matches) return

  let timer: ReturnType<typeof setInterval> | null = null
  let swapping = false

  const swapOnce = () => {
    if (swapping || document.hidden || reducedMotion.matches) return
    chipNodes = Array.from(collage.querySelectorAll<HTMLAnchorElement>('[data-hero-chip]'))
    chips = reconcileHomepageHeroChips({
      chips: chipsFromDom(chipNodes),
      entries: data.listings,
      paidSlots: data.paidSlots,
      slotCount: data.slotCount || chipNodes.length,
      now: new Date(),
    })
    applyChipList(chipNodes, chips)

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
    // Hidden / interrupted animations never fire animationend — always clear the lock.
    window.setTimeout(finish, HOMEPAGE_HERO_SWAP_ANIM_MS + 80)
  }

  const startTimer = () => {
    if (timer || document.hidden || reducedMotion.matches) return
    timer = setInterval(swapOnce, data.swapMs || 4200)
  }

  const stopTimer = () => {
    if (!timer) return
    clearInterval(timer)
    timer = null
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopTimer()
    else startTimer()
  })

  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      stopTimer()
      chipNodes = Array.from(collage.querySelectorAll<HTMLAnchorElement>('[data-hero-chip]'))
      chips = reconcileHomepageHeroChips({
        chips: chipsFromDom(chipNodes),
        entries: data.listings,
        paidSlots: data.paidSlots,
        slotCount: data.slotCount || chipNodes.length,
        now: new Date(),
      })
      applyChipList(chipNodes, chips)
    } else {
      startTimer()
    }
  })

  startTimer()
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startHomepageHeroRotation, { once: true })
} else {
  startHomepageHeroRotation()
}
