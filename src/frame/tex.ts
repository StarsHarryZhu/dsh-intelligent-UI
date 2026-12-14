/**
 * Formulas typeset wherever a widget shows them.
 *
 * Once the widget has run, every text node of the body is read with `findMath`,
 * and each formula found is replaced by a `span.dsh-tex` that KaTeX draws into
 * and that keeps the formula as written in `data-tex`. A MutationObserver does
 * the same for every text the widget writes later, before the browser paints
 * it, and `flush` does it at once for the reserver's walk. A formula KaTeX
 * cannot read stays as written. Code, form fields, SVG and MathML, editable
 * text, KaTeX's own output, and anything inside `[data-no-math]` are left
 * alone.
 *
 * The engine is the widget's own `katex` when it loaded one; otherwise the
 * shipped KaTeX, which the page sends whenever the source may hold a formula
 * and which is loaded only when a formula is found. Its stylesheet is added
 * with the first formula, so a widget that loaded KaTeX without it still draws
 * correctly.
 * @module dsh-intelligent-ui/frame/tex
 */

import { findMath } from '../widget/tex.ts'

/** The part of KaTeX this file uses. */
interface TexEngine {
  render(tex: string, element: HTMLElement, options: Record<string, unknown>): void
}

/** The typesetter of one frame. */
export interface Typesetter {
  /** Typeset what the widget shows and keep typesetting what it writes. Resolves once the first pass and its fonts are done. */
  start(): Promise<void>
  /** Typeset what changed since the last pass, now. */
  flush(): void
}

/** Where the shipped KaTeX is, once the page has sent it. */
export interface TexFiles {
  script(): string | undefined
  style(): string | undefined
}

/** The class and attribute of a typeset formula. */
export const TEX_CLASS = 'dsh-tex'
export const TEX_SOURCE = 'data-tex'

/** Elements whose text is not prose. */
const LEFT_ALONE = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'SELECT', 'OPTION', 'OPTGROUP', 'CODE', 'PRE', 'KBD', 'SAMP', 'NOSCRIPT', 'TEMPLATE', 'TITLE'])
const HTML = 'http://www.w3.org/1999/xhtml'
/** How long the first pass waits for the shipped KaTeX, and then for its fonts. */
const LOAD_WAIT_MS = 3000
const FONT_WAIT_MS = 400

const OPTIONS = { throwOnError: true, strict: 'ignore', trust: false, output: 'htmlAndMathml' }

/**
 * Start the typesetter of one frame.
 * @param win - the frame's window.
 * @param doc - the frame's document.
 * @param files - the shipped KaTeX's `blob:` addresses, when the page sent them.
 * @returns the typesetter.
 */
export function createTypesetter(win: Window & typeof globalThis, doc: Document, files: TexFiles): Typesetter {
  let observer: MutationObserver | undefined
  let loading: Promise<TexEngine | undefined> | undefined
  let styled = false
  let typeset = 0

  const engine = (): TexEngine | undefined => {
    const katex = (win as unknown as { katex?: Partial<TexEngine> }).katex
    return typeof katex?.render === 'function' ? katex as TexEngine : undefined
  }
  const style = (): void => {
    const address = files.style()
    if (styled || address === undefined) return
    styled = true
    const link = doc.createElement('link')
    link.rel = 'stylesheet'
    link.href = address
    link.setAttribute('data-dsh-tex', '')
    doc.head.appendChild(link)
  }
  /** The engine, loading the shipped one the first time a formula needs it. */
  const load = (): Promise<TexEngine | undefined> => {
    const ready = engine()
    if (ready !== undefined) return Promise.resolve(ready)
    loading ??= new Promise<TexEngine | undefined>((resolve) => {
      const address = files.script()
      if (address === undefined) {
        resolve(undefined)
        return
      }
      const script = doc.createElement('script')
      script.src = address
      script.setAttribute('data-dsh-tex', '')
      const done = (): void => { resolve(engine()) }
      script.addEventListener('load', done)
      script.addEventListener('error', done)
      win.setTimeout(done, LOAD_WAIT_MS)
      doc.head.appendChild(script)
    })
    return loading
  }

  /** Replace the formulas of one text node; true when one was drawn. */
  const typesetText = (node: Text, katex: TexEngine): boolean => {
    const text = node.data
    const spans = findMath(text)
    if (spans.length === 0) return false
    const fragment = doc.createDocumentFragment()
    let at = 0
    for (const span of spans) {
      const holder = doc.createElement('span')
      holder.className = TEX_CLASS
      try {
        katex.render(span.tex, holder, { ...OPTIONS, displayMode: span.display })
      } catch {
        continue
      }
      holder.setAttribute(TEX_SOURCE, text.slice(span.start, span.end))
      fragment.append(text.slice(at, span.start), holder)
      at = span.end
    }
    if (at === 0) return false
    fragment.append(text.slice(at))
    style()
    node.replaceWith(fragment)
    typeset += 1
    return true
  }

  /** The text nodes under a node that may hold a formula. */
  const candidates = (root: Node, into: Set<Text>): void => {
    if (root.nodeType === 3) {
      if (mayHold((root as Text).data)) into.add(root as Text)
      return
    }
    if (root.nodeType !== 1 && root.nodeType !== 11) return
    if (root.nodeType === 1 && skipped(root as Element)) return
    const walker = doc.createTreeWalker(root, 4)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (mayHold((node as Text).data)) into.add(node as Text)
    }
  }

  /** Typeset every candidate, loading the engine when a formula needs it. */
  const pass = (texts: Set<Text>): Promise<void> | undefined => {
    const found = [...texts].filter(node => node.isConnected && !inside(node) && findMath(node.data).length > 0)
    if (found.length === 0) return undefined
    const katex = engine()
    if (katex !== undefined) {
      for (const node of found) typesetText(node, katex)
      return undefined
    }
    return load().then((loaded) => {
      if (loaded === undefined) return
      for (const node of found) if (node.isConnected && !inside(node)) typesetText(node, loaded)
    })
  }

  const changed = (records: MutationRecord[]): Set<Text> => {
    const texts = new Set<Text>()
    for (const record of records) {
      if (record.type === 'characterData') candidates(record.target, texts)
      else for (const node of Array.from(record.addedNodes)) candidates(node, texts)
    }
    return texts
  }

  return {
    async start(): Promise<void> {
      if (observer !== undefined || doc.body === null) return
      observer = new win.MutationObserver((records) => { void pass(changed(records)) })
      observer.observe(doc.body, { childList: true, subtree: true, characterData: true })
      const texts = new Set<Text>()
      candidates(doc.body, texts)
      await pass(texts)
      observer.takeRecords()
      if (typeset === 0) return
      const fonts = (doc as Document & { fonts?: { ready?: Promise<unknown> } }).fonts?.ready
      if (fonts !== undefined) await Promise.race([fonts, new Promise((resolve) => { win.setTimeout(resolve, FONT_WAIT_MS) })])
    },
    flush(): void {
      if (observer === undefined) return
      void pass(changed(observer.takeRecords()))
    },
  }
}

/**
 * The text of a node as the widget wrote it: each typeset formula reads as its
 * source, so a label sends `$x^2$` rather than KaTeX's output.
 * @param node - an element or text.
 * @returns its text.
 */
export function writtenText(node: Node): string {
  if (node.nodeType !== 1 || (node as Element).querySelector(`.${TEX_CLASS}`) === null) return node.textContent ?? ''
  const copy = node.cloneNode(true) as Element
  for (const formula of Array.from(copy.querySelectorAll(`.${TEX_CLASS}`))) {
    formula.replaceWith(formula.getAttribute(TEX_SOURCE) ?? '')
  }
  return copy.textContent ?? ''
}

/** A cheap first look: a text without `$` or `\` holds no formula. */
function mayHold(text: string): boolean {
  return text.includes('$') || text.includes('\\')
}

/** Whether a text node sits where formulas are not read. */
function inside(node: Node): boolean {
  const parent = node.parentElement
  return parent === null || skipped(parent)
}

/** Whether an element, or one around it, keeps its text as written. */
function skipped(element: Element): boolean {
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    if (at.namespaceURI !== HTML) return true
    if (LEFT_ALONE.has(at.tagName)) return true
    if (at.hasAttribute('data-no-math')) return true
    const editable = at.getAttribute('contenteditable')
    if (editable !== null && editable !== 'false') return true
    if (at.classList.contains(TEX_CLASS) || at.classList.contains('katex') || at.classList.contains('katex-display')) return true
  }
  return false
}
