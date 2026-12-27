# AGENTS.md

## 1. Role

What every part of the plugin shares about a widget: the plugin's names, what a
widget frame may reach and how large anything may be, the messages between a
frame and the page, the table of libraries the plugin ships, a reader of
HTML that needs no DOM, and the rules that stand a card in the answer's
```widget blocks. The host half reads these to check a widget and to tell
the model what it drew; the browser half reads them to write the frame's
document, to check every message a frame sends, and to clean a source while it
streams; the frame runtime reads them to speak the same protocol.

A widget is the model's own HTML, SVG, CSS, and JavaScript. Nothing here runs
it or builds a document from it: this folder only reads it as text and states
the rules the frame enforces.

## 2. Constraints

**No environment.** Every file compiles under the host's Node types and under the
browser's and the frame's DOM types (`tsconfig.json`, `tsconfig.client.json`,
`tsconfig.frame.json`), so it may use neither: no `node:` import, no `document`,
no `window`. It imports nothing outside this folder.

**`identity.ts` imports nothing.** It holds every name the plugin registers
under, the API version, and the card id pattern, so the halves and the tests
agree on one list.

**One policy, written once.** `policy.ts` is the only place the frame's
`sandbox` tokens (`FRAME_SANDBOX`), its content policy (`framePolicy()`), the
code and font hosts, and every limit are defined. The host warns from it; the
browser writes the frame and checks messages from it. Widening any of them is a
security change and belongs in the root `AGENTS.md`'s security boundary first.

**The reader never throws and never builds a tree.** `scan.ts` lexes tags with
their attributes, the raw text of `script`, `style`, `textarea`, and `title`,
comments, and text; an unfinished tag at the end, as a streaming source has, is
reported as unfinished. Every function returns something for any input. The
last split is kept, so the readers called one after another on one source —
the host's check and summary, the page on each streamed prefix — split it once;
no caller changes the pieces.

**The library table and the manifest agree.** `libs.ts` maps a code-host address
to a shipped file by package name, major version (an address without one, or
with `latest`, matches), and a path rule; each library's files and pins live in
`vendor/manifest.json`, and `tests/libs.test.ts` checks that every rule names a
file the manifest ships and every manifest library has a table entry with the
same title. An address the table does not answer loads from its code host.

**Placement is decided from lists.** `blocks.ts` reads a block's card id and
decides, from the blocks (name and turn, in the answer's order) and the cards
(ids and turn, in the order they were drawn), which block each card takes and
which blocks the reader should not see. It reads no page and no log; the
browser half feeds it what the page shows.

**The protocol is closed.** `messages.ts` lists every message each way; both
sides mark them with `CHANNEL`, and the page reads what a frame sends only
through `client/bridge.ts`. The one record both sides read, the choices a
reader sent (`Answered`), is read by `readAnswered` on both, so the page
stores and the frame restores the same shape. The theme's `:root` declarations
and the language tag are written by `themeDeclarations` and checked by
`LANGUAGE_TAG` on both sides, in the frame's first document and on each theme
message.

**API version.** The persisted meta envelope carries `version: API_VERSION`
(2). Version 1 was the DIL program, which the browser now shows as its text
only (`LEGACY_API_VERSION`). The release version is the maintainer's and is
independent of it.

## 3. Contents

- `AGENTS.md` — this file: what the shared layer holds and the rules it keeps.
- `identity.ts` — the plugin id, the tool name, the slot names, the card node
  kind, the Turn data key, the API versions, and the card id pattern.
- `policy.ts` — the code and font hosts, the frame's sandbox tokens and content
  policy, the address check, and every limit.
- `messages.ts` — the messages between a frame and the page, local image
  references, boxes and preview indices, the
  record of the choices a reader sent and its reader, the scroll inputs a frame
  names with their keys and interval, and the theme's declarations.
- `libs.ts` — the shipped libraries, reading a code-host address, and matching
  it to a shipped file.
- `normalize.ts` — cleaning a source into the fragment the frame shows: fences,
  doctype, and document tags removed.
- `scan.ts` — the DOM-free reader: pieces, script blocks, inline handlers,
  addresses, module imports, control ids, prompt texts, and visible text.
- `blocks.ts` — the card id a ```widget block names, and which block each card
  stands in.
- `tex.ts` — the formulas in a text by their LaTeX delimiters, whether a source
  may show one, and the shipped KaTeX's addresses.

## 4. Progress

**Done.**

- The rewrite of 2026-11-17 replaced the DIL language layer (catalog, grammar,
  expressions, compiler, typesetting) with this folder; `identity.ts` moved here
  from `lang/`, and the numeric routines moved to `src/frame/math.ts`.
- Fifteen shipped libraries, each matched from cdnjs, jsDelivr, unpkg, and,
  where it has a module build, esm.sh (`tests/libs.test.ts`).
- Formulas, 2026-12-14: `findMath` reads `$…$`, `\(…\)`, `$$…$$`, `\[…\]`, and
  display environments, leaving prices alone by Pandoc's rule; `mentionsTex`
  also reads a script's doubled backslashes (`tests/tex.test.ts`).
- The record of locked choices, 2026-12-08: `Answered`, `readAnswered`, and
  `LIMITS.maxAnsweredChars` (`tests/bridge.test.ts`).
- Placement rules, 2026-11-27, moved out of `client/placement.ts` and widened:
  an earlier answer's widget shown again, a miscopied id, a block written
  before its call, and a block for a widget never drawn (`tests/blocks.test.ts`).
- The reader handles unfinished tags, raw-text elements, entities, and import
  maps, and finds bare module imports through the widget's import map
  (`tests/scan.test.ts`).

- Refactor, 2026-12-15: `pieces` keeps its last split, so the host's check
  and summary split a widget once instead of eight times; the final render
  carries each script's line (`lines`), so the frame needs no scanner; the
  theme declarations are written in one place for both sides.

**Not done.**

- jsDelivr's `gh/` and `combine/` addresses are loaded from the host, never
  from a shipped copy.

**Known defects.**

- A library loaded by a script at run time (an address built from strings, or a
  dynamic `import()` of a variable) is not seen by the reader, so it loads from
  its code host even when a shipped copy exists.

**Next goal.** Add a shipped library only when live use shows models reaching
for it, with its license checked first.
