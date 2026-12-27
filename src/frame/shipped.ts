/**
 * The shipped libraries inside a widget frame.
 *
 * The page sends the shipped copy of each library a widget names, as text.
 * This file loads each copy from a `blob:` address and makes the widget's own
 * addresses reach it: `script.src`, `link.href`, and their `setAttribute`
 * forms, for elements the widget writes and those its code creates, and one
 * import map, written before any module runs, for modules imported by address
 * or by bare name.
 * @module dsh-intelligent-ui/frame/shipped
 */

import type { ShippedText } from '../widget/messages.ts'

/** The shipped copies of one frame. */
export interface Shipped {
  /** The `blob:` address of the shipped copy of an address, when the page sent one. */
  blob(url: string): string | undefined
  /** The address a widget's address loads from: its shipped copy, or itself. */
  remap(url: string): string
  /** Load the files the page sent, and point the stylesheets already on the page at them. */
  add(files: unknown): void
  /** Write the frame's one import map; called once, before the widget's first script runs. */
  installImportMap(): void
}

/**
 * Start serving shipped copies in a frame.
 * @param win - the frame's window, whose element prototypes are patched.
 * @param doc - its document.
 * @returns the frame's shipped copies, none yet.
 */
export function createShipped(win: Window & typeof globalThis, doc: Document): Shipped {
  const blobs = new Map<string, string>()
  const modules = new Set<string>()
  const aliases = new Map<string, string>()
  const blob = (url: string): string | undefined => blobs.get(url.trim())
  const remap = (url: string): string => blob(url) ?? url
  patchAddresses(win, remap)

  const load = (file: ShippedText): void => {
    if (typeof file?.url !== 'string' || typeof file.text !== 'string' || blobs.has(file.url)) return
    if (typeof win.URL.createObjectURL !== 'function') return
    const address = win.URL.createObjectURL(new Blob([file.text], { type: file.kind === 'style' ? 'text/css' : 'text/javascript' }))
    blobs.set(file.url, address)
    if (file.kind === 'module') modules.add(file.url)
    for (const alias of Array.isArray(file.aliases) ? file.aliases : []) {
      if (typeof alias === 'string' && alias !== '') aliases.set(alias, address)
    }
  }

  return {
    blob,
    remap,
    add(files) {
      if (!Array.isArray(files)) return
      for (const file of files as ShippedText[]) load(file)
      for (const link of Array.from(doc.querySelectorAll<HTMLLinkElement>('link[href]'))) {
        const mapped = blob(link.getAttribute('href') ?? '')
        if (mapped !== undefined) link.setAttribute('href', mapped)
      }
    },
    installImportMap() {
      const imports: Record<string, string> = {}
      const scopes: Record<string, Record<string, string>> = {}
      // The widget's own maps, merged, with shipped copies standing in for their addresses.
      for (const script of Array.from(doc.querySelectorAll('script[type="importmap" i]'))) {
        try {
          const map = JSON.parse(script.textContent ?? '{}') as { imports?: Record<string, unknown>; scopes?: Record<string, Record<string, unknown>> }
          for (const [name, address] of Object.entries(map.imports ?? {})) imports[name] = remap(String(address))
          for (const [scope, entries] of Object.entries(map.scopes ?? {})) {
            scopes[scope] = Object.fromEntries(Object.entries(entries ?? {}).map(([name, address]) => [name, remap(String(address))]))
          }
        } catch {
          // A map that is not JSON was reported by the host's check; the browser would ignore it too.
        }
      }
      for (const address of modules) imports[address] ??= blobs.get(address) as string
      // A name mapped under a prefix, such as `three/addons/`, resolves to an
      // address the map never names whole; give each shipped module under that
      // prefix's address an exact entry, which wins over the prefix.
      const prefixes = Object.entries(imports).filter(([name, address]) => name.endsWith('/') && address.endsWith('/'))
      for (const address of modules) {
        for (const [name, base] of prefixes) if (address.startsWith(base)) imports[name + address.slice(base.length)] ??= blobs.get(address) as string
      }
      for (const [alias, address] of aliases) imports[alias] ??= address
      if (Object.keys(imports).length === 0 && Object.keys(scopes).length === 0) return
      const map = doc.createElement('script')
      map.type = 'importmap'
      map.textContent = JSON.stringify(Object.keys(scopes).length === 0 ? { imports } : { imports, scopes })
      doc.head.appendChild(map)
    },
  }
}

/**
 * Make `script.src`, `link.href`, and their `setAttribute` forms load a
 * shipped copy when one stands in for the address, including for elements the
 * widget's own code creates.
 */
function patchAddresses(win: Window & typeof globalThis, remap: (url: string) => string): void {
  const patch = (prototype: object, property: string): void => {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, property)
    if (descriptor?.set === undefined || descriptor.get === undefined) return
    const { get, set } = descriptor
    Object.defineProperty(prototype, property, {
      configurable: true,
      enumerable: descriptor.enumerable ?? true,
      get() { return get.call(this) as unknown },
      set(value: unknown) { set.call(this, remap(String(value))) },
    })
  }
  patch(win.HTMLScriptElement.prototype, 'src')
  patch(win.HTMLLinkElement.prototype, 'href')
  const setAttribute = win.Element.prototype.setAttribute
  win.Element.prototype.setAttribute = function (this: Element, name: string, value: string): void {
    const lower = name.toLowerCase()
    const mapped = (lower === 'src' && this instanceof win.HTMLScriptElement) || (lower === 'href' && this instanceof win.HTMLLinkElement)
      ? remap(String(value))
      : value
    setAttribute.call(this, name, mapped)
  }
}
