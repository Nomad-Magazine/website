import type { DirectoryEntry } from '../utils/directory'
import type { HomepageHeroChip, HomepageHeroPaidSlot } from '../utils/homepage-hero'
import {
  homepageHeroListingHref,
  pickHomepageHeroSwap,
  refreshHomepageHeroPaidState,
} from '../utils/homepage-hero'

type HeroClientData = {
  entries: DirectoryEntry[]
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
    href: node.getAttribute('href') || homepageHeroListingHref(node.dataset.listingId || ''),
    paid: node.dataset.paid === 'true',
  }))
}

function applyChip(node: HTMLAnchorElement, chip: HomepageHeroChip) {
  node.href = chip.href
  node.dataset.listingId = chip.id
  node.dataset.paid = chip.paid ? 'true' : 'false'
  node.dataset.trackLabel = chip.title
  node.setAttribute('aria-label', `${chip.title} in the Nomad Directory`)
  const img = node.querySelector('img')
  if (img) img.src = chip.image
  const title = node.querySelector('[data-hero-chip-title]')
  if (title) title.textContent = chip.title
}

function startHomepageHeroRotation() {
  const data = readData()
  const collage = document.querySelector<HTMLElement>('[data-homepage-hero-collage]')
  if (!data || !collage) return

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  if (reducedMotion.matches) return

  let chipNodes = Array.from(collage.querySelectorAll<HTMLAnchorElement>('[data-hero-chip]'))
  if (chipNodes.length === 0) return

  let chips = refreshHomepageHeroPaidState(
    chipsFromDom(chipNodes),
    data.entries,
    data.paidSlots,
    new Date(),
  )
  chipNodes.forEach((node, index) => {
    if (chips[index]) applyChip(node, chips[index])
  })

  let timer: ReturnType<typeof setInterval> | null = null
  let swapping = false

  const swapOnce = () => {
    if (swapping || document.hidden || reducedMotion.matches) return
    chipNodes = Array.from(collage.querySelectorAll<HTMLAnchorElement>('[data-hero-chip]'))
    chips = refreshHomepageHeroPaidState(chipsFromDom(chipNodes), data.entries, data.paidSlots, new Date())
    const pick = pickHomepageHeroSwap({
      chips,
      entries: data.entries,
      paidSlots: data.paidSlots,
      now: new Date(),
    })
    if (!pick) return
    const node = chipNodes[pick.slotIndex]
    if (!node) return
    const inner = node.querySelector<HTMLElement>('.sticker-inner')
    swapping = true

    const commit = () => {
      applyChip(node, pick.next)
      chips[pick.slotIndex] = pick.next
      swapping = false
    }

    if (!inner) {
      commit()
      return
    }

    const onEnd = (event: AnimationEvent) => {
      if (event.target !== inner) return
      inner.removeEventListener('animationend', onEnd)
      inner.classList.remove('is-swapping')
      swapping = false
    }

    // Mid-flip content swap: change at halfway via timeout matching CSS keyframes.
    inner.classList.remove('is-swapping')
    // Force reflow so the animation can restart.
    void inner.offsetWidth
    inner.classList.add('is-swapping')
    window.setTimeout(() => {
      applyChip(node, pick.next)
      chips[pick.slotIndex] = pick.next
    }, 250)
    inner.addEventListener('animationend', onEnd)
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
    if (reducedMotion.matches) stopTimer()
    else startTimer()
  })

  startTimer()
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startHomepageHeroRotation, { once: true })
} else {
  startHomepageHeroRotation()
}
