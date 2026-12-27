/**
 * The runtime inside a widget frame.
 *
 * The page writes the frame's document with this script in its head, then
 * sends it messages: the theme, the widget's source as it streams, the shipped
 * libraries the widget names, and its saved values. While the source streams,
 * the runtime brings the body in line with each prefix without running any of
 * its scripts, so the widget appears as it is written and does not flicker.
 * Once the whole widget has arrived and been checked, it restores the saved
 * values and runs the scripts in document order, the way a page load would,
 * then fires `DOMContentLoaded` and `load`.
 *
 * It also gives the widget its helpers — `sendPrompt`, `openLink`, `dsh.state`,
 * `dsh.math` — loads the shipped libraries in place of their addresses
 * (`shipped.ts`), keeps room for what the widget changes so its layout holds
 * still (`reserve.ts`), sends forms and locks a choice once it has sent the
 * reader's answer (`answers.ts`), typesets the LaTeX in the widget's text
 * (`tex.ts`), and reports the frame's height and the widget's errors. It runs
 * in the same frame as the widget's code, so it guards nothing from that code:
 * the page checks every message it receives.
 * @module dsh-intelligent-ui/frame/runtime
 */

import { CHANNEL, type FromFrame, type Json, LANGUAGE_TAG, SCROLL_INTERVAL_MS, SCROLL_KEYS, type ScrollInput, themeDeclarations, type Unmarked } from '../widget/messages.ts'
import { LIMITS } from '../widget/policy.ts'
import { ANSWERED_MARK, createAnswers, formMessage } from './answers.ts'
import { reserveImages, watchImages } from './images.ts'
import * as math from './math.ts'
import { createReserver, fire } from './reserve.ts'
import { createShipped } from './shipped.ts'
import { createTypesetter } from './tex.ts'

/** A message to the page, without its channel mark. */
type Outgoing = Unmarked<FromFrame>

/** The frame's window, as the runtime uses it. */
type FrameWindow = Window & typeof globalThis & Record<string, unknown>

/** Most errors one widget reports. */
const MAX_ERRORS = 5

/** Elements whose value the frame keeps by id. */
function isControl(element: unknown): element is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  return element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement
}

/** Input types whose values are never kept. */
const UNKEPT_TYPES = new Set(['password', 'file', 'hidden', 'submit', 'button', 'reset', 'image'])

/** The runtime of one frame. */
export interface Runtime {
  /** Handle one message from the page. */
  receive(data: unknown): void
}

/**
 * Start the runtime in a frame.
 * @param win - the frame's window.
 * @returns the runtime, already listening for the page's messages.
 */
export function boot(win: FrameWindow): Runtime {
  const doc = win.document
  const parent = win.parent
  // While the runtime moves controls itself — the reserver walking them through their
  // values, or an earlier answer put back — nothing the widget keeps or asks goes out.
  let quiet = false
  const post = (message: Outgoing): void => {
    if (quiet && (message.t === 'state' || message.t === 'controls' || message.t === 'answered' || message.t === 'send' || message.t === 'open' || message.t === 'preview')) return
    try {
      parent.postMessage({ channel: CHANNEL, ...message }, '*')
    } catch {
      // A page that went away receives nothing.
    }
  }
  let saved: Json | undefined
  let controls: Record<string, Json> = {}
  let answered: unknown
  // The element the reader last clicked, so a script's sendPrompt knows which fields it answers from.
  let clicked: { target: Element; at: number } | undefined
  const quietly = (run: () => void): void => {
    const before = saved
    quiet = true
    try {
      run()
    } finally {
      quiet = false
      saved = before
    }
  }
  const answers = createAnswers(doc, (run) => { win.setTimeout(run, 0) }, (record) => { post({ t: 'answered', value: record }) })
  let ran = false
  let activating = false
  let html = ''
  let images: string[] = []
  let measureImages: (() => void) | undefined
  let errors = 0
  let current = 0
  let scriptLines: number[] = []
  // Shipped libraries stand in for their code-host addresses.
  const shipped = createShipped(win, doc)
  const tex = createTypesetter(win, doc, shipped.blob)

  const report = (message: string): void => {
    if (errors >= MAX_ERRORS) return
    errors += 1
    post({ t: 'error', message: message.slice(0, LIMITS.maxErrorChars) })
  }

  // --- helpers the widget calls ------------------------------------------
  win.sendPrompt = (text: unknown): void => {
    post({ t: 'send', text: String(text ?? '') })
    // Sent from the reader's click on a button beside boxes, radios, or lists: those answered.
    const from = clicked !== undefined && win.performance.now() - clicked.at < 1000 ? clicked.target : undefined
    if (from !== undefined && !quiet && from.closest('[data-prompt]') === null && !answers.locked(from)) answers.fields(from)
  }
  win.openLink = (url: unknown): void => { post({ t: 'open', url: String(url ?? '') }) }
  const state = {
    get: (): Json | undefined => (saved === undefined ? undefined : JSON.parse(JSON.stringify(saved)) as Json),
    set: (value: unknown): boolean => {
      let text: string | undefined
      try {
        text = JSON.stringify(value)
      } catch {
        text = undefined
      }
      if (text === undefined || text.length > LIMITS.maxStateChars) {
        report(`dsh.state.set: the value must be JSON of at most ${LIMITS.maxStateChars} characters`)
        return false
      }
      saved = JSON.parse(text) as Json
      post({ t: 'state', value: saved })
      return true
    },
  }
  win.dsh = {
    state,
    math: {
      integrate: (f: (x: number) => number, a: number, b: number) => math.integrate(f, a, b),
      derivative: (f: (x: number) => number, x: number, order?: number) => math.differentiate(f, x, order === 2 ? 2 : 1),
      limit: (f: (x: number) => number, x: number, side?: number) => math.limit(f, x, side === -1 ? -1 : side === 1 ? 1 : 0),
      root: (f: (x: number) => number, lo: number, hi: number) => math.findRoot(f, lo, hi),
      gamma: math.gamma,
      erf: math.erf,
      factorial: math.factorial,
      binomial: math.binomial,
    },
    theme: 'light',
  }

  // --- errors -------------------------------------------------------------
  win.addEventListener('error', (event: Event) => {
    // While the widget streams in, a stylesheet or an image may fail on its way
    // to a shipped copy; only what fails once it runs is the widget's error.
    if (!activating) return
    if (event instanceof ErrorEvent) {
      const start = current > 0 ? scriptLines[current - 1] : undefined
      const where = start !== undefined && event.lineno > 0 ? ` (line ${start + event.lineno - 1})` : event.lineno > 0 ? ` (line ${event.lineno} of a script)` : ''
      report(`${event.message}${where}`)
      return
    }
    const target = event.target
    if (target instanceof HTMLScriptElement || target instanceof HTMLLinkElement || target instanceof HTMLImageElement) {
      const address = target instanceof HTMLLinkElement ? target.href : target.src
      report(`Could not load ${address.startsWith('blob:') ? 'a shipped library' : address}`)
    }
  }, true)
  win.addEventListener('unhandledrejection', (event) => {
    const reason = (event as PromiseRejectionEvent).reason as { message?: unknown } | undefined
    report(`Unhandled promise rejection: ${String(reason?.message ?? reason)}`)
  })

  // --- links, prompts, forms, and kept controls ---------------------------
  win.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null
    if (target !== null) clicked = { target, at: win.performance.now() }
    const link = target?.closest('a[href]')
    if (link instanceof HTMLAnchorElement) {
      const href = link.getAttribute('href') ?? ''
      if (href.startsWith('#')) return
      event.preventDefault()
      const index = images.indexOf(href.trim())
      if (index >= 0) post({ t: 'preview', index })
      else if (/^https?:/iu.test(href.trim())) post({ t: 'open', url: link.href })
      return
    }
    const sender = target?.closest('[data-prompt]')
    if (sender !== null && sender !== undefined && !(sender instanceof HTMLFormElement)) {
      // An option of a group already answered takes no other answer.
      if (answers.locked(sender)) {
        event.preventDefault()
        event.stopImmediatePropagation()
        return
      }
      const text = sender.getAttribute('data-prompt') ?? ''
      if (text.trim() === '') return
      post({ t: 'send', text: text.trim() })
      answers.option(sender)
    }
  }, true)
  doc.addEventListener('submit', (event) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement) || !form.hasAttribute('data-send')) return
    event.preventDefault()
    if (form.querySelector(`[${ANSWERED_MARK}]`) !== null) return
    const text = formMessage(form)
    if (text === '') return
    post({ t: 'send', text })
    answers.fields(form)
  }, true)
  let controlsQueued = false
  const keep = (event: Event): void => {
    if (quiet) return
    const element = event.target
    if (!isControl(element) || element.id === '' || !keepable(element)) return
    const value = controlValue(element)
    if (element instanceof HTMLInputElement && element.type === 'radio') {
      // A radio group is kept as each button's own checked state.
      for (const other of doc.querySelectorAll<HTMLInputElement>(`input[type=radio][name="${CSS.escape(element.name)}"]`)) {
        if (other.id !== '' && other !== element) controls[other.id] = other.checked
      }
    }
    controls[element.id] = value
    if (controlsQueued) return
    controlsQueued = true
    win.requestAnimationFrame(() => {
      controlsQueued = false
      if (JSON.stringify(controls).length <= LIMITS.maxControlsChars) post({ t: 'controls', value: { ...controls } })
    })
  }
  doc.addEventListener('input', keep, true)
  doc.addEventListener('change', keep, true)

  // --- room for what changes, and a dragged slider held still -------------
  const reserver = createReserver(win, doc, { quietly, settle: () => { tex.flush() } })

  // --- the reader's scrolling ----------------------------------------------
  // The page never sees input inside the frame, so it would take a scroll the
  // frame passes on for one it did not ask for, and undo it. Each input that may
  // scroll is named to the page, at most once per interval for each kind.
  const lastScroll: Record<ScrollInput, number> = { wheel: Number.NEGATIVE_INFINITY, touch: Number.NEGATIVE_INFINITY, key: Number.NEGATIVE_INFINITY }
  const scrolling = (input: ScrollInput, key?: string): void => {
    const now = win.performance.now()
    if (now - lastScroll[input] < SCROLL_INTERVAL_MS) return
    lastScroll[input] = now
    post(key === undefined ? { t: 'scroll', input } : { t: 'scroll', input, key })
  }
  win.addEventListener('wheel', () => { scrolling('wheel') }, { capture: true, passive: true })
  win.addEventListener('touchstart', () => { scrolling('touch') }, { capture: true, passive: true })
  win.addEventListener('keydown', (event) => {
    if (SCROLL_KEYS.has(event.key)) scrolling('key', event.key)
  }, true)

  // --- height -------------------------------------------------------------
  let heightQueued = false
  let lastHeight = -1
  const measure = (): void => {
    heightQueued = false
    const body = doc.body
    if (body === null) return
    const height = Math.ceil(Math.max(body.scrollHeight, body.getBoundingClientRect().height))
    measureImages?.()
    if (height === lastHeight) return
    lastHeight = height
    post({ t: 'height', h: height })
  }
  const scheduleHeight = (): void => {
    if (heightQueued) return
    heightQueued = true
    win.requestAnimationFrame(measure)
  }
  let observed = false
  const observe = (): void => {
    if (observed || doc.body === null) return
    observed = true
    if (typeof win.ResizeObserver === 'function') new win.ResizeObserver(scheduleHeight).observe(doc.body)
  }

  // --- the widget itself ----------------------------------------------------
  const restore = (): void => {
    for (const [id, value] of Object.entries(controls)) {
      const element = doc.getElementById(id)
      if (!isControl(element) || !keepable(element)) continue
      setControl(element, value)
    }
  }
  const replay = (): void => {
    for (const id of Object.keys(controls)) {
      const element = doc.getElementById(id)
      if (isControl(element) && keepable(element)) fire(element)
    }
  }
  const activate = async (): Promise<void> => {
    activating = true
    restore()
    setReadyState(doc, 'loading')
    shipped.installImportMap()
    const scripts = Array.from(doc.body.querySelectorAll('script'))
    for (const [index, old] of scripts.entries()) {
      if (old.getAttribute('type')?.trim().toLowerCase() === 'importmap') {
        old.remove()
        continue
      }
      const fresh = doc.createElement('script')
      for (const attr of Array.from(old.attributes)) fresh.setAttribute(attr.name, attr.value)
      fresh.text = old.text
      current = index + 1
      // A script made by code runs as soon as it loads unless told otherwise; one
      // written without async runs in order, as the parser would have run it.
      const written = !old.hasAttribute('async')
      if (written) fresh.async = false
      const external = fresh.hasAttribute('src') && written && fresh.type.trim().toLowerCase() !== 'module'
      if (external) {
        await new Promise<void>((resolve) => {
          fresh.addEventListener('load', () => { resolve() })
          fresh.addEventListener('error', () => { resolve() })
          old.replaceWith(fresh)
        })
      } else {
        old.replaceWith(fresh)
      }
      current = 0
    }
    setReadyState(doc, 'interactive')
    doc.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }))
    setReadyState(doc, 'complete')
    win.dispatchEvent(new Event('load'))
    replay()
    quietly(() => { answers.restore(answered) })
    await tex.start()
    reserver.start()
    post({ t: 'ran' })
    scheduleHeight()
  }

  const receive = (data: unknown): void => {
    if (typeof data !== 'object' || data === null || (data as { channel?: unknown }).channel !== CHANNEL) return
    const message = data as Record<string, unknown>
    if (message.t === 'theme') {
      applyTheme(doc, themeDeclarations(message.vars), message.dark === true, typeof message.lang === 'string' ? message.lang : '')
      ;(win.dsh as { theme: string }).theme = message.dark === true ? 'dark' : 'light'
      win.dispatchEvent(new CustomEvent('dsh:theme', { detail: { dark: message.dark === true } }))
      scheduleHeight()
      return
    }
    if (message.t === 'libs') {
      shipped.add(message.files)
      return
    }
    if (message.t !== 'render' || typeof message.html !== 'string') return
    if (message.state !== undefined) saved = message.state as Json
    if (typeof message.controls === 'object' && message.controls !== null) controls = { ...(message.controls as Record<string, Json>) }
    if (message.answered !== undefined) answered = message.answered
    if (Array.isArray(message.lines)) scriptLines = message.lines.filter((line): line is number => Number.isInteger(line))
    if (ran || doc.body === null) return
    observe()
    if (message.html !== html || message.final === true) {
      html = message.html
      images = Array.isArray(message.images) ? message.images : []
      morph(doc, doc.body, html, shipped.remap, message.final !== true, images)
    }
    if (message.final === true) {
      ran = true
      if (images.length) measureImages = watchImages(win, scheduleHeight, boxes => post({ t: 'images', boxes }))
      void activate()
    }
    scheduleHeight()
  }
  win.addEventListener('message', (event) => {
    if (event.source !== parent) return
    receive(event.data)
  })
  return { receive }
}

/** Whether a control's value is kept: it has an id, a kept type, and no `data-keep="false"` on it or around it. */
function keepable(element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): boolean {
  if (element instanceof HTMLInputElement && UNKEPT_TYPES.has(element.type)) return false
  return element.closest('[data-keep="false"]') === null
}

/** A kept control's value as JSON. */
function controlValue(element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): Json {
  if (element instanceof HTMLInputElement) return element.type === 'checkbox' || element.type === 'radio' ? element.checked : element.value
  if (element instanceof HTMLSelectElement && element.multiple) return Array.from(element.selectedOptions).map(option => option.value)
  return element.value
}

/** Set a control from a kept value of the matching shape. */
function setControl(element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: Json): void {
  if (element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio')) {
    if (typeof value === 'boolean') element.checked = value
    return
  }
  if (element instanceof HTMLSelectElement && element.multiple) {
    if (!Array.isArray(value)) return
    for (const option of Array.from(element.options)) option.selected = value.includes(option.value)
    return
  }
  if (typeof value === 'string') element.value = value
}

/** Override `document.readyState` while the scripts run, so code that waits for the page to load still runs. */
function setReadyState(doc: Document, state: DocumentReadyState): void {
  try {
    Object.defineProperty(doc, 'readyState', { configurable: true, get: () => state })
  } catch {
    // A document that refuses the override keeps its own value.
  }
}

/** Write the theme's declarations, the colour scheme, and the language onto the frame's root. */
function applyTheme(doc: Document, declarations: string, dark: boolean, lang: string): void {
  let style = doc.getElementById('dsh-theme')
  if (style === null) {
    style = doc.createElement('style')
    style.id = 'dsh-theme'
    doc.head.prepend(style)
  }
  style.textContent = `:root{${declarations}}`
  doc.documentElement.dataset.theme = dark ? 'dark' : 'light'
  doc.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  if (LANGUAGE_TAG.test(lang)) doc.documentElement.lang = lang
}

/**
 * Bring a container's content in line with an HTML fragment, keeping every
 * node that is still the same kind in the same place. Scripts parsed this way
 * never run; links to shipped stylesheets load the shipped copy.
 */
function morph(doc: Document, target: Element, html: string, remap: (url: string) => string, inert: boolean, images: string[]): void {
  const template = doc.createElement('template')
  template.innerHTML = html
  reserveImages(template.content, images)
  if (inert) {
    // Nothing of the widget runs before it has arrived whole, not even an
    // image's onload: event handler attributes wait for the final render.
    for (const element of Array.from(template.content.querySelectorAll('*'))) {
      for (const attr of Array.from(element.attributes)) if (/^on/iu.test(attr.name)) element.removeAttribute(attr.name)
    }
  }
  for (const link of Array.from(template.content.querySelectorAll('link[href]'))) {
    const href = link.getAttribute('href') ?? ''
    const mapped = remap(href.trim())
    if (mapped !== href) link.setAttribute('href', mapped)
  }
  syncChildren(target, template.content)
}

/** Make `target`'s children match `source`'s, moving new nodes out of `source`. */
function syncChildren(target: ParentNode & Node, source: ParentNode & Node): void {
  const wanted = Array.from(source.childNodes)
  for (const [index, node] of wanted.entries()) {
    const have = target.childNodes[index]
    if (have === undefined) target.appendChild(node)
    else if (have.nodeType === node.nodeType && have.nodeName === node.nodeName && !(have instanceof HTMLTemplateElement)) update(have, node)
    else target.replaceChild(node, have)
  }
  while (target.childNodes.length > wanted.length) target.lastChild?.remove()
}

/** Update one node in place from its counterpart. */
function update(have: Node, want: Node): void {
  if (have.nodeType !== Node.ELEMENT_NODE) {
    if (have.nodeValue !== want.nodeValue) have.nodeValue = want.nodeValue
    return
  }
  const element = have as Element
  const next = want as Element
  for (const attr of Array.from(element.attributes)) {
    if (!next.hasAttributeNS(attr.namespaceURI, attr.localName)) element.removeAttributeNS(attr.namespaceURI, attr.localName)
  }
  for (const attr of Array.from(next.attributes)) {
    if (element.getAttributeNS(attr.namespaceURI, attr.localName) !== attr.value) element.setAttributeNS(attr.namespaceURI, attr.name, attr.value)
  }
  syncChildren(element, next)
}
