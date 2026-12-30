---
applyTo: "drawIO/**"
---

# draw.io diagrams - Rules

Use the `drawio` skill (`.github/skills/drawio/SKILL.md`) for every read or change of a `.drawio` file. Do not write ad-hoc regex/XML scripts.

- Before writing: check whether the file is open in the editor; ask the user to save it and not edit it while you work.
- Write only through `drawio.py apply`, `add-page` and `page-*` (backup, concurrent-change check, validation).
- The file may contain the user's uncommitted changes: never revert, stash or commit it unless asked.
- Follow `.github/skills/drawio/house-style.md` (page names, `<page-id>-…` cell ids, colours, audit levels, `[#nnn]`).
- Finish with `drawio.py lint --since <first backup or HEAD>` clean (no new ERROR / SPACING) and a rendered PNG you have looked at.
- Never edit `OLD | …` pages.
