/**
 * Formulas written in a widget's text, found the way Markdown with math finds
 * them, so that a model's LaTeX is typeset wherever it lands.
 *
 * Four delimiters mark a formula: `$…$` and `\(…\)` inline, `$$…$$` and `\[…\]`
 * on a line of their own, and a `\begin{…}…\end{…}` of a display environment
 * stands for itself. A single `$` follows Pandoc's rule, so prices are left
 * alone: the opening `$` has a character other than a space after it, and the
 * closing one has a character other than a space before it and no digit after
 * it; any `$` met before a closing one gives the opening one up. `\$` is a dollar
 * sign, never a delimiter. The page reads a source with `mentionsTex` to decide
 * whether its frame gets the shipped KaTeX; the frame reads each text node with
 * `findMath`.
 * @module dsh-intelligent-ui/widget/tex
 */
/** The shipped KaTeX the frame typesets with, by the addresses its shipped copies stand in for. */
export const TEX_SCRIPT = 'https://cdn.jsdelivr.net/npm/katex@0.16/dist/katex.min.js';
export const TEX_STYLE = 'https://cdn.jsdelivr.net/npm/katex@0.16/dist/katex.min.css';
export const TEX_FILES = [TEX_SCRIPT, TEX_STYLE];
/** Environments KaTeX typesets on their own, without other delimiters. */
const ENVIRONMENTS = new Set([
    'equation', 'equation*', 'align', 'align*', 'alignat', 'alignat*', 'aligned', 'alignedat',
    'gather', 'gather*', 'gathered', 'multline', 'multline*', 'split', 'cases', 'dcases', 'rcases',
    'matrix', 'pmatrix', 'bmatrix', 'Bmatrix', 'vmatrix', 'Vmatrix', 'smallmatrix', 'array', 'darray', 'CD',
]);
const SPACE = /\s/u;
const DIGIT = /[0-9]/u;
/**
 * Every formula in a text, in order.
 * @param text - the text of one node, or a whole source.
 * @returns the formulas found, none overlapping.
 */
export function findMath(text) {
    const spans = [];
    let at = 0;
    while (at < text.length) {
        const char = text[at];
        if (char === '\\') {
            const next = text[at + 1];
            if (next === '$' || next === '\\') {
                at += 2;
                continue;
            }
            if (next === '(' || next === '[') {
                const close = next === '(' ? '\\)' : '\\]';
                const end = text.indexOf(close, at + 2);
                const tex = end < 0 ? '' : text.slice(at + 2, end).trim();
                if (tex !== '')
                    spans.push({ start: at, end: end + 2, tex, display: next === '[' });
                at = end < 0 ? at + 2 : end + 2;
                continue;
            }
            const begin = /^\\begin\{([A-Za-z]+\*?)\}/u.exec(text.slice(at, at + 32));
            if (begin !== null && ENVIRONMENTS.has(begin[1])) {
                const closing = `\\end{${begin[1]}}`;
                const end = text.indexOf(closing, at + begin[0].length);
                if (end >= 0) {
                    spans.push({ start: at, end: end + closing.length, tex: text.slice(at, end + closing.length), display: true });
                    at = end + closing.length;
                    continue;
                }
            }
            at += 1;
            continue;
        }
        if (char === '$') {
            if (text[at + 1] === '$') {
                const end = unescaped(text, '$$', at + 2);
                const tex = end < 0 ? '' : text.slice(at + 2, end).trim();
                if (tex !== '')
                    spans.push({ start: at, end: end + 2, tex, display: true });
                at = end < 0 ? at + 2 : end + 2;
                continue;
            }
            const end = inlineEnd(text, at);
            if (end > 0) {
                spans.push({ start: at, end: end + 1, tex: text.slice(at + 1, end), display: false });
                at = end + 1;
                continue;
            }
        }
        at += 1;
    }
    return spans;
}
/**
 * Whether a source may show a formula, read generously: it names KaTeX, or its
 * text or code holds a formula, also as a script's string writes it, with each
 * backslash doubled. A template literal's `${` is not a dollar sign.
 * @param source - the widget's source so far.
 * @returns true when the frame should have KaTeX at hand.
 */
export function mentionsTex(source) {
    if (/katex/iu.test(source))
        return true;
    const text = source.replace(/\$\{/gu, '  ');
    return findMath(text).length > 0 || (text.includes('\\\\') && findMath(text.replace(/\\\\/gu, '\\')).length > 0);
}
/** The next `needle` at or after `from` that no backslash escapes, or -1. */
function unescaped(text, needle, from) {
    for (let at = from; at < text.length; at += 1) {
        if (text[at] === '\\') {
            at += 1;
            continue;
        }
        if (text.startsWith(needle, at))
            return at;
    }
    return -1;
}
/** Where the inline formula opened by the `$` at `open` closes, or -1 when it does not. */
function inlineEnd(text, open) {
    const first = text[open + 1];
    if (first === undefined || SPACE.test(first))
        return -1;
    for (let at = open + 1; at < text.length; at += 1) {
        const char = text[at];
        if (char === '\\') {
            at += 1;
            continue;
        }
        // A blank line ends the paragraph, and the formula with it.
        if (char === '\n' && /^\n[^\S\n]*\n/u.test(text.slice(at)))
            return -1;
        if (char !== '$')
            continue;
        if (at === open + 1)
            return -1;
        if (text[at + 1] === '$' || SPACE.test(text[at - 1]) || DIGIT.test(text[at + 1] ?? ''))
            return -1;
        return at;
    }
    return -1;
}
