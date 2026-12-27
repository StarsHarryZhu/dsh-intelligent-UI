/**
 * Local images stay on the page. Only literal destinations from the widget's
 * source can name a file. The frame supplies placement, never a file request.
 * @module dsh-intelligent-ui/client/images
 */

import { useState, type ReactNode } from 'react'
import type { ImageBox } from '../widget/messages.ts'
import { LIMITS } from '../widget/policy.ts'
import { attribute, pieces } from '../widget/scan.ts'

interface ImageReference {
  literal: string
  path?: string
  alt?: string
  link: boolean
}

const ABSOLUTE = /^(?:[a-z]:)?\//iu
const IMAGE = /\.(?:avif|bmp|gif|jpe?g|png|webp)$/iu
const INVALID = /[\u0000-\u001f\u007f]|^\/\/|(?:^|\/)\.\.(?:\/|$)/u

function validPath(path: string): boolean {
  return !INVALID.test(path) && !path.replace(/^[a-z]:\//iu, '').includes(':')
}

/** Decode once, rejecting shares, schemes, drive-relative paths and traversal. */
function imagePath(literal: string): string | undefined {
  if (literal.length > LIMITS.maxLinkChars) return undefined
  let path: string
  try {
    path = decodeURIComponent(literal.split(/[?#]/u, 1)[0] ?? '').replaceAll('\\', '/')
  } catch {
    return undefined
  }
  if (/^file:\/\/\//iu.test(path)) path = path.slice(7).replace(/^\/([a-z]:\/)/iu, '$1')
  return IMAGE.test(path) && validPath(path) ? path : undefined
}

/** Resolve the Chat node's working directory only on the trusted side. */
function resolve(path: string, cwd?: string): string | undefined {
  if (ABSOLUTE.test(path)) return path
  if (typeof cwd !== 'string') return undefined
  const root = cwd.replaceAll('\\', '/')
  if (!ABSOLUTE.test(root) || !validPath(root)) return undefined
  return root.replace(/\/+$/u, '') + '/' + path.replace(/^(?:\.\/)+/u, '')
}

/** A link alone cannot request an inline image, or an image alone a preview. */
export function imageReferences(html: string, cwd?: string): ImageReference[] {
  const refs = new Map<string, ImageReference>()
  for (const tag of pieces(html)) {
    if (tag.kind !== 'tag' || !tag.complete || tag.closing || (tag.name !== 'img' && tag.name !== 'a')) continue
    const literal = attribute(tag, tag.name === 'img' ? 'src' : 'href')?.trim()
    if (!literal) continue
    let ref = refs.get(literal)
    if (!ref) {
      if (refs.size >= LIMITS.maxLocalImages) continue
      const path = imagePath(literal)
      if (!path) continue
      ref = { literal, path: resolve(path, cwd), link: false }
      refs.set(literal, ref)
    }
    if (tag.name === 'a') ref.link = true
    else ref.alt = attribute(tag, 'alt') ?? ''
  }
  return [...refs.values()]
}

/** Same authenticated, deployment-relative image route as Chat's Markdown. */
function mediaUrl(path: string | undefined): string | undefined {
  if (path === undefined || !/^(?:https?:\/\/|dsh-app:\/\/app\/)/u.test(document.baseURI)) return undefined
  const url = new URL('api/file', document.baseURI)
  if (url.protocol !== location.protocol || url.host !== location.host) return undefined
  url.searchParams.set('path', path)
  return url.href
}

/** Fit the image in its reserved space without exposing even its size to the script. */
function ImageContent({ src, alt, cover, missing }: { src?: string; alt: string; cover: boolean; missing: string }): ReactNode {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <span className="dsh-iui-note">{missing} {alt}</span>
  return <img src={src} alt={alt} referrerPolicy="no-referrer" style={{ objectFit: cover ? 'cover' : 'contain' }} onError={() => setFailed(true)} />
}

/** The holder clips these boxes to this card. They never intercept a click. */
export function LocalImages({ refs, boxes, missing }: { refs: ImageReference[]; boxes: ImageBox[]; missing: string }): ReactNode {
  return boxes.map(({ index, x, y, width, height, cover }, i) => {
    const ref = refs[index]
    if (ref?.alt === undefined) return null
    const src = mediaUrl(ref.path)
    return (
      <div className="dsh-iui-image" key={i} style={{ left: x, top: y, width, height }}>
        <ImageContent key={src} src={src} alt={ref.alt} cover={cover} missing={missing} />
      </div>
    )
  })
}
