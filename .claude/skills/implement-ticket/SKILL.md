---
name: implement-ticket
description: "Implement a GitHub issue from branch to pull request."
argument-hint: "<issue number> [extra instructions]"
disable-model-invocation: true
allowed-tools: Bash(bash .github/skills/branch-manager/scripts/start-branch.sh *) Bash(bash .github/skills/branch-manager/scripts/ticket-status.sh *) Bash(node .github/skills/branch-manager/scripts/ticket.mjs show *) Bash(node .github/skills/pull-request/scripts/pr.mjs *) Bash(npx prisma migrate dev *) Edit Write
---

# Implement ticket: $ARGUMENTS

Starting this workflow is the user's permission to commit, push the ticket branch and open a pull request. It is no permission to merge, to push any other branch, to reset the database or to change the ticket text.

Work through the steps without reporting each one. Stop only for the reasons named here.

## 1. Understand
1. Read the ticket: `node .github/skills/branch-manager/scripts/ticket.mjs show <n>`. Read linked tickets only if the work depends on them. No number given: ask for it.
2. Stop and tell the user if the ticket is closed, has an open PR, needs a ticket that is not finished, or is an epic with sub-issues.
3. Read the affected code. Treat causes and solutions named in the ticket as hints and check them.
4. If a decision is open that changes what gets built (behaviour, roles, existing data), ask all such questions at once with AskUserQuestion, each with a recommendation. Decide everything else yourself and note it for the PR.
5. If the ticket is too big for one reviewable PR, propose a split and stop.

## 2. Prepare
1. `bash .github/skills/branch-manager/scripts/start-branch.sh <feature|bugfix> <n> <slug>`. If it refuses, stop and tell the user why. Never stash or discard changes.
2. `bash .github/skills/branch-manager/scripts/ticket-status.sh <n> "In progress"`
3. Run the `local-env` setup script if the lockfile, the schema or the migrations differ from the branch before.
4. Write a short task list, one entry per behaviour. Do not write a plan document.

## 3. Build, test first
For each behaviour:
1. Write the test at the level the testing rules name: integration test for DAL functions, component test for UI behaviour, unit test only for logic without the database. For a bug: the test that reproduces it.
2. Run only this file with the `run-tests` skill. It must fail for the expected reason. If it passes, the test or your understanding is wrong.
3. Write the code until it passes, then clean up.

Order across layers: schema and migration, DAL, frontend, E2E. Add E2E tests only where the E2E rules ask for them.
If `prisma migrate dev` wants to reset the database, stop and ask.
Commit each finished layer or behaviour. Stage files by name, never with `git add -A` or `git add .`: the folder may contain private files of the user.

## 4. Check
1. Run the full suites of the changed layers, plus `lint` and `types`. Give long runs to the `test-runner` agent.
2. If E2E tests were added or a tested page changed: `build`, then the affected E2E files. The full E2E suite runs in CI.
3. A failure you did not cause: check it against the base branch before you call it that.

## 5. Review
1. Give the `reviewer` agent the ticket number, the base branch and the decisions you made, not your opinion of the code.
2. Check each finding in the code. Fix the real ones, with a test for bugs, and run the affected checks again.
3. Let the same agent check the fixes once if there was a `must fix`. No further rounds. Put findings you reject or leave open in the PR notes, with the reason.

<!-- DISABLED until the public docs are revised. Skip this step completely.
To enable it, remove these comment markers, here and in update-pr/SKILL.md and AGENTS.md.

## 5b. Docs
Give the `docs-writer` agent the base branch and a summary of what changes for the user. Check its text against the code and commit it with the change.
-->

## 6. Pull request
1. `node .github/skills/pull-request/scripts/pr.mjs push`, then `create <base> "<feat|bugfix>:#<n> <title>"` with the description from the `pull-request` skill. Base: the branch this one was created from.
2. Go through the acceptance criteria of the ticket. Name each one that is not met in the PR notes.
3. `ticket-status.sh <n> "In review"`
4. Run `pr.mjs wait <pr>` in the background. Fix what this change caused and push again, at most twice. Report anything else, do not repair it here.

## 7. Report
In a few lines: PR link, what was built, decisions you made, what is not tested or not met, CI result. No list of files.
