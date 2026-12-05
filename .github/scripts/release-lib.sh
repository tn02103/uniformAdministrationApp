# Shared helpers of the release scripts. Source it: `source "$(dirname "$0")/release-lib.sh"`.
# Versions here are plain X.Y.Z unless a name says otherwise.

SCRIPTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

fail() {
  echo "::error::$*" >&2
  exit 1
}

# version_gt A B: true if X.Y.Z A is higher than B.
version_gt() {
  [[ "$1" != "$2" && "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -n1)" == "$1" ]]
}

# Version in package.json of the working tree, or of a file given as $1.
package_version() {
  node "$SCRIPTS_DIR/package-version.mjs" get "${1:-package.json}"
}

# remote_tag_exists TAG: checks the remote, not local tags, so a tag pushed in the meantime is seen.
remote_tag_exists() {
  [[ -n "$(git ls-remote --tags --refs origin "refs/tags/$1")" ]]
}

# Release branch for X.Y.Z: releases/vX.Y.x
release_branch_of() {
  local major minor
  IFS=. read -r major minor _ <<< "$1"
  echo "releases/v$major.$minor.x"
}

# Checks that a release may be started from BRANCH. Prints "develop" or the X.Y of a release branch.
check_release_branch() {
  local branch="$1"
  if [[ "$branch" == develop ]]; then
    echo develop
  elif [[ "$branch" =~ ^releases/v([0-9]+)\.([0-9]+)\.x$ ]]; then
    echo "${BASH_REMATCH[1]}.${BASH_REMATCH[2]}"
  else
    fail "Releases are started on 'develop' or 'releases/vX.Y.x', not on '$branch'."
  fi
}

# Writes key=value to $GITHUB_OUTPUT (or stdout outside of Actions).
output() {
  echo "$1=$2"
  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then echo "$1=$2" >> "$GITHUB_OUTPUT"; fi
}

# Appends a line to the job summary (or stdout outside of Actions).
summary() {
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then echo "$*" >> "$GITHUB_STEP_SUMMARY"; else echo "SUMMARY: $*"; fi
}
