/**
 * The frame runtime, run the way a frame runs it: the built script inside the
 * document `frameDocument` writes, in a DOM of its own. What only a real
 * browser has — the sandbox, the content policy, blob addresses, import maps —
 * is covered by the browser check in docs/VERIFY.md.
 */

import { JSDOM, VirtualConsole } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { frameDocument } from '../src/client/document.ts'
import { CHANNEL } from '../src/widget/messages.ts'
import { TEX_SCRIPT } from '../src/widget/tex.ts'
import { framePolicy, LIMITS } from '../src/widget/policy.ts'
import { bundledText, shippedFile } from './helpers.ts'

const PARTS = { runtime: bundledText('frame/main.runtime'), css: bundledText('frame/base.css'), policy: framePolicy() }

/** One frame under test. */
interface Frame {
  window: JSDOM['window'] & Record<string, any>
  document: Document
  /** Messages the frame posted to the page, in order. */
  out: Array<Record<string, any>>
  /** Deliver a message as the page would. */
  post(message: Record<string, unknown>): void
  /** Let queued frames and promises run. */
  settle(): Promise<void>
  /** Messages of one type. */
  sent(type: string): Array<Record<string, any>>
}

/** Open a frame's document and take the page's side of its channel. */
function openFrame(loadResources = false): Frame {
  const dom = new JSDOM(frameDocument(PARTS, { vars: { '--text-primary': 'rgb(10, 10, 10)' }, dark: false, lang: 'en' }), {
    runScripts: 'dangerously',
    ...(loadResources ? { resources: 'usable' as const } : {}),
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole(),
  })
  const window = dom.window as Frame['window']
  const out: Frame['out'] = []
  // A top-level document is its own parent, so what the frame posts arrives here.
  window.postMessage = ((data: Record<string, any>) => { out.push(data) }) as never
  window.CSS ??= { escape: (text: string) => text.replace(/["\\]/gu, '\\$&') }
  return {
    window,
    document: window.document,
    out,
    post: (message) => { window.dispatchEvent(new window.MessageEvent('message', { data: { channel: CHANNEL, ...message }, source: window as never })) },
    settle: () => new Promise((resolve) => { setTimeout(resolve, 60) }),
    sent: type => out.filter(message => message.t === type),
  }
}

/** Open a frame and run a whole widget in it. */
async function run(html: string, extra: Record<string, unknown> = {}, loadResources = false): Promise<Frame> {
  const frame = openFrame(loadResources)
  // The page sends a widget only after the frame's own document has loaded.
  await frame.settle()
  frame.post({ t: 'render', html, final: true, ...extra })
  await frame.settle()
  return frame
}

describe('the document a frame opens with', () => {
  it('holds one script, the runtime, and an empty body', () => {
    const frame = openFrame()
    expect(frame.document.querySelectorAll('script')).toHaveLength(1)
    expect(frame.document.head.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')).toBe(framePolicy())
    expect(frame.document.body.childNodes).toHaveLength(0)
    expect(frame.document.documentElement.lang).toBe('en')
  })

  it('gives the widget its helpers before any of its code runs', () => {
    const { window } = openFrame()
    expect(typeof window.sendPrompt).toBe('function')
    expect(typeof window.openLink).toBe('function')
    expect(Object.keys(window.dsh).sort()).toEqual(['math', 'state', 'theme'])
    expect(Object.keys(window.dsh.math).sort()).toEqual(['binomial', 'derivative', 'erf', 'factorial', 'gamma', 'integrate', 'limit', 'root'])
    expect(window.dsh.math.integrate((x: number) => x * x, 0, 3)).toBeCloseTo(9, 10)
    expect(window.dsh.math.derivative((x: number) => x ** 3, 2)).toBeCloseTo(12, 6)
    expect(window.dsh.math.limit((x: number) => Math.sin(x) / x, 0)).toBeCloseTo(1, 8)
    expect(window.dsh.math.root((x: number) => x * x - 2, 0, 2)).toBeCloseTo(Math.SQRT2, 12)
  })
})

describe('while the source streams in', () => {
  it('shows each prefix without running any script', async () => {
    const frame = openFrame()
    frame.post({ t: 'render', html: '<p id="a">One</p><script>window.ranEarly = true</script><button onclick="window.clicked = true" id="b">Go</button>', final: false })
    await frame.settle()
    expect(frame.document.getElementById('a')?.textContent).toBe('One')
    expect(frame.window.ranEarly).toBeUndefined()
    expect(frame.sent('ran')).toEqual([])
    expect(frame.sent('height').length).toBeGreaterThan(0)
  })

  it('leaves inline event handlers off until the source is whole', async () => {
    const frame = openFrame()
    const html = '<button id="b" onclick="window.clicked = true">Go</button><img id="i" onload="window.loaded = true" onerror="window.failed = true" src="data:,">'
    frame.post({ t: 'render', html, final: false })
    await frame.settle()
    expect(frame.document.getElementById('b')?.hasAttribute('onclick')).toBe(false)
    expect(frame.document.getElementById('i')?.hasAttribute('onerror')).toBe(false)
    ;(frame.document.getElementById('b') as HTMLElement).click()
    expect(frame.window.clicked).toBeUndefined()
    frame.post({ t: 'render', html, final: true })
    await frame.settle()
    ;(frame.document.getElementById('b') as HTMLElement).click()
    expect(frame.window.clicked).toBe(true)
  })

  it('reports no error before the widget runs', async () => {
    const frame = openFrame()
    frame.post({ t: 'render', html: '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/x@1/x.css">', final: false })
    frame.window.dispatchEvent(new frame.window.Event('error'))
    frame.document.querySelector('link')?.dispatchEvent(new frame.window.Event('error'))
    await frame.settle()
    expect(frame.sent('error')).toEqual([])
  })

  it('keeps the nodes it already has and adds what is new', async () => {
    const frame = openFrame()
    frame.post({ t: 'render', html: '<div class="card"><h3>Cost</h3><p>Sea', final: false })
    const card = frame.document.querySelector('.card')
    const heading = frame.document.querySelector('h3')
    frame.post({ t: 'render', html: '<div class="card wide"><h3>Cost</h3><p>Seats: 8</p><p>New</p></div><ul><li>a</li></ul>', final: false })
    expect(frame.document.querySelector('.card')).toBe(card)
    expect(frame.document.querySelector('h3')).toBe(heading)
    expect(card?.className).toBe('card wide')
    expect([...frame.document.querySelectorAll('p')].map(p => p.textContent)).toEqual(['Seats: 8', 'New'])
    expect(frame.document.querySelectorAll('li')).toHaveLength(1)
    frame.post({ t: 'render', html: '<p>Only this</p>', final: false })
    expect(frame.document.body.innerHTML).toBe('<p>Only this</p>')
  })
})

describe('once the source is whole', () => {
  it('runs the scripts once, in order, with the page looking as if it had just loaded', async () => {
    const frame = await run(`<p id="out"></p>
<script>window.order = ['first:' + document.readyState]; document.addEventListener('DOMContentLoaded', () => { window.order.push('ready:' + document.readyState) }); window.addEventListener('load', () => { window.order.push('load:' + document.readyState) })</script>
<script type="application/json" id="rows">[1, 2, 3]</script>
<script>window.order.push('second'); document.getElementById('out').textContent = JSON.parse(document.getElementById('rows').textContent).length</script>`)
    expect(frame.window.order).toEqual(['first:loading', 'second', 'ready:interactive', 'load:complete'])
    expect(frame.document.getElementById('out')?.textContent).toBe('3')
    expect(frame.sent('ran')).toHaveLength(1)
  })

  it('waits for a written external script before the next one, as the parser would', async () => {
    const frame = await run(`<script>window.order = ['first']</script>
<script src="data:text/javascript,window.order.push('external')"></script>
<script src="data:text/javascript,window.order.push('async')" async></script>
<script>window.order.push('after')</script>`, {}, true)
    await frame.settle()
    const order = frame.window.order as string[]
    expect(order.filter(entry => entry !== 'async')).toEqual(['first', 'external', 'after'])
    expect(order).toContain('async')
  })

  it('ignores every later render, so a widget cannot be swapped under the reader', async () => {
    const frame = await run('<p id="a">Kept</p><script>window.runs = (window.runs ?? 0) + 1</script>')
    frame.post({ t: 'render', html: '<p id="a">Changed</p><script>window.runs += 1</script>', final: true })
    await frame.settle()
    expect(frame.document.getElementById('a')?.textContent).toBe('Kept')
    expect(frame.window.runs).toBe(1)
    expect(frame.sent('ran')).toHaveLength(1)
  })

  it('reports a script\'s error and goes on to the next script', async () => {
    const frame = await run('<p id="out">before</p>\n<script>\nmissingFunction()\n</script>\n<script>document.getElementById("out").textContent = "after"</script>')
    expect(frame.document.getElementById('out')?.textContent).toBe('after')
    const errors = frame.sent('error')
    expect(errors).toHaveLength(1)
    expect(errors[0]?.message).toMatch(/missingFunction is not defined/u)
  })

  it('names the widget\'s own line in an error, from the lines the page sends', async () => {
    const frame = await run('<p>a</p>\n<p>b</p>\n<script>\n\nmissingFunction()\n</script>', { lines: [3] })
    expect(frame.sent('error')[0]?.message).toMatch(/missingFunction is not defined \(line 5\)/u)
  })

  it('reports at most five errors', async () => {
    const frame = await run(Array.from({ length: 9 }, (_, index) => `<script>fail${index}()</script>`).join('\n'))
    expect(frame.sent('error')).toHaveLength(5)
  })
})

describe('what a widget keeps', () => {
  it('hands back the kept state as a copy, and posts each new value', async () => {
    const frame = await run('<script>window.first = dsh.state.get(); window.first.count = 99; window.second = dsh.state.get()</script>', { state: { count: 2 } })
    expect(frame.window.second).toEqual({ count: 2 })
    expect(frame.window.dsh.state.set({ count: 3, list: ['a'] })).toBe(true)
    expect(frame.sent('state').at(-1)?.value).toEqual({ count: 3, list: ['a'] })
    expect(frame.window.dsh.state.get()).toEqual({ count: 3, list: ['a'] })
  })

  it('has no state before the widget sets one', async () => {
    const frame = await run('<script>window.first = dsh.state.get()</script>')
    expect(frame.window.first).toBeUndefined()
  })

  it('refuses a state that is not JSON or is too large, and says so', async () => {
    const frame = await run('<p>x</p>')
    expect(frame.window.dsh.state.set('x'.repeat(LIMITS.maxStateChars))).toBe(false)
    const loop: Record<string, unknown> = {}
    loop.self = loop
    expect(frame.window.dsh.state.set(loop)).toBe(false)
    expect(frame.sent('state')).toEqual([])
    expect(frame.sent('error')[0]?.message).toMatch(/dsh\.state\.set/u)
  })

  it('puts kept control values back before the scripts read them, then tells the scripts', async () => {
    const frame = await run(`<input id="seats" type="range" min="1" max="50" value="8"><input id="agree" type="checkbox">
<select id="plan"><option value="a">A</option><option value="b">B</option></select><textarea id="note"></textarea><span id="out"></span>
<script>
window.atStart = [seats.value, agree.checked, plan.value, note.value]
window.heard = []
seats.addEventListener('input', () => { window.heard.push(seats.value); out.textContent = seats.value })
</script>`, { controls: { seats: '20', agree: true, plan: 'b', note: 'hello', gone: 'x', out: 'not a control' } })
    expect(frame.window.atStart).toEqual(['20', true, 'b', 'hello'])
    // The replay tells the scripts first; the walk that measures the widget ends on the same value.
    expect(frame.window.heard[0]).toBe('20')
    expect(frame.window.heard.at(-1)).toBe('20')
    expect((frame.document.getElementById('seats') as HTMLInputElement).value).toBe('20')
    expect(frame.document.getElementById('out')?.textContent).toBe('20')
  })

  it('posts the values of controls with an id as the reader changes them', async () => {
    const frame = await run(`<input id="name"><input id="agree" type="checkbox"><input type="text" class="anonymous">
<input id="secret" type="password"><div data-keep="false"><input id="scratch"></div>
<select id="many" multiple><option value="a">A</option><option value="b">B</option><option value="c">C</option></select>`)
    const type = (id: string, value: string): void => {
      const input = frame.document.getElementById(id) as HTMLInputElement
      input.value = value
      input.dispatchEvent(new frame.window.Event('input', { bubbles: true }))
    }
    type('name', 'Ada')
    type('secret', 'hunter2')
    type('scratch', 'draft')
    ;(frame.document.querySelector('.anonymous') as HTMLInputElement).dispatchEvent(new frame.window.Event('input', { bubbles: true }))
    const box = frame.document.getElementById('agree') as HTMLInputElement
    box.click()
    const many = frame.document.getElementById('many') as HTMLSelectElement
    ;(many.options[0] as HTMLOptionElement).selected = true
    ;(many.options[2] as HTMLOptionElement).selected = true
    many.dispatchEvent(new frame.window.Event('change', { bubbles: true }))
    await frame.settle()
    expect(frame.sent('controls').at(-1)?.value).toEqual({ name: 'Ada', agree: true, many: ['a', 'c'] })
  })

  it('keeps a radio group as each button\'s own state', async () => {
    const frame = await run('<input type="radio" name="p" id="p1" value="1" checked><input type="radio" name="p" id="p2" value="2"><input type="radio" name="p" value="3">')
    ;(frame.document.getElementById('p2') as HTMLInputElement).click()
    await frame.settle()
    expect(frame.sent('controls').at(-1)?.value).toEqual({ p1: false, p2: true })
  })
})

describe('what a widget may ask of the page', () => {
  it('reserves a local image without loading it and reports placement and clicks only by index', async () => {
    const frame = openFrame()
    const html = '<a href="plots/a.png"><img src="plots/a.png" style="object-fit:cover" alt="Plot"></a><img src="data:image/gif;base64,AA==">'
    const images = ['plots/a.png']
    frame.post({ t: 'render', html, final: false, images })
    const img = frame.document.images[0]!
    expect(img.hasAttribute('src')).toBe(false)
    expect(frame.document.images[1]?.src).toBe('data:image/gif;base64,AA==')
    let y = 20
    img.getBoundingClientRect = () => new frame.window.DOMRect(10, y, 150, 80)
    await frame.settle()
    expect(frame.sent('images')).toEqual([])
    frame.post({ t: 'render', html, final: true, images })
    await frame.settle()
    expect(frame.sent('images').at(-1)?.boxes).toEqual([{ index: 0, x: 10, y: 20, width: 150, height: 80, cover: true }])
    img.click()
    expect(frame.sent('preview')).toEqual([{ channel: CHANNEL, t: 'preview', index: 0 }])
    expect(frame.sent('open')).toEqual([])
    y = 40
    frame.window.dispatchEvent(new frame.window.Event('scroll'))
    await frame.settle()
    expect(frame.sent('images').at(-1)?.boxes[0].y).toBe(40)
    img.remove()
    await frame.settle()
    expect(frame.sent('images').at(-1)?.boxes).toEqual([])
  })

  it('asks to send a message from sendPrompt and from a data-prompt element', async () => {
    const frame = await run('<button id="a" data-prompt="  Explain step 2  "><b id="inner">Explain</b></button><button id="b" data-prompt=" ">Empty</button><button id="c">Next</button><script>c.addEventListener("click", () => { sendPrompt("Next question") })</script>')
    ;(frame.document.getElementById('inner') as HTMLElement).click()
    ;(frame.document.getElementById('b') as HTMLElement).click()
    ;(frame.document.getElementById('c') as HTMLElement).click()
    expect(frame.sent('send').map(message => message.text)).toEqual(['Explain step 2', 'Next question'])
  })

  it('asks the page to open a link instead of leaving its document', async () => {
    const frame = await run('<a id="out" href="https://example.org/paper?x=1">Paper</a><a id="hash" href="#part">Part</a><a id="js" href="javascript:void 0">No</a><a id="mail" href="mailto:a@example.org">Mail</a><p id="part"></p>')
    const clicked = ['out', 'hash', 'js', 'mail'].map((id) => {
      const event = new frame.window.MouseEvent('click', { bubbles: true, cancelable: true })
      frame.document.getElementById(id)?.dispatchEvent(event)
      return event.defaultPrevented
    })
    expect(clicked).toEqual([true, false, true, true])
    expect(frame.sent('open').map(message => message.url)).toEqual(['https://example.org/paper?x=1'])
    frame.window.openLink('https://example.org/direct')
    expect(frame.sent('open').at(-1)?.url).toBe('https://example.org/direct')
  })

  it('sends a data-send form as one message and never submits it', async () => {
    const frame = await run(`<form id="quiz" data-send="Quiz answer">
<fieldset><legend>Closest planet</legend>
<label><input type="radio" name="planet" value="Mercury"> Mercury</label>
<label><input type="radio" name="planet" value="Venus" checked> Venus</label></fieldset>
<label>Why? <input name="why" value="  It is second  "></label>
<label><input type="checkbox" name="sure" checked> I am sure</label><label><input type="checkbox" name="unsure"> Not sure</label>
<input name="blank" value="">
<input name="pin" type="password" value="1234"><input name="off" value="unused" disabled>
<select name="plan"><option>Free</option><option value="pro" selected>Pro plan</option></select>
<input name="extra_notes" value="none" data-label="Notes">
<fieldset><legend>Seen</legend><label><input type="checkbox" name="seen" checked> Mars</label><label><input type="checkbox" name="seen" checked> Jupiter</label></fieldset>
<button id="go">Send</button></form>`)
    const submit = new frame.window.Event('submit', { bubbles: true, cancelable: true })
    frame.document.getElementById('quiz')?.dispatchEvent(submit)
    expect(submit.defaultPrevented).toBe(true)
    expect(frame.sent('send').map(message => message.text)).toEqual(['Quiz answer — Closest planet: Venus · Why?: It is second · Sure: I am sure · Plan: pro · Notes: none · Seen: Mars, Jupiter'])
  })

  it('leaves a form without data-send to the widget\'s own code', async () => {
    const frame = await run('<form id="f"><input name="a" value="1"></form><script>f.addEventListener("submit", (event) => { event.preventDefault(); window.handled = true })</script>')
    frame.document.getElementById('f')?.dispatchEvent(new frame.window.Event('submit', { bubbles: true, cancelable: true }))
    expect(frame.window.handled).toBe(true)
    expect(frame.sent('send')).toEqual([])
  })
})

describe('formulas in the widget\'s text', () => {
  const KATEX = shippedFile('katex', 'dist/katex.min.js')

  /** Run a widget in a frame that already has the shipped KaTeX, as a widget that loaded it would. */
  async function typeset(html: string): Promise<Frame> {
    const frame = openFrame()
    await frame.settle()
    frame.window.eval(KATEX)
    frame.post({ t: 'render', html, final: true })
    await frame.settle()
    return frame
  }
  const formulas = (frame: Frame): Array<string | null> => Array.from(frame.document.querySelectorAll('.dsh-tex'), element => element.getAttribute('data-tex'))

  it('typesets every delimiter in the text, keeping the formula as written', async () => {
    const frame = await typeset('<p>Area $x^2$ and \\(\\frac{a}{b}\\)</p><p>$$\\int_0^1 x\\,dx$$</p><p>\\[e^{i\\pi}+1=0\\]</p>')
    expect(formulas(frame)).toEqual(['$x^2$', '\\(\\frac{a}{b}\\)', '$$\\int_0^1 x\\,dx$$', '\\[e^{i\\pi}+1=0\\]'])
    expect(frame.document.querySelectorAll('.dsh-tex .katex')).toHaveLength(4)
    expect(frame.document.querySelectorAll('.dsh-tex .katex-display')).toHaveLength(2)
    expect(frame.document.body.textContent).toContain('Area ')
    expect(frame.sent('error')).toEqual([])
  })

  it('typesets what a script writes later, before the reserver measures it', async () => {
    const frame = await typeset(`<input id="n" type="range" min="1" max="3" value="1"><p id="out"></p>
<script>const show = () => { out.textContent = 'Square: $' + n.value + '^2$' }; n.addEventListener('input', show); show()</script>`)
    expect(formulas(frame)).toEqual(['$1^2$'])
    const input = frame.document.getElementById('n') as HTMLInputElement
    input.value = '3'
    input.dispatchEvent(new frame.window.Event('input', { bubbles: true }))
    await frame.settle()
    expect(formulas(frame)).toEqual(['$3^2$'])
  })

  it('leaves prices, code, fields, drawings, and marked text as written', async () => {
    const frame = await typeset(`<p id="price">It costs $5 and $10.</p><code>$x$</code><pre>\\(y\\)</pre>
<textarea>$z$</textarea><svg><text>$w$</text></svg><p data-no-math>$v$</p><p>$\\frac{1$</p>`)
    expect(formulas(frame)).toEqual([])
    expect(frame.document.getElementById('price')?.textContent).toBe('It costs $5 and $10.')
    expect(frame.document.body.textContent).toContain('$\\frac{1$')
  })

  it('sends a label as written, not as KaTeX drew it', async () => {
    const frame = await typeset(`<form data-send="Pick"><fieldset><legend>Which is $\\frac{d}{dx}x^2$?</legend>
<label><input type="radio" name="answer" checked> $2x$</label><label><input type="radio" name="answer"> $x$</label></fieldset><button>Send</button></form>`)
    expect(formulas(frame)).toHaveLength(3)
    frame.document.querySelector('button')?.click()
    await frame.settle()
    expect(frame.sent('send').map(message => message.text)).toEqual(['Pick — Which is $\\frac{d}{dx}x^2$?: $2x$'])
  })

  it('shows a formula as written when no KaTeX is at hand', async () => {
    const frame = await run('<p id="p">Area $x^2$</p>')
    expect(formulas(frame)).toEqual([])
    expect(frame.document.getElementById('p')?.textContent).toBe('Area $x^2$')
    expect(frame.document.querySelector(`script[src="${TEX_SCRIPT}"]`)).toBeNull()
  })
})

describe('a choice the reader sent', () => {
  /** A question with three options, and a follow-up button of its own. */
  const QUESTION = `<div class="card"><p>Which statistic?</p>
<button id="a" data-prompt="A">A mean</button><button id="b" data-prompt="B">B median</button><button id="c" data-prompt="C">C mode</button></div>
<button id="more" data-prompt="Explain the median">Explain ↗</button>`

  /** A select-all question whose own script sends the boxes ticked. */
  const BOXES = `<div class="card"><p>Select all that apply.</p>
<label class="opt"><input type="checkbox" value="A"> A</label><label class="opt"><input type="checkbox" value="B"> B</label><label class="opt"><input type="checkbox" value="C"> C</label>
<div class="row"><button id="go">Submit selected</button><span id="cnt">0 selected</span></div></div>
<script>const boxes = [...document.querySelectorAll('.opt input')]
boxes.forEach(b => b.addEventListener('change', () => { cnt.textContent = boxes.filter(x => x.checked).length + ' selected' }))
go.addEventListener('click', () => { sendPrompt(boxes.filter(b => b.checked).map(b => b.value).join(', ')) })</script>`

  it('keeps an option of a group chosen, and takes no other option of it', async () => {
    const frame = await run(QUESTION)
    const button = (id: string) => frame.document.getElementById(id) as HTMLButtonElement
    button('b').click()
    await frame.settle()
    expect(['a', 'b', 'c'].map(id => button(id).disabled)).toEqual([true, true, true])
    expect(button('b').hasAttribute('data-dsh-chosen')).toBe(true)
    expect(button('b').getAttribute('aria-pressed')).toBe('true')
    expect(button('a').hasAttribute('data-dsh-chosen')).toBe(false)
    button('a').dispatchEvent(new frame.window.MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(frame.sent('send').map(message => message.text)).toEqual(['B'])
    expect(frame.sent('answered').at(-1)?.value).toEqual({ prompts: [1], fields: [] })
    // The follow-up beside the question is no choice: it stays, and asking it locks nothing more.
    expect(button('more').disabled).toBe(false)
    button('more').click()
    button('more').click()
    await frame.settle()
    expect(button('more').disabled).toBe(false)
    expect(frame.sent('send').map(message => message.text)).toEqual(['B', 'Explain the median', 'Explain the median'])
    expect(frame.sent('answered')).toHaveLength(1)
  })

  it('keeps the boxes a script sent ticked, and the button that sent them, locked', async () => {
    const frame = await run(BOXES)
    const boxes = Array.from(frame.document.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
    for (const index of [0, 2]) boxes[index]?.click()
    ;(frame.document.getElementById('go') as HTMLButtonElement).click()
    await frame.settle()
    expect(frame.sent('send').map(message => message.text)).toEqual(['A, C'])
    expect(boxes.map(box => [box.checked, box.disabled])).toEqual([[true, true], [false, true], [true, true]])
    expect((frame.document.getElementById('go') as HTMLButtonElement).disabled).toBe(true)
    const labels = Array.from(frame.document.querySelectorAll('label'))
    expect(labels.map(label => label.hasAttribute('data-dsh-chosen'))).toEqual([true, false, true])
    expect(frame.sent('answered').at(-1)?.value).toEqual({ prompts: [], fields: [[0, true], [1, false], [2, true], [3, null]] })
  })

  it('locks a form that sends a choice, but not one of text fields only', async () => {
    const frame = await run(`<form id="pick" data-send="Answer"><label><input type="radio" name="p" value="x"> X</label><label><input type="radio" name="p" value="y"> Y</label><select name="s"><option>one</option><option>two</option></select><button id="go1">Send</button></form>
<form id="num" data-send="Number"><input id="n" name="n" value="4"><button id="go2">Send</button></form>`)
    const radios = Array.from(frame.document.querySelectorAll<HTMLInputElement>('input[type=radio]'))
    radios[1]?.click()
    const select = frame.document.querySelector('select') as HTMLSelectElement
    select.selectedIndex = 1
    const submit = (id: string) => frame.document.getElementById(id)?.dispatchEvent(new frame.window.Event('submit', { bubbles: true, cancelable: true }))
    submit('pick')
    submit('num')
    await frame.settle()
    expect(radios.map(radio => radio.disabled)).toEqual([true, true])
    expect(select.disabled).toBe(true)
    expect((frame.document.getElementById('n') as HTMLInputElement).disabled).toBe(false)
    submit('pick')
    submit('num')
    expect(frame.sent('send').map(message => message.text)).toEqual(['Answer — P: y · S: two', 'Number — N: 4', 'Number — N: 4'])
    expect(frame.sent('answered').at(-1)?.value).toEqual({ prompts: [], fields: [[0, false], [1, true], [2, [1]], [3, null]] })
  })

  it('never locks a choice that sends nothing', async () => {
    const frame = await run('<label><input type="radio" name="v" id="v1" checked> Slow</label><label><input type="radio" name="v" id="v2"> Fast</label><p id="out"></p>')
    ;(frame.document.getElementById('v2') as HTMLInputElement).click()
    ;(frame.document.getElementById('v1') as HTMLInputElement).click()
    await frame.settle()
    expect(frame.document.querySelectorAll('[data-dsh-answered], :disabled')).toHaveLength(0)
    expect(frame.sent('answered')).toEqual([])
  })

  it('shows the answers an earlier load locked, telling the widget, and sends nothing for it', async () => {
    const frame = await run(QUESTION + BOXES, { answered: { prompts: [2], fields: [[4, true], [5, false], [6, true], [7, null], [99, true]] } })
    const button = (id: string) => frame.document.getElementById(id) as HTMLButtonElement
    expect(button('c').hasAttribute('data-dsh-chosen')).toBe(true)
    expect(['a', 'b', 'c'].map(id => button(id).disabled)).toEqual([true, true, true])
    expect(button('more').disabled).toBe(false)
    const boxes = Array.from(frame.document.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
    expect(boxes.map(box => [box.checked, box.disabled])).toEqual([[true, true], [false, true], [true, true]])
    expect(frame.document.getElementById('cnt')?.textContent).toBe('2 selected')
    expect(button('go').disabled).toBe(true)
    for (const type of ['send', 'answered', 'controls']) expect(frame.sent(type), type).toEqual([])
  })

  it('sends nothing while the runtime itself moves the controls', async () => {
    const frame = await run('<select id="s"><option>a</option><option>b</option></select><input id="t" type="checkbox"><script>s.addEventListener("change", () => { sendPrompt("picked " + s.value) }); t.addEventListener("change", () => { openLink("https://example.org/" + t.checked) })</script>')
    expect(frame.sent('send')).toEqual([])
    expect(frame.sent('open')).toEqual([])
  })
})

describe('room for what changes', () => {
  /**
   * Open a frame with a stand-in layout, since jsdom has none: an element is 8
   * pixels per character of its text wide and 20 pixels per visible paragraph
   * (and one line) tall, never below its inline `min-width` and `min-height`;
   * a hidden element has no box.
   */
  async function laidOut(html: string, extra: Record<string, unknown> = {}): Promise<Frame> {
    const frame = openFrame()
    await frame.settle()
    const { Element: FrameElement } = frame.window
    const box = (element: Element) => {
      if (element.closest('[hidden]') !== null) return { width: 0, height: 0 }
      const style = (element as HTMLElement).style
      const text = element.textContent ?? ''
      const lines = 1 + element.querySelectorAll('p:not([hidden])').length
      return {
        width: Math.max(text.length * 8, Number.parseFloat(style?.minWidth ?? '') || 0),
        height: Math.max(lines * 20, Number.parseFloat(style?.minHeight ?? '') || 0),
      }
    }
    FrameElement.prototype.getBoundingClientRect = function getBoundingClientRect(this: Element) {
      const { width, height } = box(this)
      return { left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
    }
    FrameElement.prototype.getClientRects = function getClientRects(this: Element) {
      return [this.getBoundingClientRect()] as unknown as DOMRectList
    }
    frame.post({ t: 'render', html, final: true, ...extra })
    await frame.settle()
    return frame
  }

  it('holds a number at the widest it gets as its slider moves, and puts the slider back', async () => {
    const frame = await laidOut(`<div style="display:flex"><input id="s" type="range" min="0" max="1000" value="5"><output id="o"></output></div>
<script>const show = () => { o.textContent = '$' + Number(s.value).toLocaleString('en-US') }
s.addEventListener('input', show); show()</script>`)
    const output = frame.document.getElementById('o') as HTMLElement
    expect(output.textContent).toBe('$5')
    expect((frame.document.getElementById('s') as HTMLInputElement).value).toBe('5')
    // '$1,000' is six characters: 48 pixels, held now, while the number reads '$5'.
    expect(output.style.getPropertyValue('min-width')).toBe('48px')
    expect(output.style.getPropertyValue('display')).toBe('inline-block')
    expect(output.style.getPropertyPriority('min-width')).toBe('important')
  })

  it('keeps the height a note takes at some values, and leaves what never changes alone', async () => {
    const frame = await laidOut(`<div id="card"><input id="rate" type="range" min="0" max="20" value="5"><p id="warn" hidden>That rate is high.</p></div><p id="still">Fixed</p>
<script>rate.addEventListener('input', () => { warn.hidden = Number(rate.value) <= 15 })</script>`)
    expect(frame.document.getElementById('warn')?.hidden).toBe(true)
    expect(frame.document.getElementById('card')?.style.getPropertyValue('min-height')).toBe('40px')
    expect(frame.document.getElementById('still')?.getAttribute('style')).toBeNull()
  })

  it('walks choices and boxes too, and sends nothing the widget keeps while it walks', async () => {
    const frame = await laidOut(`<select id="plan"><option>Free</option><option>Enterprise plan</option></select><input id="yearly" type="checkbox"><span id="price"></span>
<script>const show = () => { price.textContent = (plan.selectedIndex ? 'Contact us' : '$0') + (yearly.checked ? ' a year' : ''); dsh.state.set(price.textContent) }
plan.addEventListener('change', show); yearly.addEventListener('change', show); show()</script>`)
    const price = frame.document.getElementById('price') as HTMLElement
    expect(price.textContent).toBe('$0')
    // 'Contact us' is the widest the walk saw: each control is walked alone, from where the reader left the others.
    expect(price.style.getPropertyValue('min-width')).toBe('80px')
    expect(frame.sent('state').map(message => message.value)).toEqual(['$0'])
    expect(frame.window.dsh.state.get()).toBe('$0')
  })

  it('never lets an element shrink below what it has shown, once its content changes', async () => {
    const frame = await laidOut('<input id="t"> <span id="echo"></span><script>t.addEventListener("input", () => { echo.textContent = t.value })</script>')
    const typed = frame.document.getElementById('t') as HTMLInputElement
    const echo = frame.document.getElementById('echo') as HTMLElement
    for (const value of ['hello world', 'hi']) {
      typed.value = value
      typed.dispatchEvent(new frame.window.Event('input', { bubbles: true }))
      await Promise.resolve()
    }
    expect(echo.textContent).toBe('hi')
    expect(echo.style.getPropertyValue('min-width')).toBe('88px')
  })
})

describe('a slider the reader drags', () => {
  /** Lay a slider out by hand: jsdom has no layout, so its box is where the test says, moved by its `translate`. */
  function laidOut(frame: Frame, id: string, box: { left: number; top: number; width: number; height: number }) {
    const slider = frame.document.getElementById(id) as HTMLInputElement
    slider.getBoundingClientRect = () => {
      const [x = 0, y = 0] = (slider.style.getPropertyValue('translate') || '0 0').split(' ').map(part => Number.parseFloat(part) || 0)
      const left = box.left + x
      const top = box.top + y
      return { left, top, width: box.width, height: box.height, right: left + box.width, bottom: top + box.height, x: left, y: top, toJSON: () => ({}) } as DOMRect
    }
    return slider
  }
  const press = (frame: Frame, target: EventTarget, type: string): void => {
    target.dispatchEvent(new frame.window.MouseEvent(type, { bubbles: true, button: 0 }))
  }

  it('keeps its size and its place while the text before it changes, and rejoins the layout on release', async () => {
    const frame = await run('<div style="display:flex"><span id="v">9</span><input id="s" type="range" style="flex:1;width:180px" min="0" max="100" value="9"></div>')
    const box = { left: 30, top: 10, width: 180, height: 16 }
    const slider = laidOut(frame, 's', box)
    press(frame, slider, 'pointerdown')
    expect(slider.style.getPropertyValue('width')).toBe('180px')
    expect(slider.style.getPropertyValue('flex')).toBe('0 0 auto')
    // The number before it grows, which would push the slider right by 12 pixels.
    box.left = 42
    slider.value = '10'
    slider.dispatchEvent(new frame.window.Event('input', { bubbles: true }))
    expect(slider.style.getPropertyValue('translate')).toBe('-12px 0')
    expect(slider.getBoundingClientRect().left).toBe(30)
    await frame.settle()
    expect(slider.style.getPropertyValue('translate')).toBe('-12px 0')
    press(frame, slider, 'pointerup')
    expect(slider.style.getPropertyValue('translate')).toBe('')
    expect(slider.style.getPropertyValue('width')).toBe('180px')
    expect(slider.style.getPropertyPriority('width')).toBe('')
    expect(slider.style.getPropertyValue('flex')).toBe('1 1 0%')
    expect(slider.style.getPropertyValue('min-width')).toBe('')
  })

  it('holds a tall slider along its height, and leaves other drags and other controls alone', async () => {
    const frame = await run('<input id="tall" type="range" style="writing-mode:vertical-lr"><input id="text" value="x"><input id="off" type="range" disabled>')
    const box = { left: 0, top: 50, width: 16, height: 160 }
    const tall = laidOut(frame, 'tall', box)
    press(frame, tall, 'pointerdown')
    box.top = 70
    tall.dispatchEvent(new frame.window.Event('input', { bubbles: true }))
    expect(tall.style.getPropertyValue('translate')).toBe('0 -20px')
    // Focus leaving another element is not the drag ending.
    frame.document.getElementById('text')?.dispatchEvent(new frame.window.FocusEvent('blur'))
    expect(tall.style.getPropertyValue('translate')).toBe('0 -20px')
    frame.window.dispatchEvent(new frame.window.FocusEvent('blur'))
    expect(tall.style.getPropertyValue('translate')).toBe('')
    for (const id of ['text', 'off']) {
      const element = frame.document.getElementById(id) as HTMLElement
      press(frame, element, 'pointerdown')
      expect(element.getAttribute('style')).toBeNull()
    }
  })
})

describe('the reader\'s scrolling', () => {
  it('is named to the page, at most once per interval for each kind, and only for keys that scroll', async () => {
    const frame = await run('<p id="p">Text</p><input id="field">')
    const { window: w, document: d } = frame
    d.getElementById('p')?.dispatchEvent(new w.WheelEvent('wheel', { bubbles: true, deltaY: 40 }))
    d.body.dispatchEvent(new w.WheelEvent('wheel', { bubbles: true, deltaY: 40 }))
    d.body.dispatchEvent(new w.Event('touchstart', { bubbles: true }))
    d.getElementById('field')?.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    d.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))
    expect(frame.sent('scroll')).toEqual([
      { channel: CHANNEL, t: 'scroll', input: 'wheel' },
      { channel: CHANNEL, t: 'scroll', input: 'touch' },
      { channel: CHANNEL, t: 'scroll', input: 'key', key: 'PageDown' },
    ])
  })
})

describe('messages to the frame', () => {
  it('follows the page\'s theme and tells the widget', async () => {
    const frame = await run('<script>window.themes = []; window.addEventListener("dsh:theme", (event) => { window.themes.push([event.detail.dark, dsh.theme]) })</script>')
    frame.post({ t: 'theme', dark: true, lang: 'zh-CN', vars: { '--text-primary': 'rgb(240, 240, 240)', '--surface-1': 'red;} body{display:none', 'color': 'red', '--x': 5 } })
    expect(frame.document.documentElement.dataset.theme).toBe('dark')
    expect(frame.document.documentElement.lang).toBe('zh-CN')
    expect(frame.document.getElementById('dsh-theme')?.textContent).toBe(':root{--text-primary:rgb(240, 240, 240)}')
    expect(frame.window.themes).toEqual([[true, 'dark']])
    frame.post({ t: 'theme', dark: false, lang: '"><script>', vars: {} })
    expect(frame.document.documentElement.dataset.theme).toBe('light')
    expect(frame.document.documentElement.lang).toBe('zh-CN')
  })

  it('takes messages only from the page, and only of this protocol', async () => {
    const frame = openFrame()
    const html = '<p id="a">Shown</p>'
    frame.window.dispatchEvent(new frame.window.MessageEvent('message', { data: { channel: CHANNEL, t: 'render', html, final: false }, source: null }))
    frame.window.dispatchEvent(new frame.window.MessageEvent('message', { data: { channel: 'other', t: 'render', html, final: false }, source: frame.window as never }))
    frame.window.dispatchEvent(new frame.window.MessageEvent('message', { data: 'render', source: frame.window as never }))
    frame.post({ t: 'render', html: 7, final: false })
    expect(frame.document.body.childNodes).toHaveLength(0)
    frame.post({ t: 'render', html, final: false })
    expect(frame.document.getElementById('a')?.textContent).toBe('Shown')
  })
})
