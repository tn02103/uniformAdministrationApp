---
name: fix-conflicts
description: "Merge the base branch into a pull request branch and resolve the conflicts."
argument-hint: "[PR number, default: PR of the current branch]"
disable-model-invocation: true
allowed-tools: Bash(node .github/skills/pull-request/scripts/pr.mjs *) Bash(node .github/skills/branch-manager/scripts/ticket.mjs show *) Bash(bash .github/skills/local-env/scripts/setup.sh) Bash(git merge --no-commit --no-ff origin/*) Bash(git checkout --theirs package-lock.json) Bash(npx prisma migrate dev *) Edit Write
---

# Fix conflicts: $ARGUMENTS

Starting this workflow is the user's permission to merge the base branch **into the PR branch** and push the PR branch. Never the other way round, no rebase, no forced push.

## 1. Prepare
1. `pr.mjs show <pr>` gives the branch, the base and the purpose.
2. `pr.mjs checkout <pr>`. If it refuses, stop and tell the user why. It may already start the merge.
3. Otherwise `git merge --no-commit --no-ff origin/<base>`.

## 2. Understand both sides
For each conflict find out why each side changed it: `git log --merge --oneline -- <file>` and the PR or ticket of the commit. The result must keep the intention of **both** sides. Never take one side just because it is easier.

Ask the user only if the two sides contradict each other in behaviour. Name both behaviours and recommend one.

Fixed rules:
| File | Rule |
|---|---|
| `package.json` | merge by hand, the higher version wins unless this PR changed it on purpose |
| `package-lock.json` | never by hand: `git checkout --theirs package-lock.json`, then `npm install` |
| `prisma/schema.prisma` | merge by hand, then `npx prisma validate` |
| `prisma/migrations/` | never change a migration that is on the base. If the order or content of this PR's own migration no longer fits, create it again after the base's. If that needs a database reset, stop and ask |
| `public/locales/*.ts` | keep the keys of both sides, in `de.ts` and `en.ts` |
| `*.snap` | do not merge: solve the code first, then update the snapshots of the affected tests and check every changed line |
| `.github/instructions/`, `AGENTS.md` | keep the rules of both sides, remove contradictions |

## 3. Find silent conflicts
Git does not report these: one side renames or changes something the other side newly uses. Compare the changes of the base since the last merge (`git log --oneline <merge-base>..origin/<base>`) with the files of this PR, and check changed function signatures, renamed fields and new required parameters.

## 4. Check and push
1. Stage the solved files by name, never with `git add -A`. No conflict markers left: `git diff --check HEAD`.
2. `local-env` setup script if the lockfile, the schema or the migrations changed.
3. `types`, `lint` and the tests of all files that both sides touched. Full suites if the merge was large.
4. Commit the merge with a message that names the decisions, then `pr.mjs push`.
5. Report: conflicts and how each was solved, silent conflicts found, checks that ran.

If it goes wrong, `git merge --abort` restores the state before the merge, as long as it is not committed.
