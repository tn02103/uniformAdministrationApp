---
name: branch-manager
description: "Read a ticket, create or switch to its branch, and read or set its status on the GitHub project board. Use when starting, continuing or finishing work on an issue."
---

# Branches and ticket status

```bash
bash .github/skills/branch-manager/scripts/start-branch.sh [--dry-run] <feature|bugfix> <ticket> <slug> [base]
bash .github/skills/branch-manager/scripts/ticket-status.sh [--dry-run] <ticket> [status]
node .github/skills/branch-manager/scripts/ticket.mjs show <ticket>              # description, comments, sub-issues, PRs
node .github/skills/branch-manager/scripts/ticket.mjs update <ticket> [title]    # new description from stdin
```

- Change a ticket text only after the user agreed to the new text.
- `start-branch.sh` switches to an existing branch of the ticket or creates one. Default base: the epic branch of the parent issue, else `develop`. It stops on uncommitted changes and does not push.
- For a patch of a released version pass the base, e.g. `releases/v2.8.x` (see `docs/playbooks/release.md`).
- Slug: short, English, `a-z 0-9 -`.
- Status names: Backlog, Requirement Analsys (spelled like this), Ready, In progress, In review, To be released, Done.
- For changes to an existing PR stay on its branch.
