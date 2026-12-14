/**
 * Formulas in a widget's text: which delimiters mark one, and which dollar
 * signs are prices.
 */

import { describe, expect, it } from 'vitest'
import { findMath, mentionsTex } from '../src/widget/tex.ts'

/** The formulas of a text, as `[tex, display]` pairs. */
function found(text: string): Array<[string, boolean]> {
  return findMath(text).map(span => [span.tex, span.display])
}

describe('the formulas in a text', () => {
  it('reads all four delimiters', () => {
    expect(found('Area $x^2$, ratio \\(\\frac{a}{b}\\), then $$\\int_0^1 x\\,dx$$ and \\[e^{i\\pi}+1=0\\].')).toEqual([
      ['x^2', false],
      ['\\frac{a}{b}', false],
      ['\\int_0^1 x\\,dx', true],
      ['e^{i\\pi}+1=0', true],
    ])
  })

  it('keeps the delimiters in the span it reports', () => {
    const text = 'so $a+b$ holds'
    const [span] = findMath(text)
    expect(text.slice(span?.start, span?.end)).toBe('$a+b$')
  })

  it('takes a display environment whole', () => {
    expect(found('Solve \\begin{cases} x+y=1 \\\\ x-y=0 \\end{cases} now')).toEqual([['\\begin{cases} x+y=1 \\\\ x-y=0 \\end{cases}', true]])
    expect(found('\\begin{document} text \\end{document}')).toEqual([])
  })

  it('leaves prices alone', () => {
    for (const text of ['It costs $5 and $10.', 'From $5-$10 a month', 'Pay $29 per seat, $1,450 in all', '$ 5 $', 'A lone $ sign', '($5)/($10)']) {
      expect(found(text), text).toEqual([])
    }
  })

  it('gives up an opening dollar at the next one that cannot close it', () => {
    expect(found('$5 and $x$')).toEqual([['x', false]])
  })

  it('treats an escaped dollar as a dollar sign', () => {
    expect(found('\\$5 and \\$10')).toEqual([])
    expect(found('$a \\$ b$')).toEqual([['a \\$ b', false]])
  })

  it('does not run an inline formula across a blank line', () => {
    expect(found('$a\n\nb$')).toEqual([])
    expect(found('$a\nb$')).toEqual([['a\nb', false]])
  })

  it('needs something between the delimiters', () => {
    expect(found('$$ $$ and \\( \\) and $$')).toEqual([])
  })
})

describe('whether a source may show a formula', () => {
  it('says yes for formulas in markup or in code', () => {
    expect(mentionsTex('<p>Area $x^2$</p>')).toBe(true)
    expect(mentionsTex("out.textContent = '\\\\(' + n + '\\\\)'")).toBe(true)
    expect(mentionsTex("out.textContent = '$' + n + '^2$'")).toBe(true)
    expect(mentionsTex('<script src="https://cdn.jsdelivr.net/npm/katex@0.16/dist/katex.min.js"></script>')).toBe(true)
  })

  it('says no for prices and template literals', () => {
    expect(mentionsTex("total.textContent = '$' + (seats.value * 29).toLocaleString()")).toBe(false)
    expect(mentionsTex('el.style.transform = `translate(${x}px,${y}px)`')).toBe(false)
    expect(mentionsTex('<p>It costs $5 and $10.</p>')).toBe(false)
  })
})
