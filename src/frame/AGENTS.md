# AGENTS.md

## 1. Role

The code that runs inside each widget frame, beside the model's own code.
`main.ts` starts `runtime.ts` once in the frame's window; the runtime receives
the theme, the widget's source as it streams, the shipped libraries it names,
and its saved values, all by message from the page, and turns them into the
widget: it shows each streamed prefix without running anything, then, once the
whole widget has arrived and passed the host's check, restores the saved values
and runs the scripts in document order, the way a page load would. It gives the
widget its helpers — `sendPrompt`, `openLink`, `dsh.state`, `dsh.math`,
`dsh.theme` and the `dsh:theme` event — and the two markers that need no script,
`data-prompt` on a button and `data-send` on a form. It reports the frame's
height and the widget's errors. `shipped.ts` loads the shipped libraries in
place of their addresses; `reserve.ts` keeps room for what the widget changes
and holds a dragged slider still, so the layout holds still; `answers.ts` sends
forms and locks a choice once it has sent the reader's answer; `tex.ts`
typesets the LaTeX in the widget's text. `base.css` makes bare HTML look like
the host and gives the model a small vocabulary of variables and classes;
`math.ts` is the numeric library behind `dsh.math`.

## 2. Constraints

**It guards nothing.** The runtime shares its window with the model's code, which
can replace any helper or post any message. Every safety rule therefore lives
outside: in the frame's `sandbox` tokens and content policy
(`src/widget/policy.ts`) and in the page's checks (`src/client/bridge.ts`). Never
add a check here and count on it.

**No dependency.** The runtime imports only this folder and `src/widget/`, and the
build bundles it into one script that may require nothing; it is written into
the frame's document as text. It never touches the page: no `parent` or `top`
access beyond `postMessage`, no storage (the frame has none), and it is the only
code allowed to use `innerHTML`-style parsing, through a `<template>`.

**Small, because every frame carries it.** The runtime is written into the
document of every widget on the page, so the build compiles this folder without
comments (`removeComments` in `tsconfig.frame.json`), and it takes from
`src/widget/` only what it uses: the line each script starts on comes from the
page with the final render (`lines`), so the HTML scanner stays out of it.

**Streaming shows, it never runs.** A render not marked final is morphed into
the body with every `on*` attribute removed and no script executed, so a
half-written handler or script cannot fire. Resource errors are ignored until
the widget starts running, because a stylesheet or image may fail on its way to
a shipped copy. Morphing keeps the elements that did not change, so the widget
does not flicker as it grows.

**Running follows the page-load order.** On the final render, saved control
values are restored, then each script is re-created so it runs: a script written
without `async` keeps document order, and an external classic script is awaited
before the next one. Then `DOMContentLoaded` and `load` fire, with
`document.readyState` moving through `interactive` and `complete`.

**Shipped libraries stand in for their addresses.** `shipped.ts` turns each
shipped file into a `blob:` address, rewrites `script.src`, `link.href`, and
`setAttribute` for the addresses the widget wrote, and installs an import map
that merges the widget's own maps with the shipped modules, their bare-name
aliases (`three`), and exact entries under the widget's prefix keys
(`three/addons/`).

**Local images reserve their place.** Before a fragment joins the document,
`images.ts` removes the local sources named in the render. Once settled, it
reports their boxes with the height pass. Clicking a local image link reports
its index. The page decides whether to display or preview it. The frame never
learns the loaded image's dimensions or bytes.

**Kept values are small JSON.** A control with an id and a kept type is saved by
id unless `data-keep="false"` is on it or around it; passwords, files, hidden
fields, and buttons never are. `dsh.state.set` refuses a value that is not JSON
or is over `LIMITS.maxStateChars`.

**Room is kept for what changes.** Once the widget has run, `reserve.ts` walks
every enabled control through its values — a slider or bounded number in 21
steps, each option of a select, each radio of a group, each box both ways, then
all sliders at their ends together — firing `input` and `change` as the reader
would, within `WALK_BUDGET_MS`, and puts each back. Meanwhile the runtime posts
no kept values or state and restores `dsh.state` (`quiet`). Every element a
change touched, and those around it up to the body, is measured at each step;
one whose size varied keeps its largest as an inline `!important` `min-height`,
and `min-width` where its content sets its width (inline boxes, table cells,
floats, grid items, row-flex items that do not grow). A short inline element
becomes an inline block so that it can; one whose text wraps keeps only its
height through its container. The walk is synchronous, so nothing is painted
between its steps. After the reader's first touch (a pointer, a key, or a value)
the widget is measured afresh, and from then on a content change never shrinks
an element below the largest size it has shown; changes before that touch are
the widget's first render and are left alone. A change of the frame's width
gives every room back and measures again, after any drag. Sliders themselves
are never resized; the drag code holds them. Nothing is sent or opened during
the walk either, so a widget that asks on `change` does not ask by itself.

**LaTeX in the text is typeset.** Once the widget has run, after its kept
values and answers are back and before the reserver measures, `tex.ts` reads
every text node of the body with `findMath` and replaces each formula with a
`span.dsh-tex` that KaTeX draws into and that keeps the formula as written in
`data-tex`; a MutationObserver does the same for every text the widget writes
later, before it is painted, and the reserver's walk calls `flush` at each step
so it measures formulas as drawn. A formula KaTeX cannot read stays as written.
Script, style, code, `pre`, form fields and options, SVG and MathML, editable
text, KaTeX's own output, and anything inside `[data-no-math]` are left alone.
The engine is the widget's own `katex` if it loaded one, else the shipped copy
the page sent (`TEX_SCRIPT`), loaded only once a formula is found; its
stylesheet is added with the first formula. A form's labels and legends are
read with `writtenText`, so an answer sends the formula as written. Nothing is
typeset while the widget streams in.

**A choice locks once it sends.** `answers.ts` locks what an answer came from,
and only when the answer holds a choice. A click that sends a `data-prompt`
option whose nearest container holding two or more options is its group's own
marks it chosen (`data-dsh-chosen`, `aria-pressed`) and disables the group; a
lone `data-prompt` element has no group and stays. A `<form data-send>`, or a
`sendPrompt` within a second of a click outside the options, locks the form's
fields, or those in the nearest container that holds a box, a radio, or a list
besides the clicked element, when a box, a radio, or a list is among them; a
form of text fields only stays. The marks are set at once and the fields
disabled once the event is done, so the widget's own handlers still read them;
the label of each checked box or radio is marked chosen. The record (places of
the chosen options among the `data-prompt` elements, and of each locked field
among `input, select, textarea, button` with the state it was sent in) goes to
the page as `answered` and comes back on the final render, where the runtime
puts the fields back, fires `input` and `change` on those it changed, and locks
them again, quietly. A choice that sends nothing never locks.

**A dragged slider holds still.** From a primary `pointerdown` on an enabled
range input until `pointerup`, `pointercancel`, or the frame's own `blur`, the
slider keeps the width, height, and place along its longer side that it had when
the drag began: `reserve.ts` sets those inline as `!important` with
`flex: 0 0 auto`, and moves it back with the `translate` property after each
`input` and each frame. Otherwise text or a chart redrawn beside it moves it
under the pointer, the browser reads the pointer against the new place, and the
value jumps. On release the slider's own inline values come back exactly.
`base.css` gives `<output>` tabular digits for the same reason.

**A form sends what the reader filled in.** `formMessage` walks `form.elements`
in document order: each named, enabled field gives its trimmed value, a checked
box or radio its value or its label, a select its chosen options; submit,
button, reset, image, file, and password fields are never sent. The message is
the form's `data-send` text, then `Label: value` for each field, joined with a
middle dot; the label is `data-label`, a group's legend, the field's own label,
or its name.

**Styling is the host's, in variables.** `base.css` maps the page's theme into
short variables (`--text-primary`, `--surface-1`, `--border`, `--accent`,
`--font-sans`, and the rest), styles bare elements to match the host, and
defines the classes `.card`, `.metric`, `.badge`, `.note`, `.row`, `.stack`,
`.grid`, nine colour ramps `.c-*` for SVG and HTML, the SVG text classes `.t`,
`.ts`, and `.th`, and `--series-1` to `--series-6` for data. Light and dark
values both live here; the ramps and series colours are Tailwind CSS's palette
(MIT). A name the skill or the description uses must exist here
(`tests/skill.test.ts`).

**Numbers it cannot trust come back as `NaN`.** Each routine in `math.ts` either
reaches its accuracy target or returns `NaN`, so a widget can say that no value
could be computed rather than show a wrong one.

## 3. Contents

- `AGENTS.md` — this file: what runs inside a frame and what it may assume.
- `main.ts` — the entry: starts the runtime in the frame's window.
- `runtime.ts` — the runtime: messages, streaming morph, script activation,
  helpers, kept values, prompts and links, height, the reader's scroll inputs,
  and errors.
- `images.ts` — inert local image placeholders and their layout reports to the page.
- `shipped.ts` — shipped libraries in the frame: `blob:` addresses, the patched
  `src` and `href` setters, and the import map.
- `reserve.ts` — room kept for what changes: the walk through the controls'
  values, the sizes reserved, the hold against shrinking, and the dragged
  slider held still.
- `answers.ts` — what the reader sends: a form's message, which controls an
  answer came from, locking them, and putting a kept record back.
- `tex.ts` — formulas typeset in the widget's text, loading the shipped KaTeX
  when one is found, and text read back as written.
- `base.css` — the frame's base stylesheet: theme variables, styled elements,
  classes, colour ramps, and series colours.
- `math.ts` — special functions and the calculus routines behind `dsh.math`:
  adaptive Gauss–Kronrod integration, Ridders derivatives with a corner check,
  extrapolated limits, and Brent root finding.

## 4. Progress

**Done.**

- The rewrite of 2026-11-17 introduced this folder; `math.ts` came from the DIL
  engine, keeping its integrator, limits, and root finder and gaining a
  derivative that refuses corners (`tests/math.test.ts`).
- Streaming, activation order, external script order, kept values, forms, both
  markers, held sliders, room kept for what changes, locked choices, theme
  changes, scroll inputs, and error reporting are tested in jsdom
  (`tests/runtime.test.ts`), and every widget the skill teaches ran with no
  error in headless Chrome in both themes (`docs/VERIFY.md`, Part 1).

- Locked choices, 2026-12-08: the reader asked that a sent choice stay as sent.
  In headless Chrome, three widgets from the CSE220 and AMS310 sessions (four
  `data-prompt` options, four boxes sent by a script, eight lists in a
  `data-send` form) sent once, locked, refused a second answer, and came back
  locked from their record; the skill's thirteen widgets ran with no error and
  nothing locked.

- Formulas, 2026-12-14: the reader asked that LaTeX anywhere in a widget be
  typeset, because models wrote it without loading KaTeX. Tested in jsdom with
  the shipped KaTeX (every delimiter, text a script writes later, prices, left
  alone elements, a form label sent as written); in headless Chrome the shipped
  copy loaded from its `blob:` address with its fonts, typeset inline, display,
  and a slider's formula, and left prices, SVG text, and code as written.

- Refactor, 2026-12-15: the reader asked to tidy the code. Shipped libraries
  moved to `shipped.ts`, the slider hold into `reserve.ts` (one pinning helper
  for both), the form message into `answers.ts`; `math.ts` shares one Lanczos
  sum and one extrapolation tableau between derivatives and limits (642 cases
  agree with the old code within 1.1e-10 relative). Without comments and the
  HTML scanner the runtime went from 118,958 to 77,437 bytes. In headless
  Chrome the old and new runtimes gave the same results for a shipped script,
  stylesheet, and module by bare name, a formula, an error's line, a sent and
  locked form, reserved room, and a slider held while text before it grew.

**Not done.**

- SVG `<text>` and canvases are not typeset; the skill tells the model to use
  Unicode there.
- An option the widget's own script sends from, without `data-prompt` and with
  no box, radio, or list beside it, does not lock.
- `dsh.math` has no series or symbolic routines; a widget that needs symbols
  loads math.js.

**Known defects.**

- A widget that replaces `sendPrompt` or posts its own messages can send
  anything the page's checks let through; the page still requires a click
  inside the frame.
- `position: fixed` content leaves the measured flow, so the frame can shrink
  under it; the host check warns the model.

**Next goal.** Add helpers only where live use shows models writing the same
code again and again.
