# AGENTS.md

## 1. Role

Intelligent UI for DeepSeek Harness: interactive widgets in the chat, as Claude
and ChatGPT draw them, **fully plugin-based**. Its Chinese name, which the Plugin
Manager shows from `locale/zh.json` and `README-zh.md` uses as its title, means
"progressive interaction". The model writes a widget in HTML, SVG, CSS, and
JavaScript; the chat runs it in a sandboxed frame inside the reply, where the
model called the tool, styled like the host in both themes; every control
recomputes in the browser with **zero model calls**, and a click can send the
reader's next message.

A reply can carry anything a small web page can do: an estimate the reader
adjusts, a chart, a diagram the reader clicks, a typeset formula with a live
plot, a simulation, an animation stepped through, a quiz or a form whose answers
go back to the model, a small game. Fifteen common libraries ship with the
plugin and load offline; anything else loads from four allowlisted CDNs.

Why it exists: answering "what does this cost if…" or "how does this algorithm
work" with a paragraph forces the reader to ask again for every variation. A
widget keeps the answer and the exploration in one place without spending a
request per variation, and a button or a form turns a choice into the next
message without retyping it.

How it fits the host: the bundle mounts two rows. The tool row registers one
tool, `ui_render`, which checks the model's source — every script compiled for
its syntax, never run — and persists it as the tool result's presentation
metadata; the skill row registers one skill, `dsh-intelligent-ui`, which teaches
the model when and how to draw. The browser half draws each widget in the reply
as a Chat node of its own, outside the process a finished turn folds, so it sits
between the text written before the call and the text written after it, growing
as the arguments stream. It supports DeepSeek Harness 0.4.1-alpha.1 through 0.4.1
on the web UI and the macOS and Windows desktop apps. All three use one
`dsh.client` declaration because the desktop apps wrap the same web client.

## 2. Constraints

These apply to every file in this repository and every change to it.

**Zero intrusion (the project's hard requirement).** Nothing here may modify the
DeepSeek Harness checkout: no change to `packages/`, `apps/`, `docs/`, or any
tracked file, no pnpm workspace membership, no tsconfig aggregate entry.
`git -C deepseek-harness status --porcelain` stays empty. The plugin reaches the
host only through the published plugin contract: services on its context, slot
registrations, the module table's `react` and `react-dom`, the module
loader's lazy files, and Chat's authenticated file-display route for images.

**Zero new session data.** No new session event type, ever, and no direct writes
to a session log. A widget's message is an ordinary user message sent through the
session's own conversation service, past the composer. Whatever reaches the model is reconstructable from
events the host already defines, which is what makes "uninstall the plugin and
every session still opens" true.

**Registered surface, exactly, all under this plugin's own names.** Host: two
bundle rows, `dsh-intelligent-ui` with one tool, `ui_render`, and
`dsh-intelligent-ui-skill` with one skill provider listing one skill,
`dsh-intelligent-ui`. Browser: one keyed `tool.call.toolview` cell under
`ui_render`; one keyed `conversation.chat.node` cell under
`dsh-intelligent-ui.card` with the Conversation Definition of that kind that
builds its nodes, one per `ui_render` call, registered and removed together; one
data-only Conversation Definition of kind `dsh-intelligent-ui`; one dictionary
namespace; and one `<style data-plugin="dsh-intelligent-ui">`. No store, no
settings namespace, no replacement of a shipped cell, no agent-loop change, no
assistant renderer.

**The answer's text is read, never rewritten.** To stand a widget inside the
answer, the browser half reads four hooks the host renders: a code block's
`.md-code-block` root and `[data-code-block-content]` body, each chat row's
`data-chat-turn`, and the `data-chat-flow-kind` (`user`, `steering`,
`command-input`, `question-reply`, `context`, `turn-trigger`) of messages
the model did not write, whose blocks it
never reads. Which block a card takes, and which blocks are
hidden, `planPlacement` (`src/widget/blocks.ts`) decides from the blocks and the
cards alone: a block naming a card, or the card it replaced, in that card's turn
or a later one; otherwise a block that looks like a card id takes a card of its
turn that no block named; a block that names a card or looks like a card id is
hidden even when no card fills it. On such a block the browser half sets one
attribute (`data-dsh-iui-placed`, which its stylesheet hides), adds one
container right after a block a card stands in, and takes both back when the
card or the block goes. It never removes, moves, or edits a host node. All of
it lives in `src/client/placement.ts` (`tests/isolation.test.ts`). Where a hook
is missing, the block stays an ordinary code block and the widget stays where it
was called.

**The security boundary.** The model's code runs only inside a widget frame, and
the page treats the frame as hostile. `tests/isolation.test.ts` enforces each
rule that can be checked in code.
1. One kind of frame: an `<iframe>` with `sandbox="allow-scripts allow-forms"`
   (`FRAME_SANDBOX`) — no same origin, top navigation, popups, modals, or
   downloads; forms only so `submit` events fire — an empty `allow`, and no
   referrer.
2. The frame's own document carries a content policy (`framePolicy()`):
   `default-src 'none'`; scripts, styles, fonts, images, and requests only
   inline, from `blob:` and `data:`, and from cdnjs, jsDelivr, unpkg, esm.sh,
   and Google Fonts; `frame-src`, `object-src`, `form-action`, and `base-uri`
   `'none'`.
3. The page never writes the model's markup and never runs its code: no
   `innerHTML` and no `dangerouslySetInnerHTML` outside `src/frame/`, no
   evaluation, no timers; the widget reaches the frame by `postMessage` only.
4. The frame receives only the widget's source, the theme, the language, the
   shipped libraries it names, and what that card itself kept: never a token, a
   session id, or another card's data.
5. Every message from a frame is checked against its shape and the limits in
   `src/widget/policy.ts`. A message to send or a link to open (http or https
   only) goes out only right after the reader clicked inside that frame, at most
   once a second; kept values are bounded JSON; heights are clamped; errors are
   cut short. A scroll the reader starts inside a frame (wheel, touch, or a
   scrolling key while the frame has the focus) is repeated on the frame element
   as a non-bubbling event, at most once per 50 ms for each kind, so the chat
   does not take back a scroll the frame passes on to it.
6. A frame that fires `load` a second time has navigated away and is removed.
7. Kept values are stored and handed back to the same frame; the page never
   interprets them.

**Local image display.** The reader needs local images in cards. Giving the
sandbox file access or sending it image bytes would let widget scripts copy
private files. Instead the page uses the same authenticated file-display route
as Chat, only as an image source, through the host's filesystem policy. It
resolves literal image references in the settled card against the Chat node's
working directory. It rejects network shares, traversal and other file types.
The frame reports bounded rectangles and indices into those references. The
page clips images to the card and never sends resolved paths, file URLs, load
results or pixels back. A literal image link can invoke Chat's own file preview
under the same click and rate checks as an external link. Ordinary open requests
still accept only HTTP(S). No new sandbox token, CSP origin or session data.

Widening any of these is a security change: argue it here first.

**The host half never runs the model's code.** `src/host/check.ts` compiles
scripts with `node:vm`'s `new Script`, which parses without executing, and is
the only file that imports `node:vm`.

**The browser half imports nothing from the harness.** Only `react`,
`react/jsx-runtime`, and `react-dom` (its `createPortal`, in the reply card
only) leave the bundle, plus `require.async` of this package's own
`client.lib-*.js` files; the build fails on any other request. Host components
are matched by copying their look into this plugin's own stylesheets, never by
requiring a harness client package.

**`apply` takes the context only.** Cordis calls `apply(ctx, config)`, and a page
entry's config is `undefined`; React comes from `require('react')`. Every browser
contribution is registered inside its own `try`/`catch`, because a throw from
`apply` marks the whole page's boot as failed.

**Shipped libraries are pinned and licensed.** Each is listed in
`vendor/manifest.json` with an exact version, a SHA-256 per file, and a license
that allows redistribution, whose text ships in `lib/licenses/`. The build
refuses a file that does not match.

**Three platforms, one registration.** The plugin must work on the web UI, the
macOS desktop app, and the Windows desktop app. `dsh.client.platform` is `"web"`
— the only value the module registry serves — and that one declaration is also
what both desktop apps load. The host checks `engines.dsh` with prereleases
included. Keep `>=0.4.1-alpha.1 <0.4.2-0` in sync with
both `@deepseek-ai/dsh-tools` ranges. The hosts run React 19 from the module table, which also
provides `react-dom`, so the manifest declares no `dsh.client.external`. Nothing branches on the operating system. The package
installs from a git checkout without a build step, so `lib/` is committed, no
install-time script exists, line endings are pinned by `.gitattributes`, and the
repository holds no symbolic link.

**No literal styling in the chrome.** Every colour, radius, and font in
`src/client/styles.css` comes from a host theme token, every selector is scoped
under a `.dsh-iui-` class, and layout spacing is whole steps of 4px. Inside the
frame, `src/frame/base.css` maps the same tokens to short variables and carries
the palette for the model's drawings.

**Every registration is an effect.** Use the disposer a service's `register()`
returns, inside `ctx.effect`. Unloading the plugin must remove every contribution.

**Failures stay inside the widget.** Malformed meta, meta of another version, an
unexpected host prop, a widget that throws, or a client-side defect degrades
that one widget to a note, its text, or nothing. The surrounding transcript is
not this plugin's to break.

**One API version.** The persisted meta carries a `version` field set to
`API_VERSION` (`src/widget/identity.ts`), currently 2: the widget's source.
Version 1 was a DIL program; a card of version 1, or one without the field,
shows the text version it carried. The release version in `package.json` and the
git tags is the maintainer's, and is independent of the API version.

**Naming.** `name` in `package.json` is the cordis row id, the client module id,
the skill name, and the `__ModuleLoader__.load({ id })` key: one string,
`dsh-intelligent-ui`, defined once in `src/widget/identity.ts`. The tool name is
the slot key.

**Every folder documents itself.** Each directory holds an `AGENTS.md` with exactly
the four sections of this file, in order, in English. The `Contents` list names
the files that actually exist; `tests/agents-md.test.ts` enforces both rules.

**Release tags are short and bilingual.** An annotated tag's message starts with
the tag name alone on its first line — GitHub shows that line as the release
title — then one blank line. After it come two versions of the same items, the
Chinese one first and then the English one. Each version has two parts, Added
and Fixed, with one short phrase or sentence per item, and nothing else: no scope
notes, no other prose. A release that fixes nothing leaves Fixed out rather than
writing an empty section or inventing a fix. The English half reads `English version:`, then
`Added:` and `Fixed:`, each followed by `- ` items; the Chinese half has the same
shape with Chinese labels.

**Build and test.** `node scripts/link-dev.mjs` links the toolchain from the
sibling harness checkout, and `node scripts/vendor.mjs` downloads and checks the
pinned libraries into `vendor/cache/`. `node build.js` is the only build command
and ends with a self-check that loads every library file and activates the
bundle the way cordis does. `node build.js && node node_modules/vitest/vitest.mjs
run` is the full check. `lib/` is generated: edit `src/`, never `lib/`.

## 3. Contents

- `AGENTS.md` — this file: the project introduction and the rules for the tree.
- `.gitignore` — what git must not carry: the transpile scratch directories, the
  library downloads in `vendor/cache/`, dependencies, test output, logs, local
  assistant memory, the unpublished market submission in `docs/market/`, and
  editor and OS noise. `lib/` is deliberately kept, because it is the published
  artifact and no install step regenerates it.
- `.gitattributes` — LF line endings in every checkout, Windows included.
- `package.json` — the bundle manifest: entry points, the `dsh.bundle.patch` row,
  the `dsh.client` browser declaration, the supported harness range in
  `engines.dsh`, and the published file list.
- `cordis.patch.yml` — the bundle's own patch layer, which inserts this package's
  two rows into a profile: the tool row and the skill row.
- `build.js` — the build: type-check, emit the host half, bundle the frame
  runtime, compile and wrap the browser half, write the shipped library files,
  and self-check. See its JSDoc for the exact steps.
- `tsconfig.json` — the host-half type check (no DOM types).
- `tsconfig.build.json` — the host-half emit (`src` → `lib`).
- `tsconfig.client.json` — the browser-half compile (`src` → `.client-build`, no
  Node types).
- `tsconfig.frame.json` — the frame-runtime compile (`src` → `.frame-build`, no
  Node types, no comments, because every frame carries the runtime).
- `vitest.config.ts` — the test runner configuration.
- `README.md` and `README-zh.md` — the package documentation in English and
  Chinese.
- `screenshots.json` — the storefront screenshot list, read from the repository
  by plugin markets.
- `locale/zh.json`, `locale/en.json` — the display metadata the Plugin Manager
  reads (`meta.title`, `meta.description`); `locale/skill/` holds the skill
  row's, exported under `./skill/locale/`.
- `icon.svg` — the plugin's icon, exported under `./icon`.
- `LICENSE` — the MIT license text.
- `lib/` — generated host and browser artifacts, the shipped library files, and
  their licenses. Never edited by hand.
- `src/` — all source. See `src/AGENTS.md`.
- `vendor/` — the pins of the shipped libraries. See `vendor/AGENTS.md`.
- `skills/` — the bundled skill that teaches the model to use `ui_render`, in the
  `skills/<name>/SKILL.md` layout. See `skills/AGENTS.md`.
- `assets/` — the screenshots `screenshots.json` and the README show. See
  `assets/AGENTS.md`.
- `tests/` — the unit, contract, isolation, and packaging suite. See
  `tests/AGENTS.md`.
- `docs/` — the architecture write-up, the live verification checklist, and the
  market submission. See `docs/AGENTS.md`.
- `scripts/` — the toolchain linker and the library downloader. See
  `scripts/AGENTS.md`.

## 4. Progress

**Done.**

- DeepSeek Harness 0.4.1-alpha.1, 2026-12-31. The engine and both dsh-tools
  ranges start at 0.4.1-alpha.1 and exclude all 0.4.2 builds
  (`>=0.4.1-alpha.1 <0.4.2-0`). `card-node.ts` and `turn-data.ts` match
  programmatic tool-call events (`tool/ptc-dispatch-start` and
  `tool/ptc-dispatch`) for Agent Mode (`ptc`), which 0.4.1-alpha.1 enables by
  default, and `node-view.tsx` tracks same-turn revisions across peer cards so
  redraws within a turn hide earlier cards even when dispatch events omit
  `data.turn`.
- DeepSeek Harness 0.4.0-rc.1, 2026-12-27. The engine and both dsh-tools
  ranges start at RC1 and exclude all 0.4.1 builds. The tool declares
  `host: 'independent'`. Placement skips command input and question replies.
  The packed plugin ran in the RC1 web UI with a mock model and headless
  Chrome, including inline local images and previews (`docs/VERIFY.md`).
- **The rewrite of 2026-11-17.** The DIL engine — a declarative language over a
  catalog of 36 components, compiled on the host and drawn by React — was
  replaced by a sandboxed engine that runs the model's own HTML, SVG, CSS, and
  JavaScript, to reach what Claude's and ChatGPT's interactive answers can do.
  What the plugin had built on the harness carried over: the widget stands in
  the reply where it was called, streams as it is written, keeps what the
  reader set across reloads, and is revised with `revises`, folding the earlier
  one away.
- The host check: scripts, modules, and inline handlers compiled for their
  syntax with their source lines; blocked addresses, shipped libraries, and
  habits the sandbox defeats reported (`tests/check.test.ts`). The description
  fell from 9978 characters to under 4000 (`tests/tool.test.ts`).
- The frame: one fixed document per widget, fed by message; streaming without
  running, then activation in document order; the theme as variables and a base
  stylesheet; `sendPrompt`, `openLink`, `dsh.state`, `dsh.math`, `data-prompt`,
  and `data-send`; kept control values (`tests/runtime.test.ts`,
  `tests/client.test.tsx`).
- The boundary: the sandbox, the content policy, the checked bridge, the
  click requirement, and navigation removal (`tests/bridge.test.ts`,
  `tests/isolation.test.ts`).
- Fifteen shipped libraries, pinned and checked, loaded lazily and offline
  (`tests/libs.test.ts`).
- Scrolling over a widget, fixed 2026-11-17: input inside a frame never reaches
  the page, so while the chat kept a reading anchor (after a turn jump or
  loading earlier turns) it undid every scroll started over a widget. The frame
  now names the reader's wheel, touch, and scrolling keys, and the page repeats
  them on the frame element (`tests/client.test.tsx`, `docs/VERIFY.md` step 14).
- Widgets inside the answer, 2026-11-22: models tend to call every tool first
  and write the answer last, so widgets gathered above the text. A widget now
  stands wherever the answer writes a ```widget block holding its card id; the
  result hands the model that block (`tests/placement.test.ts`,
  `tests/client.test.tsx`, `docs/VERIFY.md` step 4).
- Refactor, 2026-12-15: the reader asked to tidy the whole codebase, with
  behaviour unchanged. The frame runtime, which every widget's document
  carries, went from 118,958 to 77,437 bytes (no comments, no HTML scanner:
  the page sends each script's line); `runtime.ts` lost its shipped-library,
  slider, and form code to `shipped.ts`, `reserve.ts`, and `answers.ts`;
  `math.ts`, the reply card and the tool row, the two Definitions, the theme
  declarations, and the build's two loaders each share one copy of what they
  repeated; `pieces` splits a source once for all its readers. 302 specs, the
  three type checks, and a headless Chrome run comparing the old and new
  runtimes agree (`src/frame/AGENTS.md`).
- LaTeX typeset in any text, 2026-12-14: the reader asked for it, because
  models wrote formulas without loading KaTeX and they showed as source. The
  page sends the shipped KaTeX to every widget whose source may show a formula,
  and the frame typesets `$…$`, `\(…\)`, `$$…$$`, `\[…\]`, and display
  environments in every text node, also text a script writes later, leaving
  prices, code, form fields, SVG, and `[data-no-math]` as written; form labels
  send the formula as written. The description, `SKILL.md`, and `math.md` tell
  the model to write LaTeX and load nothing (`src/frame/AGENTS.md`).
- DeepSeek Harness 0.3.0, 2026-12-13: `engines.dsh` and the dsh-tools peer
  became `>=0.3.0-0 <0.3.1-0`, and the React dev pins 19.3, at the reader's
  request. The upgrade guides from 0.2.2-rc.4 to 0.3.0-alpha.1 change nothing
  the plugin uses: `ctx.tools.register`, `defineTool`, the skill provider, the
  `tool.call.toolview` and `conversation.chat.node` slots, `uiConversation`
  Definitions, `conversation.send`, and the four DOM hooks are as before, and
  `react-dom` is in the 0.3 module table. The three type checks and the suite
  pass against React 19.3 with no React warning. In a separate 0.3.0-rc.1 web
  instance (the desktop app's own CLI, a scratch home), two replayed sessions
  loaded the plugin with no console error: widgets drew, three stood at their
  blocks with the blocks hidden, an option locked once sent, and a send reached
  the host's `conversation.send`, which refused it there only because that
  instance had no model or preset.
- Choices that stay as sent, 2026-12-08: the reader asked that a single or
  multiple choice keep its state once chosen and take no other answer. Once a
  `data-prompt` option of a group, a `data-send` form, or a script's button
  beside boxes, radios, or lists sends the reader's answer, the frame locks
  those controls as sent and marks the chosen ones; the record is kept with the
  card and restored on reload, and a revision starts without it. A lone button,
  a form of text fields only, and a choice that sends nothing never lock
  (`tests/runtime.test.ts`; headless Chrome on three widgets from real sessions,
  `src/frame/AGENTS.md`).
- Blocks the model got wrong, 2026-11-27: in the CSE220 and AMS310 sessions,
  14 of 131 blocks showed the reader a bare card id. Nine named a widget the
  model never drew, four showed an earlier answer's widget again, and one
  miscopied an id. Now the first kind is hidden, the second moves the widget
  to the newer answer, the third takes the card of its turn that no block
  named, and the description, each result, and the skill say a block never
  draws a widget (`tests/blocks.test.ts`, `tests/placement.test.ts`; the two
  sessions replayed through `planPlacement` leave no card id in view).
- A layout that holds still, 2026-11-26: a number, sentence, or note redrawn as
  a slider moved shifted everything after it, the slider included, so the value
  ran away from the pointer and the frame changed height. Once a widget has run,
  the frame walks its controls through their values and keeps the largest size
  each changing element reached; after the reader's first touch nothing shrinks;
  a dragged slider also holds its own size and place until release
  (`tests/runtime.test.ts`; headless Chrome in `docs/VERIFY.md`).
- Messages past a draft, 2026-11-24: a widget's message used to go through the
  composer, so with a draft there it was only copied. It now goes to the
  session's conversation service, which prompts the session directly, and the
  draft stays as it was (`tests/client.test.tsx`, `docs/VERIFY.md` step 6).
- The skill, rewritten: seven files, thirteen complete widgets, every one
  passing the check (`tests/skill.test.ts`).
- Checked in headless Chrome on the built bundle (`docs/VERIFY.md`, recorded
  runs): every skill widget ran with no error in both themes with the network
  refused, and the sandbox probes behaved as written.
- A live run on the macOS desktop app, 2026-11-17 (0.2.2-rc.1): a model wrote a
  compound-interest widget, the check passed, the widget drew in the reply with
  its shipped Chart.js copy loaded offline, and its `data-prompt` button sent
  the next message as an ordinary user turn.
- A live run on the macOS desktop app, 2026-11-22 (0.2.2-rc.3): an answer wrote
  three widgets, each in a ```widget block after the paragraph about it, and
  redrew four of them with `revises`; each widget stood at its block, the blocks
  were hidden, and the calls left no row of height (`docs/VERIFY.md` step 4).
- Unchanged from before: the pluggability and packaging invariants
  (`tests/isolation.test.ts`, `tests/manifest.test.ts`), and the harness
  checkout is unchanged.

**Not done.**

- **The rest of the live checklist.** Steps 5 to 13 of `docs/VERIFY.md` have at
  most one live pass each, and step 4's first prompt has none: streaming, the
  form, runtime errors, reload, and themes still need a full run, and the
  description and skill need tuning from it.
- **Both desktop apps** and a live model still need 0.4.1 verification (including Agent Mode PTC runs).
- **Native components, image search, entity cards, and attachments**, which
  ChatGPT offers through services the harness does not give plugins.
- **Sibling plugins** that teach DIL need their prompts updated: the
  `/ddl` checklist of the assistant mode plugin and the course-review mode's
  notes on `canvas` and `shape`.

**Known defects.**

- A widget's script can loop forever, and nothing in the page can stop it;
  whether it freezes the page as well depends on the browser's process model.
- A frame can navigate itself to an outside address; the request leaves before
  the frame is removed. It can carry only what the widget already showed.
- A widget is several times the output of a DIL card, so it takes longer to
  write.
- The model reads a summary of its widget, not a picture of it; a layout that
  looks wrong reaches it only when the reader says so.
- Developing on Windows (W4 of `docs/VERIFY.md`) failed on 2026-10-16 with its
  output lost, and has not been retried.

**Next goal.** Run `docs/VERIFY.md` Part 1 with a real model in the web UI, then
Part 2 on the macOS desktop app, and fix what they find before a release.
