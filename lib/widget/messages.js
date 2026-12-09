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
/** The mark every message of this protocol carries. */
export const CHANNEL = 'dsh-intelligent-ui';
/** Most options, and most fields, one record of answers names. */
export const MAX_ANSWERED_ENTRIES = 500;
/**
 * Read a record of answers, as the page checks one from a frame and the frame
 * reads one handed back: entries of the wrong shape are dropped.
 * @param value - the posted or kept value.
 * @returns the record, or undefined when it is not one at all.
 */
export function readAnswered(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return undefined;
    const { prompts, fields } = value;
    const place = (entry) => Number.isInteger(entry) && entry >= 0;
    return {
        prompts: Array.isArray(prompts) ? prompts.filter(place).slice(0, MAX_ANSWERED_ENTRIES) : [],
        fields: Array.isArray(fields)
            ? fields.filter((entry) => Array.isArray(entry) && entry.length === 2 && place(entry[0]) && isAnsweredState(entry[1]))
                .slice(0, MAX_ANSWERED_ENTRIES)
            : [],
    };
}
/** Whether a value is the state of a locked field. */
function isAnsweredState(value) {
    return value === null || typeof value === 'boolean' || typeof value === 'string'
        || (Array.isArray(value) && value.every(entry => Number.isInteger(entry) && entry >= 0));
}
/** The keys that scroll, as the chat counts them. */
export const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
/** Least time between two scroll inputs a frame reports, in milliseconds. */
export const SCROLL_INTERVAL_MS = 50;
