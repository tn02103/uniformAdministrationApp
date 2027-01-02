#!/usr/bin/env bash
# Usage: start-branch.sh [--dry-run] <feature|bugfix> <ticket> <slug> [base]
# Switches to the branch of a ticket, or creates it. Without [base]: epic branch of the parent issue, else develop.
set -euo pipefail

DRY_RUN=""
if [[ "${1:-}" == "--dry-run" ]]; then DRY_RUN=1; shift; fi
TYPE="${1:-}"; TICKET="${2:-}"; SLUG="${3:-}"; BASE="${4:-}"
if [[ ! "$TYPE" =~ ^(feature|bugfix)$ || ! "$TICKET" =~ ^[0-9]+$ || ! "$SLUG" =~ ^[a-z0-9-]+$ ]]; then
  echo "Usage: start-branch.sh [--dry-run] <feature|bugfix> <ticket> <slug: a-z 0-9 -> [base]" >&2
  exit 2
fi

git fetch --quiet origin

# An existing branch of the ticket wins, even with another slug or type
mapfile -t FOUND < <(git for-each-ref --format='%(refname)' refs/heads refs/remotes/origin \
  | sed -E 's#^refs/(heads|remotes/origin)/##' | grep -E "^(feature|bugfix)/#${TICKET}-" | sort -u || true)
if (( ${#FOUND[@]} > 1 )); then
  echo "Several branches exist for #${TICKET}, choose one:" >&2
  printf '  %s\n' "${FOUND[@]}" >&2
  exit 1
fi

if (( ${#FOUND[@]} == 1 )); then
  ACTION="switch to existing"; BRANCH="${FOUND[0]}"
else
  ACTION="create"; BRANCH="${TYPE}/#${TICKET}-${SLUG}"
  if [[ -z "$BASE" ]]; then
    PARENT="$(gh api graphql -F number="$TICKET" -f query='query($number: Int!) {
      repository(owner: "tn02103", name: "uniformAdministrationApp") { issue(number: $number) { parent { number } } } }' \
      --jq '.data.repository.issue.parent.number // empty')"
    if [[ -n "$PARENT" ]]; then
      BASE="$(git for-each-ref --format='%(refname)' refs/remotes/origin/epic \
        | sed 's#^refs/remotes/origin/##' | grep -E "^epic/#${PARENT}-" | head -n1 || true)"
    fi
    BASE="${BASE:-develop}"
  fi
  git rev-parse --verify --quiet "refs/remotes/origin/${BASE}" >/dev/null || { echo "Base origin/${BASE} does not exist." >&2; exit 1; }
fi

# Scripts, rules and the safety hook are part of the branch. Without them the work cannot continue after the switch
if [[ "$ACTION" == "create" ]]; then START="origin/${BASE}"
elif git rev-parse --verify --quiet "refs/remotes/origin/${BRANCH}" >/dev/null; then START="origin/${BRANCH}"
else START="$BRANCH"; fi
if ! git cat-file -e "${START}:.claude/hooks/guard-bash.mjs" 2>/dev/null; then
  echo "${START} does not contain the Claude Code setup. Nothing was switched. Merge develop (or the base of the branch) into it first." >&2
  exit 1
fi

echo "${ACTION}: ${BRANCH}${BASE:+ (base: ${BASE})}"
[[ -n "$DRY_RUN" ]] && exit 0

if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "There are uncommitted changes. Nothing was switched." >&2
  exit 1
fi
if [[ "$ACTION" == "create" ]]; then
  git switch --quiet --no-track -c "$BRANCH" "origin/${BASE}"
else
  git switch --quiet "$BRANCH"
  if git rev-parse --verify --quiet '@{upstream}' >/dev/null; then git merge --ff-only --quiet '@{upstream}'; fi
fi
git status -sb | head -n1
