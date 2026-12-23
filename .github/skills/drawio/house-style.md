# draw.io house style (drawIO/*.drawio)

Taken from the existing `Plan | …` pages of `drawIO/authentication.drawio`. Exact style strings: `styles.json` (`drawio.py styles` lists them).

## Pages
- `Plan | <topic>` = current target design. `OLD | <topic>` = superseded pages, kept for reference - do not edit.
- Page id = kebab-case of the topic with `plan-` prefix (`plan-refresh`, `plan-token-states`).
- Typical page: `title` top left (`<Topic>: <what> (target design #<epic>, status YYYY-MM-DD)`), one `text` subtitle line explaining how to read the page and which pages are related, the diagram, a **Legend** block and `note` boxes on the right.
- Update the status date in the title when you change a page's content.

## Cell ids
- Every new cell id starts with the page id: `<page-id>-<group>-<n>` or `<page-id>-<name>`, e.g. `plan-refresh-rv-12`, `plan-token-states-active`, `plan-token-states-e-detect` (`e-` for edges is fine).
- Use one new group prefix per change (e.g. `plan-refresh-rv-`) so `lint --ids` and `inspect --ids` can target it.
- Never reuse or rename existing ids - other pages and links may refer to them.

## Meaning of shapes and colours
| Meaning | Style | Look |
|---|---|---|
| Process step / data store | `step` | blue rounded box |
| Shared sub-process (own page or reused) | `sub-process` | purple box with side bars; add `[page: Plan \| X]` |
| Decision | `decision` | yellow rhombus, label ends with `?` |
| Failure response | `failure` | red rounded box, e.g. `401 AuthenticationFailed` |
| Success / end | `success` | green rounded box |
| Start | `start` | black dot with red ring |
| User input / form | `input` | grey parallelogram |
| New / changed in this plan, or not decided yet | any vertex style + `+new` | orange dashed thick border |
| Audit log entry | `audit-info`, `audit-warning`, `audit-critical`, `audit-success` | document shape grey / orange / red / green; label starts with `<b>AUDIT LEVEL</b>` |
| One DB transaction | `frame-tx` | dashed blue frame, bold blue title |
| Group / gate / shared condition | `frame-gate` | dashed grey frame, italic grey title |
| Explanation / decision note | `note` | pale yellow note; first line bold |
| Lanes (Browser / Next.js / DAL / DB) | `swimlane` | overview page |
| Scenario pages | `scenario-frame`, `header`, `event`, `neutral`, `message*` edges | numbered frames `1 \| Normal refresh`, participants on top, dashed lifelines |

Audit levels: INFO = normal background event, WARNING = signal worth reviewing, CRITICAL = someone should look now (emails), SUCCESS = successful action.

## Edges
- `flow` normal (black, orthogonal), `flow-failure` red path to a failure, `flow-new` orange dashed for new/changed paths.
- `audit-link`: dotted grey line, no arrow, from a step to its audit document.
- `association`: dashed grey line, no arrow, from a note to what it explains.
- `call`: dashed black arrow, "same sub-process" jump. `derived`: grey dotted (nothing written, e.g. endOfLife passed). `reference`: dashed blue (reads a store).
- Decision exits are labelled `yes` / `no` (or the concrete value, e.g. `rotated (already used)`).

## Spacing
- Grid 10 px; one **big box** = one major grid square = 40 px (4 grid cells).
- Gap between any two components (shapes, frames, a shape and a frame border): **at least 40 px, ideally 60 px**.
- Frame titles: keep the title clear of shapes and edges; the first shape starts ≥ 40 px below the frame's top border.
- When you touch a page, also fix gaps below 40 px in the area you work on.

## Function scopes (standard; added during implementation, not during planning)
Once a flow is implemented, outline which code function does which part. Example: page `Plan | Refresh`.
- **Dotted frame per function** (`dashed=1;dashPattern=1 3;strokeWidth=2;fillColor=none`, no fill), title `ƒ functionName() · file.ts`, optional second line (normal weight) with what it does. The frame holds the steps written in that function's body; callees get their own frame (nesting allowed, e.g. a callee frame inside its caller's frame). Insert with `z=back`.
- **One colour per source file**, used for stroke and title: e.g. teal `#0e8088`, green `#2d7600`, crimson `#a50040`, brown `#b46504`; grey `#555555` for lib / email helpers. Keep the colours of a file the same on all pages.
- **"ƒ name()" line** (10 px, file colour) as the first line of a shape that is a single call into a function, where a frame would not be a rectangle or would cover unrelated steps, e.g. `<font style="font-size:10px" color="#b46504"><b>ƒ __unsecuredRotateRefreshToken()</b> · helper.tokens.ts</font>`. A call that leads to another frame: `ƒ → name()`.
- Failure boxes and their audit documents belong to the function that owns the decision before them (written via `refuse()` or equivalent); say this once in the legend instead of tagging every box.
- **Polygon frames** when a rectangle would miss the function's failure / audit boxes or swallow another function's steps: keep the frame style and add `shape=mxgraph.basic.polygon;polyCoords=[[x,y],…];polyline=0`. The coordinates run 0..1 over the frame's box, clockwise from the top-left, for example an L: `[[0,0],[0.52,0],[0.52,0.64],[1,0.64],[1,1],[0,1]]`. Keep the title in a part of the outline that is present (set `verticalAlign` / `align` accordingly). `lint` checks shapes against the polygon outline, not its box.
- With `apply`: `"style": "fn-frame", "fn": "name()", "file": "x.ts"` (+ `fit` or `polygon`) and `"fn"` on `update` for single-call shapes; the file colours live in `styles.json` → `files` - add a new file there, never pick a colour ad hoc.
- Legend: add a `Function scopes` block with one sample frame per file colour and the explanation above.
- Planning pages (before the code exists) do not get function scopes. Add them in the implementation ticket, together with fixing the plan to match the code.

## Text conventions
- Ticket references as `[#nnn]` at the end of a label, e.g. `Rate limiter + lockout counter [#510, #512]`.
- Labels are HTML: `<b>` for the key term, `<br>` for line breaks, `<i>presented:</i>` style prefixes on state pages.
- English, short, concrete names from the code (`handleSuccessfulLogin`, `revokedReason = REUSE_SUSPECTED?`).
- Every failure returns a generic error to the client; the reason only goes to the audit log - draw it like that.

## Legend
Each Plan page has a legend (title `Legend` in `heading` style) with one sample per style used on the page and a note `[#nnn] = ticket that implements the step. …`. When you introduce a new kind of element, add it to the legend.
