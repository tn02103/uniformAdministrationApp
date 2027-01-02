---
name: refine-ticket
description: "Discuss a ticket, check it against the code and write clear requirements into the GitHub issue."
argument-hint: "<issue number> [topic to discuss]"
disable-model-invocation: true
allowed-tools: Bash(bash .github/skills/branch-manager/scripts/*) Bash(.github/skills/branch-manager/scripts/*) Bash(node .github/skills/branch-manager/scripts/ticket.mjs show *)
---

# Refine ticket: $ARGUMENTS

Goal: a ticket that can be implemented in a fresh session without further questions. Write no code and create no branch.

## 1. Read
1. `node .github/skills/branch-manager/scripts/ticket.mjs show <n>`, plus the parent and directly linked tickets. Set the status to "Requirement Analsys" (spelled like this) with `ticket-status.sh`.
2. Look at the code it affects: what exists, what would have to change, what else uses it. Check every claim in the ticket, above all suspected causes.

## 2. Discuss
1. Start with what you found in a few sentences: what the ticket wants, what the code does today, where they do not fit together.
2. Collect the decisions that only the user can make. Ask with AskUserQuestion, at most four per round, the most consequential first. Each option says what it means for the user of the app and what it costs. Put your recommendation first.
3. Look for what is missing. Ask only about what matters here:
   - Who may do it (role)? What do the others see?
   - What happens to existing data and running processes?
   - Empty, double, parallel, cancelled: what happens then? Can it be undone?
   - Which other pages, reports, emails or exports show the same data?
   - Is there a simpler version that solves most of the problem?
4. Say so if you think a requirement is a bad idea, with the reason. The user decides.
5. For a flow with several states or roles, show a small Mermaid diagram. For authentication or larger flows offer a draw.io page, if the `drawio` skill exists on this branch.

## 3. Write
English, short, in the format of the existing tickets. Title: `<Area> | <what>`.

Feature: `## Problem`, `## Requirements`, `## AC`. Bug: `## Trigger`, `## What happens`, `## What it should do`, `## AC`. Add these only if needed:
- `## Decisions`: what was decided and why, including rejected options
- `## Technical notes`: affected places, data model, migration. Facts from the code, no step-by-step plan
- `## Not included`

Rules:
- Every requirement can be checked. Each AC describes behaviour that can be seen or tested.
- Keep references such as "Found in ..., see #n", and the usual last two AC (tests, PR).
- No open questions may be left. If one is, name it and leave the status as it is.
- Too big for one reviewable PR: propose sub-issues, each useful on its own, with their order.

Show the complete new text in the chat and ask whether to write it into the ticket. Only after a yes:
1. `ticket.mjs update <n> ["<new title>"]` with the text on stdin
2. Create agreed sub-issues with `gh issue create`, with the type label, and link them to the parent
3. `ticket-status.sh <n> "Ready"`

Finish with the link and `/implement-ticket <n>` as the next step, best in a new session.
