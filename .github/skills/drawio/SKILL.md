---
name: drawio
description: "Inspect, edit, validate, lint and render draw.io diagrams (drawIO/*.drawio) with ready-made scripts and the project's house style. Use whenever a task reads or changes a .drawio file: adding a page, adding or rerouting nodes and edges, checking a plan page against the code, or rendering a page to look at it. Replaces ad-hoc regex/XML scripts."
user-invocable: true
---

# draw.io toolkit

One script does everything: `.github/skills/drawio/scripts/drawio.py` (Python 3 + lxml + Pillow).
Below, `DIO` = `python3 .github/skills/drawio/scripts/drawio.py` and `F` = the .drawio file.

Read [house-style.md](house-style.md) before adding anything to a `Plan | …` page.

## Safety rules (always)
1. **Editor first.** Before writing, check whether the file is open in VS Code (e.g. the `getOpenEditors` IDE tool). If it is, ask the user to **save it now and not edit it while you work**. An open tab without unsaved changes reloads from disk by itself; a tab with unsaved changes later overwrites your work or reports a conflict.
2. **Only write through `apply`, `add-page` and the `page-*` commands.** They back up the file (`~/.cache/drawio-skill/backups/`), refuse to write if the file changed meanwhile, re-write only the edited page, and validate. Never edit the XML with sed/regex.
3. The file may hold the user's **uncommitted changes** - never `git checkout`/`git stash` it, and never commit it unless asked.
4. Never change cells you were not asked to change (including `OLD | …` pages).

## Workflow
1. `DIO pages F` - find the page (use the exact name with `-p`; a number means position in the file).
2. `DIO inspect F -p "Plan | X" [--region x,y,w,h] [--ids prefix-] [--free]` - cells with house-style names, absolute coordinates, edges with exit/entry sides, free areas. `--raw id1,id2` prints exact XML; `--raw-style` prints full styles.
3. Plan the change on paper: ids, positions (grid of 10), which side each edge leaves/enters. Leave ≥ 40 px (one big grid box), ideally 60 px, between components (shapes, frames, frame borders) and keep labels off other lines. After implementing a flow, outline its functions (house-style.md, "Function scopes").
4. Write an ops file (scratchpad) and run `DIO apply F -p "Plan | X" ops.json --dry-run`, then without `--dry-run`. Note the backup path of your **first** write - it is your lint baseline.
5. `DIO lint F -p "Plan | X" --since <first backup>` (or `--since HEAD`) - shows only findings your change caused; fix every ERROR and SPACING warning (re-run apply with `update` ops). `--ids <prefix>` still works for brand-new cells.
6. `DIO render F -p "Plan | X" --region x,y,w,h [--scale 2]` and **look at the PNG** (Read tool). Each render gets a new file name - always read the path the command printed.
7. Repeat 5-6 until lint is clean for your cells and the picture reads well. Then tell the user what changed and remind them about rule 1.

## Commands
| Command | Purpose |
|---|---|
| `pages F` | index, name, id, cell count, content bbox |
| `inspect F -p P` | `--region`, `--ids`, `--raw ids`, `--raw-style`, `--full`, `--free [--margin 30]`; `--flow <id>\|auto [--depth N]` prints the decision tree from a node (`token status? ├─ active → … └─ rotated → …`) - use it to compare a plan page with the code |
| `styles` | house styles with default sizes (from `styles.json`) |
| `validate F [-p P]` | duplicate ids, missing source/target/parent, bad geometry, id prefix warnings (`<object>` wrappers handled); exit 1 on errors |
| `apply F -p P ops.json` | `--dry-run`; ops from file or `-` (stdin) |
| `add-page F --name "Plan \| X" --id plan-x [--after "Plan \| Y"]` | empty page with layer `1` |
| `page-dup F -p P --name N --id ID [--after Q] [--keep-ids]` | copy a page; cell ids get the new page prefix (`plan-a-7` → `plan-b-7`) |
| `page-rename F -p P [--name N] [--id ID] [--keep-ids]` | rename; a new id re-prefixes the cell ids and updates `data:page/id,…` links |
| `page-delete F -p P --yes` | delete a page - only after the user agreed |
| `page-move F -p P --after Q \| --before Q \| --first \| --last` | reorder pages |
| `page-move F -p P --to OTHER.drawio [--copy] [--after Q]` | move (or copy) a page to another file, created if missing (e.g. `authentication-old.drawio` for `OLD \| …` pages) |
| `render F -p P` | PNG of the page; `--region x,y,w,h` crops (diagram coordinates), `--scale 2` for detail, `-o` to choose the path (must be under `$HOME`) |
| `lint F -p P` | checks the *rendered* page: `EDGE_THROUGH_SHAPE`, `EDGE_THROUGH_LABEL` (edge labels, text, frame titles), `LABEL_OVERLAP`, `LABEL_ON_SHAPE`, `SHAPE_OVERLAP`, `LABEL_OVERFLOW`, `OUTSIDE_FRAME`, `EDGES_OVERLAP`, `SPACING` (gap < `--min-gap 40` between siblings, to the innermost frame's border, < 20 px to a frame title; nested and polygon frames handled, legends skipped), `BOX_TOO_TALL`, `EDGE_CROSSING` (INFO); filter with `--since FILE\|REV`, `--ids`, `--region`, `--ignore`; exit 1 on errors |

Older pages have existing lint findings - use `--since` and only fix what your change caused or what the user asked for. `--since` matches findings by code + cell ids without the page prefix, so it also works across `page-dup` / `page-rename` (pass `--since-page "<old name>"` when the page name changed in between).

## Ops reference (`apply`)
```json
{"ops": [
  {"op": "add-node", "id": "plan-refresh-rv-20", "style": "decision", "label": "token revoked?", "x": 400, "y": 900},
  {"op": "add-node", "id": "plan-refresh-rv-21", "style": "audit-warning+new", "label": "<b>AUDIT WARNING</b> reuse suspected", "x": 760, "y": 920, "w": 250, "h": 44},
  {"op": "add-node", "id": "plan-refresh-rv-22", "style": "frame-tx", "label": "one DB transaction", "x": 360, "y": 860, "w": 700, "h": 300, "z": "back"},
  {"op": "add-edge", "id": "plan-refresh-rv-23", "source": "plan-refresh-rv-20", "target": "plan-refresh-rv-21", "style": "flow-failure",
   "label": "yes", "exit": "right", "entry": "left", "points": [[700, 945]], "labelPos": -0.6, "labelShift": 0},
  {"op": "update", "id": "plan-refresh-rv-5", "label": "new text", "x": 100, "w": 280, "set": {"fontSize": "10"}, "target": "plan-refresh-rv-20", "points": null},
  {"op": "move", "ids": ["plan-refresh-rv-20", "plan-refresh-rv-21"], "dx": 0, "dy": 120},
  {"op": "delete", "id": "plan-refresh-rv-9"},

  {"op": "add-node", "id": "plan-refresh-fn-fs-x", "style": "fn-frame", "fn": "rotate()", "file": "refreshAccessToken.ts",
   "desc": "what it does", "fit": ["plan-refresh-fn-32", "plan-refresh-fn-51"], "pad": 40, "z": "back"},
  {"op": "add-node", "id": "plan-refresh-fn-fs-y", "style": "fn-frame", "fn": "handleReuse()", "file": "handleReuse.ts",
   "polygon": [[100, 200], [620, 200], [620, 560], [900, 560], [900, 800], [100, 800]], "z": "back"},
  {"op": "update", "id": "plan-refresh-fn-75", "fn": "findSuccessor()", "file": "helper.tokens.ts"},
  {"op": "fit-frame", "id": "plan-refresh-50", "cells": ["plan-refresh-51", "plan-refresh-52"], "pad": 40},
  {"op": "spread", "region": [0, 600, 1400, 900], "factor": 1.3, "pushBelow": true, "pushRight": true}
]}
```
- **style**: a name from `styles` (`step`, `decision`, `failure`, `audit-info`, `flow`, `flow-failure`, `audit-link`, …), `name+new` for the orange dashed marker, or a raw style string. `set` adds/overrides single keys (`null` removes one).
- **label**: HTML (`<b>`, `<i>`, `<br>`); `\n` becomes `<br>`. No manual escaping - the script does it.
- **x / y**: absolute diagram coordinates, also for children of a container (`"parent": "<id>"`, converted for you). `w`/`h` default to the style's size.
- **exit / entry**: `top`, `bottom`, `left`, `right`, `top-left`, … or `[x, y]` (0..1 on the shape). `null` in `update` removes the constraint.
- **points**: waypoints `[[x, y], …]` (absolute). Orthogonal edges need only the corner points. `null`/`[]` clears them.
- **labelPos**: -1 (at source) … 0 (middle) … 1 (at target). **labelShift**: px perpendicular to the edge.
- **z**: `"back"` (behind everything - frames, lanes) or `"front"` (default); `"before": "<id>"` for an exact z position.
- **move** shifts vertices and also the waypoints of edges between two moved vertices (`"withEdges": false` to skip). An edge listed in `ids` moves its waypoints and its free ends (`sourcePoint` / `targetPoint`, e.g. lifelines and messages on scenario pages).
- **delete** removes children and connected edges too (`"cascade": false` makes it fail instead).
- **fn** + **file** (function scopes): on `fn-frame` it writes the title `ƒ name() · file` (+ `desc` as normal-weight second line) and sets stroke/title to the file's colour; on any other shape it adds the 10 px `ƒ name() · file` first line (replacing an existing one). `"fnCall": true` writes `ƒ → name()`. Colours come from `styles.json` → `files`; a new file must be added there first (or pass `"color"`).
- **polygon**: absolute corner points; box, `polyCoords` (0..1, clockwise from top-left) and `shape=mxgraph.basic.polygon` are computed for you (`add-node` and `update`).
- **fit** (on `add-node`) / **fit-frame**: frame box = bounding box of the listed cells + `pad` (default 40) on each side + room for the title lines, snapped to the grid. Children of the frame keep their position.
- **spread**: scales the *positions* of top-level cells inside `region` (or `ids`) around `origin` (default: top-left of the selection) by `factor` (or `fx`/`fy`); shapes keep their size, rectangular frames are refitted to their content (`"frames": "scale"` to scale them instead; polygons are always scaled), waypoints of edges inside are scaled. `pushBelow` / `pushRight` move everything below / right of the selection by the growth (and grow frames around it). Always lint `--since` the backup afterwards and fix labels and loose edges by hand.
- Ops run in order; the whole batch is validated before anything is written.

## Layout tips (these caused most re-work before)
- Main flow top → bottom, failures to the right (red `flow-failure`), audit documents right of the step they belong to, linked with `audit-link`.
- Decisions: `yes`/`no` on the edge; put `labelPos` near the decision (-0.6) so the label does not drift into other lines.
- Route around shapes with explicit `points` instead of hoping the auto-router finds a gap; keep 20 px away from frame titles (top-left of a frame).
- Size notes/text boxes to their text - lint reports `BOX_TOO_TALL` / `LABEL_OVERFLOW` with a suggested size.
- `inspect --free` lists empty rectangles (rendered edges included) - use it to place new groups.

## Environment notes
- draw.io desktop is found as `drawio` on PATH, Flatpak `com.jgraph.drawio.desktop`, `/opt/drawio/drawio`, or `$DRAWIO_BIN`. Without a display, `xvfb-run` is used if installed.
- Flatpak draw.io has a **private /tmp**: renders, SVG cache and backups live in `~/.cache/drawio-skill/` (override with `$DRAWIO_CACHE`, must be under `$HOME`).
- `-p` numbers are 1-based positions (draw.io ≥ 27). Prefer page names.
- Rendering reads the file on disk, not unsaved editor content.
- `lint` and `inspect --free` render an SVG first (~2 s, cached per file version).
