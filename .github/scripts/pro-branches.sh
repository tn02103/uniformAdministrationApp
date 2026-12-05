#!/usr/bin/env bash
# Branch maintenance after a Pro release (release-pro.yml, steps 6-10). Run in a full checkout with push access.
#   VERSION  released X.Y.Z
#   SHA      commit of the Pro tag
#   BRANCH   branch the release was started on: develop or releases/vX.Y.x
#   DRY_RUN  true = push nothing, open nothing; remote-tracking refs are moved locally to simulate the pushes
#   GH_TOKEN, GITHUB_REPOSITORY  for the merge PR and starting the Dev snapshot (not needed with DRY_RUN=true)
#
# 1. BRANCH gets package.json X.Y.(Z+1)-snapshot, unless it already holds a higher version.
# 2. A release branch is merged into develop. Conflicts only in the version fields of package.json /
#    package-lock.json are resolved (the higher version wins); on any other conflict a PR is opened instead.
# 3. releases/vX.Y.x is created at the tag, or moved forward to it, and gets the next patch snapshot as well,
#    so a patch can be released from it right away.
# 4. Old release branches are deleted: the newest KEEP_MINORS of the newest major, the newest one of each older major.
# 5. If develop changed, the Dev snapshot workflow is started (pushes with GITHUB_TOKEN start no workflows).
set -euo pipefail
source "$(dirname "$0")/release-lib.sh"

: "${VERSION:?}" "${SHA:?}" "${BRANCH:?}"
DRY_RUN="${DRY_RUN:-false}"
KEEP_MINORS="${KEEP_MINORS:-5}"
PACKAGE_FILES=(package.json package-lock.json)

check_release_branch "$BRANCH" > /dev/null
IFS=. read -r major minor patch <<< "$VERSION"
next="$major.$minor.$((patch + 1))"
release_branch=$(release_branch_of "$VERSION")
develop_changed=false
errors=0

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git fetch --quiet --prune origin '+refs/heads/*:refs/remotes/origin/*'

# push_ref SRC BRANCH [--force-with-lease=...]: updates a remote branch, or only the local remote-tracking ref in a dry-run.
push_ref() {
  local src="$1" branch="$2"
  shift 2
  if [[ "$DRY_RUN" == true ]]; then
    echo "[dry-run] would push $(git rev-parse --short "$src") to $branch"
    git update-ref "refs/remotes/origin/$branch" "$src"
  else
    git push "$@" origin "$src:refs/heads/$branch"
  fi
}

# Normalized content of a package file at a commit, for comparing without the version fields.
normalized() {
  local tmp
  tmp=$(mktemp)
  git show "$1:$2" > "$tmp"
  node "$SCRIPTS_DIR/package-version.mjs" normalize "$tmp"
  cat "$tmp"
  rm -f "$tmp"
}

# set_snapshot BRANCH: commits X.Y.(Z+1)-snapshot to BRANCH unless it holds that version or a higher one.
set_snapshot() {
  local branch="$1" current base
  current=$(git show "origin/$branch:package.json" | node "$SCRIPTS_DIR/package-version.mjs" get /dev/stdin)
  base="${current%-snapshot}"
  if [[ "$base" == "$next" ]] || version_gt "$base" "$next"; then
    echo "$branch already holds $current, version not changed."
    return
  fi
  git checkout --quiet --detach "origin/$branch"
  node "$SCRIPTS_DIR/package-version.mjs" set "$next-snapshot"
  git add "${PACKAGE_FILES[@]}"
  git commit --quiet -m "Release v$VERSION: set version to $next-snapshot"
  push_ref HEAD "$branch"
  [[ "$DRY_RUN" == true ]] || git fetch --quiet origin "+refs/heads/$branch:refs/remotes/origin/$branch"
  [[ "$branch" != develop ]] || develop_changed=true
  echo "$branch: $current -> $next-snapshot"
  summary "- \`$branch\`: version \`$current\` → \`$next-snapshot\`"
}

# Resolves a merge whose only conflicts are version fields of the package files. Returns 1 if anything else conflicts.
resolve_version_conflicts() {
  local file stage tmp
  local -a conflicted
  mapfile -t conflicted < <(git diff --name-only --diff-filter=U)
  for file in "${conflicted[@]}"; do
    [[ " ${PACKAGE_FILES[*]} " == *" $file "* ]] || { echo "Conflict in $file"; return 1; }
  done
  for file in "${conflicted[@]}"; do
    tmp=$(mktemp -d)
    for stage in 1 2 3; do
      git show ":$stage:$file" > "$tmp/$stage" 2> /dev/null || { echo "$file: missing merge stage $stage"; return 1; }
      node "$SCRIPTS_DIR/package-version.mjs" normalize "$tmp/$stage"
    done
    git merge-file -p "$tmp/2" "$tmp/1" "$tmp/3" > "$file" || { echo "Conflict in $file beyond the version"; return 1; }
    rm -rf "$tmp"
    git add "$file"
  done
}

# After a merge: package files get the higher version of both sides.
apply_higher_version() {
  local ours theirs higher
  ours=$(git show HEAD^1:package.json | node "$SCRIPTS_DIR/package-version.mjs" get /dev/stdin)
  theirs=$(git show HEAD^2:package.json | node "$SCRIPTS_DIR/package-version.mjs" get /dev/stdin)
  higher="$ours"
  version_gt "${theirs%-snapshot}" "${ours%-snapshot}" && higher="$theirs"
  # Sets both files: after resolving conflicts, either may still hold the placeholder version.
  node "$SCRIPTS_DIR/package-version.mjs" set "$higher"
  if ! git diff --quiet -- "${PACKAGE_FILES[@]}"; then
    git add "${PACKAGE_FILES[@]}"
    git commit --quiet --amend --no-edit
  fi
}

merge_into_develop() {
  local message="Merge $BRANCH (v$VERSION) into develop"
  git checkout --quiet --detach origin/develop
  if git merge-base --is-ancestor "origin/$BRANCH" origin/develop; then
    echo "develop already contains $BRANCH."
    return
  fi
  if git merge --quiet --no-ff --no-edit -m "$message" "origin/$BRANCH"; then
    apply_higher_version
  elif resolve_version_conflicts; then
    git commit --quiet --no-edit -m "$message"
    apply_higher_version
    echo "Resolved version conflicts in the package files."
  else
    git merge --abort
    open_merge_pr
    return
  fi
  # Rejected e.g. by branch protection, a concurrent push or changed workflow files (GITHUB_TOKEN may not push them).
  if ! push_ref HEAD develop; then
    echo "::warning::Could not push the merge to develop, opening a PR instead."
    open_merge_pr
    return
  fi
  develop_changed=true
  summary "- \`$BRANCH\` merged into \`develop\`"
}

open_merge_pr() {
  local title="Merge $BRANCH (v$VERSION) into develop" existing
  if [[ "$DRY_RUN" == true ]]; then
    echo "[dry-run] would open PR: $title"
    summary "- Merge conflict: would open a PR \`$BRANCH\` → \`develop\`"
    return
  fi
  existing=$(gh pr list --repo "$GITHUB_REPOSITORY" --base develop --head "$BRANCH" --state open --json url --jq '.[0].url')
  if [[ -z "$existing" ]]; then
    existing=$(gh pr create --repo "$GITHUB_REPOSITORY" --base develop --head "$BRANCH" --title "$title" \
      --body "Release v$VERSION was made from \`$BRANCH\`. Merging it into \`develop\` automatically failed because of conflicts. Resolve them in this PR.")
  fi
  echo "Merge conflict, PR: $existing"
  summary "- Merge conflict: PR \`$BRANCH\` → \`develop\`: $existing"
}

# True if BRANCH differs from the commit it shares with SHA only in the version fields of the package files.
only_version_changes() {
  local branch="$1" base file
  base=$(git merge-base "$SHA" "origin/$branch")
  while read -r file; do
    [[ -z "$file" ]] && continue
    [[ " ${PACKAGE_FILES[*]} " == *" $file "* ]] || return 1
    [[ "$(normalized "$base" "$file")" == "$(normalized "origin/$branch" "$file")" ]] || return 1
  done < <(git diff --name-only "$base" "origin/$branch")
}

update_release_branch() {
  local old
  if ! git rev-parse -q --verify "refs/remotes/origin/$release_branch" > /dev/null; then
    push_ref "$SHA" "$release_branch"
    summary "- \`$release_branch\` created at \`v$VERSION\`"
  elif git merge-base --is-ancestor "$SHA" "origin/$release_branch"; then
    echo "$release_branch already contains v$VERSION."
  elif git merge-base --is-ancestor "origin/$release_branch" "$SHA"; then
    push_ref "$SHA" "$release_branch"
    summary "- \`$release_branch\` fast-forwarded to \`v$VERSION\`"
  elif only_version_changes "$release_branch"; then
    # Typically the snapshot commit of the previous release: it is replaced by the one below.
    old=$(git rev-parse "origin/$release_branch")
    push_ref "$SHA" "$release_branch" "--force-with-lease=refs/heads/$release_branch:$old"
    summary "- \`$release_branch\` moved to \`v$VERSION\` (it only had version changes on top)"
  else
    echo "::error::$release_branch has changes that are not in v$VERSION, so it cannot be moved to the tag. Merge it into develop and update it by hand."
    summary "- ❌ \`$release_branch\` has changes that are not in \`v$VERSION\` and was not updated"
    errors=$((errors + 1))
    return
  fi
  [[ "$DRY_RUN" == true ]] || git fetch --quiet origin "+refs/heads/$release_branch:refs/remotes/origin/$release_branch"
  set_snapshot "$release_branch"
}

cleanup_release_branches() {
  local branches newest_major branch maj min last_major="" kept=0
  branches=$(git for-each-ref --format='%(refname:lstrip=3)' 'refs/remotes/origin/releases/' \
    | grep -E '^releases/v[0-9]+\.[0-9]+\.x$' \
    | sed -E 's#^releases/v([0-9]+)\.([0-9]+)\.x$#\1 \2#' | sort -k1,1nr -k2,2nr || true)
  newest_major=$(head -n1 <<< "$branches" | cut -d' ' -f1)
  while read -r maj min; do
    [[ -z "$maj" ]] && continue
    branch="releases/v$maj.$min.x"
    [[ "$maj" == "$last_major" ]] || kept=0
    last_major="$maj"
    kept=$((kept + 1))
    if [[ "$branch" == "$release_branch" ]] \
      || { [[ "$maj" == "$newest_major" ]] && (( kept <= KEEP_MINORS )); } \
      || { [[ "$maj" != "$newest_major" ]] && (( kept == 1 )); }; then
      continue
    fi
    if [[ "$DRY_RUN" == true ]]; then
      echo "[dry-run] would delete $branch"
      git update-ref -d "refs/remotes/origin/$branch"
    else
      git push --quiet origin --delete "$branch"
    fi
    summary "- \`$branch\` deleted"
  done <<< "$branches"
}

summary "### Branches"
set_snapshot "$BRANCH"
[[ "$BRANCH" == develop ]] || merge_into_develop
update_release_branch
cleanup_release_branches

if [[ "$develop_changed" == true ]]; then
  if [[ "$DRY_RUN" == true ]]; then
    echo "[dry-run] would start the Dev snapshot workflow on develop"
  else
    gh workflow run dev-snapshot.yml --repo "$GITHUB_REPOSITORY" --ref develop
    summary "- Dev snapshot workflow started for \`develop\`"
  fi
fi

if [[ "$DRY_RUN" == true ]]; then
  echo "Resulting branches (dry-run, nothing pushed):"
  git for-each-ref --format='  %(refname:lstrip=3) %(objectname:short) %(subject)' refs/remotes/origin/develop 'refs/remotes/origin/releases/'
fi
exit $(( errors > 0 ))
