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
export declare const TEX_SCRIPT = "https://cdn.jsdelivr.net/npm/katex@0.16/dist/katex.min.js";
export declare const TEX_STYLE = "https://cdn.jsdelivr.net/npm/katex@0.16/dist/katex.min.css";
export declare const TEX_FILES: readonly string[];
/** One formula in a text: where it is, with its delimiters, and the TeX KaTeX reads. */
export interface MathSpan {
    start: number;
    end: number;
    tex: string;
    display: boolean;
}
/**
 * Every formula in a text, in order.
 * @param text - the text of one node, or a whole source.
 * @returns the formulas found, none overlapping.
 */
export declare function findMath(text: string): MathSpan[];
/**
 * Whether a source may show a formula, read generously: it names KaTeX, or its
 * text or code holds a formula, also as a script's string writes it, with each
 * backslash doubled. A template literal's `${` is not a dollar sign.
 * @param source - the widget's source so far.
 * @returns true when the frame should have KaTeX at hand.
 */
export declare function mentionsTex(source: string): boolean;
