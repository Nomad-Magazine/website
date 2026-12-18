import { describe, expect, test } from 'bun:test'
import {
  CONFIRM_FLASH_TEXT,
  resolveConfirmFlashHost,
  showListingConfirmFlash,
  showListingConfirmedOnLabel,
} from '../src/utils/directory-confirm-ui.ts'

function el(tag, attrs = {}) {
  const node = {
    tagName: tag.toUpperCase(),
    attrs: { ...attrs },
    children: [],
    textContent: '',
    className: '',
    parent: null,
    getAttribute(name) {
      return this.attrs[name] ?? null
    },
    setAttribute(name, value) {
      this.attrs[name] = String(value)
    },
    prepend(child) {
      child.parent = this
      this.children.unshift(child)
    },
    insertBefore(child, ref) {
      child.parent = this
      const idx = ref ? this.children.indexOf(ref) : -1
      if (idx >= 0) this.children.splice(idx, 0, child)
      else this.children.unshift(child)
    },
    appendChild(child) {
      child.parent = this
      this.children.push(child)
    },
    get firstChild() {
      return this.children[0] || null
    },
    querySelector(selector) {
      return query(this, selector)
    },
    createElement(tagName) {
      return el(tagName)
    },
  }
  if (attrs.class) node.className = attrs.class
  if (attrs['data-confirm-flash-host'] != null) node.attrs['data-confirm-flash-host'] = ''
  return node
}

function matches(node, selector) {
  if (selector === '[data-confirm-flash-host]') return 'data-confirm-flash-host' in node.attrs
  if (selector === '[data-confirm-flash]') return node.attrs['data-confirm-flash'] != null
  if (selector === '.console-content') return /\bconsole-content\b/.test(node.className || node.attrs.class || '')
  if (selector === '#main-content') return node.attrs.id === 'main-content'
  if (selector.startsWith('[data-listing-confirm-wrap=')) {
    const id = selector.slice('[data-listing-confirm-wrap="'.length, -2)
    return node.attrs['data-listing-confirm-wrap'] === id
  }
  if (selector === '[data-listing-confirmed-on]') return 'data-listing-confirmed-on' in node.attrs
  return false
}

function query(root, selector) {
  const walk = (node) => {
    if (matches(node, selector)) return node
    for (const child of node.children || []) {
      const hit = walk(child)
      if (hit) return hit
    }
    return null
  }
  return walk(root)
}

function fakeDoc(structure) {
  const doc = {
    ...structure,
    querySelector(selector) {
      return query(this, selector)
    },
    createElement(tagName) {
      return el(tagName)
    },
  }
  return doc
}

describe('directory confirm flash host', () => {
  test('prefers data-confirm-flash-host over nested .row main', () => {
    const host = el('div', { 'data-confirm-flash-host': '' })
    const row = el('div', { class: 'row' })
    const main = el('main', { id: 'main-content' })
    main.children = [el('header'), el('div', { class: 'console-content' })]
    main.children[1].children = [host, row]
    const doc = fakeDoc(main)
    // Attach host into a tree searchable from doc root
    doc.children = [main]
    expect(resolveConfirmFlashHost(doc)).toBe(host)
  })

  test('showListingConfirmFlash prepends into the host (never insertBefore nested .row)', () => {
    const host = el('div', { 'data-confirm-flash-host': '' })
    const row = el('div', { class: 'row' })
    const content = el('div', { class: 'console-content' })
    content.children = [host, row]
    const main = el('main', { id: 'main-content' })
    main.children = [content]
    const doc = fakeDoc({ children: [main] })
    // Make querySelector walk children
    doc.querySelector = (selector) => {
      for (const child of doc.children) {
        const hit = query(child, selector)
        if (hit) return hit
      }
      return null
    }

    const flash = showListingConfirmFlash(doc)
    expect(flash).toBeTruthy()
    expect(flash.textContent).toBe(CONFIRM_FLASH_TEXT)
    expect(host.children[0]).toBe(flash)
    expect(flash.parent).toBe(host)
    // Nested .row is untouched and not used as insertBefore reference
    expect(row.children).toHaveLength(0)
  })

  test('showListingConfirmedOnLabel creates Confirmed on text inside the wrap', () => {
    const wrap = el('div', { 'data-listing-confirm-wrap': 'abc' })
    const doc = fakeDoc({ children: [wrap] })
    doc.querySelector = (selector) => query(wrap, selector) || (matches(wrap, selector) ? wrap : null)
    doc.createElement = (tag) => el(tag)

    const label = showListingConfirmedOnLabel('abc', '2026-12-17T12:00:00.000Z', () => 'Confirmed on 17 Dec 2026', doc)
    expect(label?.textContent).toBe('Confirmed on 17 Dec 2026')
    expect(wrap.children[0]).toBe(label)
  })
})
