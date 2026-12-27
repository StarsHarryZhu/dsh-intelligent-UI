/**
 * What the reader sends from a widget, and the choices that then stay as they
 * were sent.
 *
 * A `<form data-send>` sends its fields as one message, each as `Label: value`
 * ({@link formMessage}). A widget asks the reader to choose in three ways: a group of `data-prompt`
 * options, a `<form data-send>`, or its own button whose script reads boxes,
 * radios, or lists and calls `sendPrompt`. Once one of these sends the reader's
 * answer, the controls it came from lock in that state: the chosen option is
 * marked, the others and the fields are disabled, so the reader cannot answer
 * the same question differently. Only sends that hold a choice lock: a lone
 * button, or a form with text fields only, stays as it was. The record of what
 * is locked goes to the page with the other kept values, and comes back on the
 * next load, so a reload shows the answer as it was given.
 * @module dsh-intelligent-ui/frame/answers
 */

import { type Answered, type AnsweredState, MAX_ANSWERED_ENTRIES, readAnswered } from '../widget/messages.ts'
import { LIMITS } from '../widget/policy.ts'
import { fire } from './reserve.ts'
import { writtenText } from './tex.ts'

/** The mark on every element an answer locked; the stylesheet and the runtime read it. */
export const ANSWERED_MARK = 'data-dsh-answered'

/** The mark on the option, or the label of the box or radio, the reader chose. */
const CHOSEN_MARK = 'data-dsh-chosen'

/** Elements that answer. */
const FIELDS = 'input, select, textarea, button'

/** A field element. */
type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement

/** Input types that carry no answer, or one that must not be sent. */
const UNSENT_TYPES = new Set(['submit', 'button', 'reset', 'image', 'file', 'password'])

/** What the runtime calls when a widget sends. */
export interface Answers {
  /** An option was clicked and its message sent: lock its group, if it is one. */
  option(sender: Element): void
  /** A form, or a button's script, sent the fields around `from`: lock them if they hold a choice. */
  fields(from: Element): void
  /** Whether an element lies in something already answered. */
  locked(element: Element): boolean
  /** Lock again what an earlier load locked; changed fields tell the widget, as the reader's input would. */
  restore(record: unknown): void
}

/**
 * Start tracking the answers of one widget.
 * @param doc - the frame's document.
 * @param later - runs a function once the event being dispatched is done, so the widget's own handlers still read the fields.
 * @param report - receives the whole record whenever something new is locked.
 */
export function createAnswers(doc: Document, later: (run: () => void) => void, report: (record: Answered) => void): Answers {
  const record: Answered = { prompts: [], fields: [] }
  const options = (): Element[] => promptsIn(doc)
  const fieldList = (): Field[] => Array.from(doc.querySelectorAll<Field>(FIELDS))

  const save = (): void => {
    if (record.prompts.length > MAX_ANSWERED_ENTRIES) record.prompts.length = MAX_ANSWERED_ENTRIES
    if (record.fields.length > MAX_ANSWERED_ENTRIES) record.fields.length = MAX_ANSWERED_ENTRIES
    report({ prompts: [...record.prompts], fields: record.fields.map(([place, state]) => [place, state]) })
  }

  const option = (sender: Element): void => {
    const group = optionGroup(sender)
    if (group.length < 2) return
    const place = options().indexOf(sender)
    if (place < 0) return
    for (const member of group) member.setAttribute(ANSWERED_MARK, '')
    sender.setAttribute(CHOSEN_MARK, '')
    record.prompts.push(place)
    save()
    later(() => { lockOptions(group, sender) })
  }

  const fields = (from: Element): void => {
    const unit = fieldUnit(from)
    if (unit.length === 0) return
    for (const field of unit) field.setAttribute(ANSWERED_MARK, '')
    later(() => {
      const all = fieldList()
      for (const field of unit) {
        const place = all.indexOf(field)
        if (place >= 0 && !record.fields.some(([known]) => known === place)) record.fields.push([place, stateOf(field)])
      }
      lockFields(unit)
      save()
    })
  }

  const restore = (value: unknown): void => {
    const earlier = readAnswered(value)
    if (earlier === undefined) return
    const all = options()
    for (const place of earlier.prompts) {
      const sender = all[place]
      if (sender === undefined) continue
      const group = optionGroup(sender)
      if (group.length < 2) continue
      for (const member of group) member.setAttribute(ANSWERED_MARK, '')
      sender.setAttribute(CHOSEN_MARK, '')
      lockOptions(group, sender)
      record.prompts.push(place)
    }
    const every = fieldList()
    const unit: Field[] = []
    for (const [place, state] of earlier.fields) {
      const field = every[place]
      if (field === undefined) continue
      if (applyState(field, state)) fire(field)
      field.setAttribute(ANSWERED_MARK, '')
      unit.push(field)
      record.fields.push([place, state])
    }
    lockFields(unit)
  }

  return {
    option,
    fields,
    locked: element => element.closest(`[${ANSWERED_MARK}]`) !== null,
    restore,
  }
}

/** The `data-prompt` elements inside a node, forms aside. */
function promptsIn(node: ParentNode): Element[] {
  return Array.from(node.querySelectorAll('[data-prompt]')).filter(element => !(element instanceof HTMLFormElement))
}

/** The nearest container of an option that holds at least two options, or null. */
function groupRoot(option: Element): Element | null {
  for (let node = option.parentElement; node !== null; node = node.parentElement) {
    if (promptsIn(node).length >= 2) return node
    if (node === option.ownerDocument.body) break
  }
  return null
}

/**
 * The options one option belongs to: those whose nearest container holding at
 * least two options is its own. A lone one, such as a follow-up button beside
 * a question's options, is no choice and has no group.
 */
function optionGroup(sender: Element): Element[] {
  const root = groupRoot(sender)
  if (root === null) return []
  const members = promptsIn(root).filter(member => groupRoot(member) === root)
  return members.length >= 2 ? members : []
}

/** A box, a radio, or a list: a field that holds a choice. */
function isChoice(element: Element): boolean {
  return element instanceof HTMLSelectElement || (element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio'))
}

/**
 * The fields an answer sent from `from` came from: a form's own fields, or
 * those inside the nearest container that holds a choice besides `from`,
 * options aside. Empty when no choice is among them, as for a form of text
 * fields only.
 */
function fieldUnit(from: Element): Field[] {
  const form = from instanceof HTMLFormElement ? from : from.closest('form')
  const fieldsIn = (node: ParentNode): Field[] => Array.from(node.querySelectorAll<Field>(FIELDS)).filter(field => !field.hasAttribute('data-prompt'))
  if (form !== null) {
    const own = fieldsIn(form)
    return own.some(isChoice) ? own : []
  }
  for (let node = from.parentElement; node !== null; node = node.parentElement) {
    const own = fieldsIn(node)
    if (own.some(field => field !== from && isChoice(field))) return own
    if (node === from.ownerDocument.body) break
  }
  return []
}

/** Disable a group of options and mark the chosen one as pressed. */
function lockOptions(group: readonly Element[], chosen: Element): void {
  for (const member of group) {
    if (member instanceof HTMLButtonElement || member instanceof HTMLInputElement) member.disabled = true
    member.setAttribute('aria-disabled', 'true')
  }
  chosen.setAttribute('aria-pressed', 'true')
}

/** Disable fields, and mark the label of each checked box or radio as chosen. */
function lockFields(unit: readonly Field[]): void {
  for (const field of unit) {
    field.disabled = true
    if (!(field instanceof HTMLInputElement) || (field.type !== 'checkbox' && field.type !== 'radio')) continue
    const label = field.labels?.[0]
    // A label that holds other fields too is a layout box, not this choice's own.
    if (label === undefined || label.querySelectorAll(FIELDS).length > 1) continue
    label.setAttribute(ANSWERED_MARK, '')
    if (field.checked) label.setAttribute(CHOSEN_MARK, '')
  }
}

/** The state a field is in now, as the record keeps it. */
function stateOf(field: Field): AnsweredState {
  if (field instanceof HTMLButtonElement) return null
  if (field instanceof HTMLSelectElement) return Array.from(field.options).flatMap((option, index) => (option.selected ? [index] : []))
  if (field instanceof HTMLInputElement) {
    if (field.type === 'checkbox' || field.type === 'radio') return field.checked
    if (UNSENT_TYPES.has(field.type)) return null
  }
  return field.value.slice(0, 2000)
}

/** Put a field back in a recorded state; true when that changed it. */
function applyState(field: Field, state: AnsweredState): boolean {
  if (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio')) {
    if (typeof state !== 'boolean' || field.checked === state) return false
    field.checked = state
    return true
  }
  if (field instanceof HTMLSelectElement) {
    if (!Array.isArray(state)) return false
    let changed = false
    Array.from(field.options).forEach((option, index) => {
      const selected = state.includes(index)
      if (option.selected !== selected) {
        option.selected = selected
        changed = true
      }
    })
    return changed
  }
  if (field instanceof HTMLButtonElement || typeof state !== 'string' || field.value === state) return false
  if (field instanceof HTMLInputElement && ['file', 'password'].includes(field.type)) return false
  field.value = state
  return true
}

/**
 * The message a `<form data-send>` sends: its `data-send` text, then each
 * answered field as `Label: value`, joined with a middle dot. Fields are read
 * in document order, one entry per name; a password is never sent.
 */
export function formMessage(form: HTMLFormElement): string {
  const lead = (form.getAttribute('data-send') ?? '').trim()
  const values = new Map<string, string[]>()
  for (const element of Array.from(form.elements)) {
    const field = element as HTMLInputElement
    if (typeof field.name !== 'string' || field.name === '' || field.matches(':disabled')) continue
    const answer = fieldValues(field)
    if (answer.length > 0) values.set(field.name, [...(values.get(field.name) ?? []), ...answer])
  }
  const parts = Array.from(values, ([name, answer]) => `${fieldLabel(form, name)}: ${answer.join(', ')}`)
  return [lead, parts.join(' · ')].filter(part => part !== '').join(' — ').slice(0, LIMITS.maxPromptChars)
}

/** What one field answers: nothing, one value, or each chosen option. */
function fieldValues(field: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): string[] {
  if (field instanceof HTMLInputElement) {
    if (UNSENT_TYPES.has(field.type)) return []
    if (field.type === 'checkbox' || field.type === 'radio') {
      if (!field.checked) return []
      // A choice reads as its written value, or as its label when it has none.
      const written = field.hasAttribute('value') ? field.value.trim() : ''
      return [written !== '' ? written : labelText(field) || 'yes']
    }
  } else if (field instanceof HTMLSelectElement) {
    return Array.from(field.selectedOptions)
      .map(option => (option.hasAttribute('value') ? option.value : option.text).trim())
      .filter(value => value !== '')
  } else if (!(field instanceof HTMLTextAreaElement)) {
    return []
  }
  const value = field.value.trim()
  return value === '' ? [] : [value]
}

/** The label of one named field: `data-label`, its group's legend, its own label, or its name. */
function fieldLabel(form: HTMLFormElement, name: string): string {
  const field = Array.from(form.elements).find(element => (element as HTMLInputElement).name === name) as HTMLInputElement | undefined
  const explicit = (field?.getAttribute('data-label') ?? field?.closest('[data-label]')?.getAttribute('data-label'))?.trim()
  if (explicit !== undefined && explicit !== '') return explicit
  const grouped = field !== undefined && (field.type === 'radio' || field.type === 'checkbox')
  const legend = grouped ? field.closest('fieldset')?.querySelector('legend') : undefined
  const shown = legend === undefined || legend === null ? '' : writtenText(legend).trim()
  if (shown !== '') return shown
  const label = grouped ? '' : labelText(field)
  if (label !== '') return label
  const spaced = name.replace(/[_-]+/gu, ' ').trim()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** The text of a field's label, without the text of the controls inside it. */
function labelText(field: HTMLInputElement | undefined): string {
  const label = field?.labels?.[0]
  if (label === undefined) return ''
  const copy = label.cloneNode(true) as HTMLElement
  for (const inner of Array.from(copy.querySelectorAll('input, select, textarea, button'))) inner.remove()
  return writtenText(copy).replace(/\s+/gu, ' ').trim()
}
