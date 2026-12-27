/**
 * What the model is told about `ui_render`: the tool description.
 *
 * It is the reference the model writes widgets from, so it names everything the
 * frame provides — the theme variables, the styled elements and classes, the
 * helpers, and the libraries this plugin ships — and the few rules a sandboxed
 * frame imposes. Judgement about when and how to draw lives in the bundled
 * skill, which the model reads on demand; this text stays short because it is
 * sent with every request.
 * @module dsh-intelligent-ui/host/model-brief
 */
import { LIBRARIES } from "../widget/libs.js";
import { CODE_HOSTS } from "../widget/policy.js";
/** The shipped libraries, as one sentence; empty when the build ships none. */
function shippedLibraries() {
    if (LIBRARIES.length === 0)
        return '';
    return ` Shipped with the plugin, loaded offline from their usual address: ${LIBRARIES.map(library => library.title).join(', ')}; for example ${LIBRARIES[0]?.example ?? ''}.`;
}
/** A small widget, shown whole. */
export const EXAMPLE = `<style>.out{font-size:28px;font-weight:500}</style>
<div class="card">
  <label>Seats <input id="seats" type="range" min="1" max="50" value="8"> <span id="n"></span></label>
  <div class="metric"><span class="label">Per month</span><span class="value out" id="total"></span></div>
  <button data-prompt="Compare this with the annual plan">Compare with annual ↗</button>
</div>
<script>
const seats = document.getElementById('seats')
const show = () => { n.textContent = seats.value; total.textContent = '$' + (seats.value * 29).toLocaleString() }
seats.addEventListener('input', show); show()
</script>`;
/** The tool description. */
export const UI_TOOL_DESCRIPTION = [
    'Draw an interactive widget in your reply with HTML, SVG, CSS and JavaScript. It runs in a sandboxed frame without model calls. Use it to vary, compare, explore or answer by clicking. Keep explanations outside.',
    'Placement: the widget appears at the tool call. To move it into the answer, call first, then write three lines there: ```widget, the card id from the result, ```. The block moves an existing widget and stays hidden. A block never draws a widget.',
    'Write a fragment with a short <style>, content, then <script>, or a single <svg>. Omit <html>, <head> and <body>. Content streams in. Scripts run once it arrives whole.',
    'For local images use static <img src="./plot.png" alt="…"> or <a href="./plot.png">Preview</a> with a project-relative or absolute path. Use up to 16 PNG, JPEG, WebP, GIF, BMP or AVIF files. The frame cannot read their pixels.',
    'Look: the frame follows the chat\'s theme on a transparent background, its height fitted to the content. Use these CSS variables, not fixed colours: --text-primary, --text-secondary, --text-muted, --surface-1 (subtle fill), --surface-2 (raised), --border, --accent, --success, --warning, --danger, tints --bg-accent, --bg-success, --bg-warning, --bg-danger, --series-1 to --series-6 for data, --radius, --font-mono. Bare buttons, inputs, selects, tables, and code are already styled. Classes: card (raised box), metric with label and value inside, badge, note (add accent, success, warning, or danger), row, stack, and grid for layout, muted. In SVG, put c-blue, c-teal, c-green, c-amber, c-orange, c-red, c-purple, c-pink, or c-gray on a shape or group for fill, stroke, and text that suit both themes, and t, ts, or th on text (body, small, heading).',
    'Helpers: sendPrompt(text) sends text as the reader\'s next message, from a click only; <button data-prompt="…"> does that without a script; <form data-send> sends its named fields as one message on submit. openLink(url) opens a page for the reader, as does <a href>. dsh.state.get() and dsh.state.set(json) keep a value across reloads; controls with an id keep their values. dsh.math has integrate(f, a, b), derivative(f, x), limit(f, x), and root(f, lo, hi), which return NaN, never a wrong value. LaTeX in $…$, \\(…\\), $$…$$, or \\[…\\] is typeset in any HTML text, even text a script sets.',
    `Libraries: load them with <script src> or import from ${CODE_HOSTS.join(', ')}; those hosts and Google Fonts are the only addresses the frame reaches, so put data in the widget itself.${shippedLibraries()}`,
    'Rules: no localStorage, cookies, alert, confirm, window.open, nested frames, or position: fixed. Round every number you display. Write labels in the reader\'s language. A quiz never shows its answer; the reader answers with a button and you reply.',
    'The result lists content and problems. Syntax errors hide the widget. Fix each and retry. To change or redraw a widget, call again with revises=<its card id>: the old one folds away, keeping the reader\'s values.',
    `Example:\n${EXAMPLE}`,
].join('\n\n');
/** Appended to every failed result. */
export const REPAIR_HINT = 'Fix every problem above and call ui_render again with the whole widget.';
