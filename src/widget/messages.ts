/**
 * The messages between a widget frame and the page that holds it.
 *
 * The page sends the theme, the widget's source as it streams, its saved
 * values, and the shipped libraries it names. The frame sends its height, what
 * the widget asks the page to do, and what went wrong. Every message carries
 * the {@link CHANNEL} mark, so neither side mistakes another script's message
 * for one of these. The page trusts nothing the frame sends: the widget's code
 * runs in the same frame and can post anything, so the page checks every
 * message against these shapes and its own limits.
 * @module dsh-intelligent-ui/widget/messages
 */

import type { LibraryKind } from './libs.ts'

/** A JSON value. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

/** The mark every message of this protocol carries. */
export const CHANNEL = 'dsh-intelligent-ui'

/** One shipped file, sent as text so the frame can load it from a `blob:` address. */
export interface ShippedText {
  /** The code-host address the widget wrote, which the shipped copy stands in for. */
  url: string
  kind: LibraryKind
  text: string
  /** Bare names a module of this file is imported by, such as `three`, which the frame's import map points here. */
  aliases?: string[]
}

/** What the page sends the frame. */
export type ToFrame =
  | { channel: typeof CHANNEL; t: 'theme'; vars: Record<string, string>; dark: boolean; lang: string }
  | {
    channel: typeof CHANNEL
    t: 'render'
    html: string
    /** True once the whole source has arrived and been checked: the scripts may run. */
    final: boolean
    /** What the widget kept with `dsh.state`. */
    state?: Json
    /** Saved control values by element id. */
    controls?: Record<string, Json>
    /** What the reader has already answered, to show as chosen and locked. */
    answered?: Answered
    /** The line of the source each script's text starts on, in document order, so an error names the widget's own line. */
    lines?: number[]
    /** Literal local image references already in html, never resolved paths. */
    images?: string[]
  }
  | { channel: typeof CHANNEL; t: 'libs'; files: ShippedText[] }

/** A place in the frame for the page to display one image. */
export interface ImageBox {
  index: number
  x: number
  y: number
  width: number
  height: number
  cover: boolean
}

/** What the frame sends the page. */
export type FromFrame =
  | { channel: typeof CHANNEL; t: 'height'; h: number }
  | { channel: typeof CHANNEL; t: 'send'; text: string }
  | { channel: typeof CHANNEL; t: 'open'; url: string }
  | { channel: typeof CHANNEL; t: 'images'; boxes: ImageBox[] }
  | { channel: typeof CHANNEL; t: 'preview'; index: number }
  | { channel: typeof CHANNEL; t: 'state'; value: Json }
  | { channel: typeof CHANNEL; t: 'controls'; value: Record<string, Json> }
  | { channel: typeof CHANNEL; t: 'answered'; value: Answered }
  | { channel: typeof CHANNEL; t: 'error'; message: string }
  | { channel: typeof CHANNEL; t: 'ran' }
  | { channel: typeof CHANNEL; t: 'scroll'; input: ScrollInput; key?: string }

/**
 * The choices a reader has sent from a widget. Once an option of a group, or a
 * set of fields holding a choice, has sent the reader's answer, those controls
 * stay as they were sent and take no other answer. Elements are named by their
 * place in the widget, which is the same on every load because the source is.
 */
export interface Answered {
  /** Places of the chosen options among the widget's `data-prompt` elements, in document order. */
  prompts: number[]
  /**
   * Each locked field: its place among the widget's `input`, `select`,
   * `textarea`, and `button` elements, and the state it was sent in — checked
   * for a box or a radio, the chosen option places of a list, the text of a
   * field, or null for a button.
   */
  fields: Array<[number, AnsweredState]>
}

/** The state one locked field was sent in. */
export type AnsweredState = boolean | string | number[] | null

/** Most options, and most fields, one record of answers names. */
export const MAX_ANSWERED_ENTRIES = 500

/**
 * Read a record of answers, as the page checks one from a frame and the frame
 * reads one handed back: entries of the wrong shape are dropped.
 * @param value - the posted or kept value.
 * @returns the record, or undefined when it is not one at all.
 */
export function readAnswered(value: unknown): Answered | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const { prompts, fields } = value as { prompts?: unknown; fields?: unknown }
  const place = (entry: unknown): entry is number => Number.isInteger(entry) && (entry as number) >= 0
  return {
    prompts: Array.isArray(prompts) ? prompts.filter(place).slice(0, MAX_ANSWERED_ENTRIES) : [],
    fields: Array.isArray(fields)
      ? fields.filter((entry): entry is [number, AnsweredState] => Array.isArray(entry) && entry.length === 2 && place(entry[0]) && isAnsweredState(entry[1]))
        .slice(0, MAX_ANSWERED_ENTRIES)
      : [],
  }
}

/** Whether a value is the state of a locked field. */
function isAnsweredState(value: unknown): value is AnsweredState {
  return value === null || typeof value === 'boolean' || typeof value === 'string'
    || (Array.isArray(value) && value.every(entry => Number.isInteger(entry) && (entry as number) >= 0))
}

/**
 * How the reader started to scroll inside a frame. A frame's input events never
 * reach the page, yet a frame that cannot scroll passes the scroll itself on to
 * the chat; the chat tells the reader's scrolling from its own by these events,
 * so the frame names them and the page repeats them on the frame's element.
 */
export type ScrollInput = 'wheel' | 'touch' | 'key'

/** The keys that scroll, as the chat counts them. */
export const SCROLL_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])

/** Least time between two scroll inputs a frame reports, in milliseconds. */
export const SCROLL_INTERVAL_MS = 50

/**
 * The `:root` declarations of a theme's variables, as the frame's document and
 * its runtime both write them: a name that is not a custom property, or a value
 * that could end the rule, is left out.
 * @param vars - the variables by name, as the page read them.
 * @returns the declarations, joined with semicolons.
 */
export function themeDeclarations(vars: unknown): string {
  const entries = typeof vars === 'object' && vars !== null ? Object.entries(vars as Record<string, unknown>) : []
  return entries
    .filter((entry): entry is [string, string] => /^--[\w-]+$/u.test(entry[0]) && typeof entry[1] === 'string' && !/[;{}<>]/u.test(entry[1]))
    .map(([name, value]) => `${name}:${value}`)
    .join(';')
}

/** A language tag a frame's document may carry. */
export const LANGUAGE_TAG = /^[A-Za-z]{2,3}(?:-\w{2,8})*$/u

/** A message of either direction without its channel mark, as a sender writes it. */
export type Unmarked<M> = M extends unknown ? Omit<M, 'channel'> : never
