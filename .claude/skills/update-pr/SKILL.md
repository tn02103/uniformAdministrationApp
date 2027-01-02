---
name: update-pr
description: "Work through the review comments and failed checks of a pull request, or add a requirement to it."
argument-hint: "<PR number> [additional requirement]"
disable-model-invocation: true
allowed-tools: Bash(bash .github/skills/branch-manager/scripts/*) Bash(.github/skills/branch-manager/scripts/*) Bash(node .github/skills/branch-manager/scripts/ticket.mjs show *) Bash(node .github/skills/pull-request/scripts/pr.mjs *) Bash(npx prisma migrate dev *) Bash(git switch *) Bash(git merge --ff-only *) Edit Write
---

# Update pull request: $ARGUMENTS

Starting this workflow is the user's permission to commit, push to the branch of this PR and answer its comments. It is no permission to merge, to resolve threads, to reset the database or to push any other branch.

## 1. Read
1. `node .github/skills/pull-request/scripts/pr.mjs show <pr>` and `pr.mjs failures <pr>`. No number given: use the PR of the current branch (`gh pr view`).
2. Stop if the PR is closed or merged, comes from a fork, or there are uncommitted changes.
3. Switch to its branch and update it: `git fetch origin`, `git switch <branch>`, `git merge --ff-only origin/<branch>`.
4. If the PR has conflicts, follow `.claude/skills/fix-conflicts/SKILL.md` first.

## 2. Sort
Put every open thread, general comment, failed check and the additional requirement into one of these groups:
- **Change:** clear what to do. This includes suggestion blocks.
- **Question:** the user wants an answer. Answer it, change nothing.
- **Unclear or contradictory:** to the ticket, another comment or the rules. Collect these and ask once with AskUserQuestion.
- **Not convincing:** you see a concrete disadvantage. Do not change it silently and do not ignore it: include it in the same question, with your recommendation.

Skip threads whose last comment already answers the request. For bot comments check first whether they are right.
A comment often stands for a pattern: look for the same problem in the rest of this PR, not in the whole repository.

## 3. Change
1. Change only what the comments, the checks or the requirement ask for.
2. New or changed behaviour: test first, as in `.claude/skills/implement-ticket/SKILL.md`, step 3.
3. Commit per topic. Stage files by name, never with `git add -A`.
4. Run the affected tests, `lint` and `types`, and the affected E2E files if a tested page changed.
5. Use the `reviewer` agent only if logic in the DAL, permissions or migrations changed, or for an additional requirement.

<!-- DISABLED until the public docs are revised. Skip this step completely.
6. If the change is visible to users, give the `docs-writer` agent the base branch and a summary, and commit its update.
-->

## 4. Finish
1. `node .github/skills/pull-request/scripts/pr.mjs push`
2. Answer every handled thread with `pr.mjs reply`, in the language of the comment: `Done in <short sha>: <what changed, where>`, or the answer, or why it was not changed. Do not resolve threads, the user does that.
3. Update the description with `pr.mjs body` if it is no longer correct, including the test plan.
4. Wait for CI in the background. On a failure fix what this change caused, at most twice.
5. Report in a few lines: what changed, what was only answered, what is open, CI result.
