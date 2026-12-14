# Math widgets

## Formulas

Write LaTeX straight into the widget's text: `$…$` or `\(…\)` inline, `$$…$$`
or `\[…\]` on a line of their own, and `\begin{aligned}…\end{aligned}` and the
other display environments as they are. The frame typesets every formula with
the shipped KaTeX, also in text a script writes later, so a formula that follows
a slider needs only `textContent`. Load nothing for it, and do not call
auto-render.

```html
<p>The area under $f(x) = x^2$ from $0$ to $a$ is</p>
<p id="result"></p>
<label>$a$ <input id="a" type="range" min="1" max="5" value="2"></label>
<script>
const a = document.getElementById('a')
const show = () => {
  result.textContent = '$$\\int_0^{' + a.value + '} x^2\\,dx = \\frac{' + a.value ** 3 + '}{3}$$'
}
a.addEventListener('input', show)
show()
</script>
```

- In a JavaScript string, double every backslash: `'\\frac{1}{2}'`.
- A price stays text: `$5 or $10` is not a formula.
- SVG `<text>`, a canvas, a chart library's labels, `<code>`, `<pre>`, form
  fields, and `<option>` stay as written: use Unicode there (x², π, ≤). Put
  `data-no-math` on an element whose text must stay as written.
- A label holding a formula sends it as written, so `data-send` answers keep the
  LaTeX.

## Plotting a function

Sample the function across the visible range, a few hundred points, and break
the curve where the value is not finite or jumps off the plot, so an asymptote
is not drawn as a vertical line. Keep axes, ticks, and the sampled range in one
place:

```js
function plotPath(f, x0, x1, y0, y1, width, height) {
  const X = x => (x - x0) / (x1 - x0) * width
  const Y = y => height - (y - y0) / (y1 - y0) * height
  let d = ''
  let pen = false
  for (let i = 0; i <= 400; i++) {
    const x = x0 + (x1 - x0) * i / 400
    const y = f(x)
    if (!Number.isFinite(y) || y < y0 - (y1 - y0) || y > y1 + (y1 - y0)) { pen = false; continue }
    d += `${pen ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`
    pen = true
  }
  return d
}
```

Put the result in a `<path>` with `style="stroke: var(--series-1); fill: none"`.
Label the axes, mark the point the reader controls, and print its coordinates.

## dsh.math

Plain sampling gets integrals, derivatives, and limits wrong near trouble.
`dsh.math` computes them to about ten digits, and returns `NaN` where it cannot
reach that accuracy, instead of a wrong number. Show `—` for `NaN`, and say why.

- `dsh.math.integrate(f, a, b)`: adaptive Gauss–Kronrod. Takes `-Infinity` and
  `Infinity` as bounds and integrable endpoint singularities such as
  `1 / Math.sqrt(x)` on `[0, 1]`. A divergent integral gives `NaN`.
- `dsh.math.derivative(f, x, order)`: order 1 (the default) or 2, by Ridders'
  extrapolation. A corner such as `Math.abs` at 0 gives `NaN`.
- `dsh.math.limit(f, x, side)`: side `-1`, `1`, or `0` for both, which must
  agree. `x` may be `Infinity`. Handles removable singularities such as
  `Math.sin(x) / x` at 0.
- `dsh.math.root(f, lo, hi)`: a root where `f` changes sign in `[lo, hi]`, the
  leftmost one found; `NaN` when there is none.
- `dsh.math.gamma`, `erf`, `factorial`, and `binomial(n, k)`.

```html
<label>Upper limit a <input id="a" type="range" min="0.5" max="3" step="0.1" value="2"> <span id="a-out">2.0</span></label>
<div class="row">
  <div class="metric"><span class="label">Exact ∫₀ᵃ sin(x)/x dx</span><span class="value" id="exact">1.605</span></div>
  <div class="metric"><span class="label">Left sum with 6 strips</span><span class="value" id="rough">1.692</span></div>
</div>
<p class="muted" id="gap">The rough sum is off by 0.087.</p>
<script>
const f = x => (x === 0 ? 1 : Math.sin(x) / x)
function update() {
  const a = Number(document.getElementById('a').value)
  const exact = dsh.math.integrate(f, 0, a)
  let rough = 0
  for (let i = 0; i < 6; i++) rough += f(i * a / 6) * a / 6
  document.getElementById('a-out').textContent = a.toFixed(1)
  document.getElementById('exact').textContent = Number.isNaN(exact) ? '—' : exact.toFixed(3)
  document.getElementById('rough').textContent = rough.toFixed(3)
  document.getElementById('gap').textContent = `The rough sum is off by ${Math.abs(rough - exact).toFixed(3)}.`
}
document.addEventListener('input', update)
update()
</script>
```

## Typed expressions with math.js

When the reader types the function, parse it with math.js instead of `eval`,
and show a parse error beside the field:

```js
let f = () => NaN
function read(text) {
  try {
    const compiled = math.compile(text)
    f = x => compiled.evaluate({ x })
    f(1)
    note.textContent = ''
  } catch (error) {
    note.textContent = error.message
  }
}
```

`math.derivative(text, 'x').toString()` gives a symbolic derivative to show, and
`math.simplify` tidies it.

## What makes a good math widget

- Show the object, not just the number: the shaded area, the tangent line, the
  partial sums approaching the limit.
- Let the reader move the one quantity the lesson is about, and print the exact
  value next to the approximation.
- Typeset every formula, including the ones in labels.
- Keep the scale fixed while a slider moves, so changes are visible, unless the
  lesson is about scale.
