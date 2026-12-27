/**
 * Make room for local images without giving this document their bytes, URLs
 * or load events. The page paints them over the transparent placeholders.
 * @module dsh-intelligent-ui/frame/images
 */

import type { ImageBox } from '../widget/messages.ts'
import { LIMITS } from '../widget/policy.ts'

/** Remove local sources while the fragment is still inert, including during streaming. */
export function reserveImages(fragment: DocumentFragment, names: string[]): void {
  if (!names.length) return
  for (const img of fragment.querySelectorAll('img[src]')) {
    const index = names.indexOf(img.getAttribute('src')?.trim() ?? '')
    if (index < 0) continue
    img.removeAttribute('src')
    img.removeAttribute('srcset')
    img.setAttribute('data-dsh-local', String(index))
  }
}

/** Reuse the height pass to follow layout, including a tab switch that leaves height unchanged. */
export function watchImages(win: Window & typeof globalThis, schedule: () => void, report: (boxes: ImageBox[]) => void): () => void {
  const body = win.document.body
  const images = Array.from(body.querySelectorAll<HTMLImageElement>('img[data-dsh-local]')).slice(0, LIMITS.maxLocalImages)
  if (!images.length) return () => {}
  new win.MutationObserver(schedule).observe(body, { subtree: true, childList: true, attributes: true, characterData: true })
  win.addEventListener('scroll', schedule, true)
  win.addEventListener('resize', schedule)
  if (typeof win.ResizeObserver === 'function') {
    const observer = new win.ResizeObserver(schedule)
    for (const image of images) observer.observe(image)
  }
  let last = '[]'
  return () => {
    const boxes: ImageBox[] = []
    for (const image of images) {
      const { x, y, width, height } = image.getBoundingClientRect()
      if (!image.isConnected || image.hidden || !width || !height || image.hasAttribute('src')) continue
      const style = win.getComputedStyle(image)
      if (style.visibility === 'hidden') continue
      boxes.push({ index: Number(image.dataset.dshLocal), x, y, width, height, cover: style.objectFit === 'cover' })
    }
    const next = JSON.stringify(boxes)
    if (next === last) return
    last = next
    report(boxes)
  }
}
