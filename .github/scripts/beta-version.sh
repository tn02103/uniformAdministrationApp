#!/usr/bin/env bash
# Computes the version of a Beta release (release-beta.yml). Run in a checkout of the branch.
#   BRANCH  develop or releases/vX.Y.x
#   BUMP    patch | minor | major
# package.json holds the next version as `X.Y.Z-snapshot`; B = X.Y.Z.
#   patch -> B, minor -> next minor of B, major -> next major of B
# N = highest existing beta N of that version + 1 (starts at 1). Fails if the Pro tag of that version exists.
# Outputs: version (X.Y.Z-beta.N), tag (vX.Y.Z-beta.N), base (X.Y.Z)
set -euo pipefail
source "$(dirname "$0")/release-lib.sh"

: "${BRANCH:?}" "${BUMP:?}"

branch_kind=$(check_release_branch "$BRANCH")

snapshot=$(package_version)
[[ "$snapshot" =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)-snapshot$ ]] \
  || fail "package.json version '$snapshot' is not of the form X.Y.Z-snapshot."
major=${BASH_REMATCH[1]} minor=${BASH_REMATCH[2]} patch=${BASH_REMATCH[3]}

if [[ "$branch_kind" != develop ]]; then
  [[ "$BUMP" == patch ]] || fail "Only 'patch' releases are allowed on $BRANCH. Minor and major releases are made from develop."
  [[ "$major.$minor" == "$branch_kind" ]] \
    || fail "package.json version '$snapshot' does not belong to $BRANCH."
fi

case "$BUMP" in
  patch) base="$major.$minor.$patch" ;;
  minor) base="$major.$((minor + 1)).0" ;;
  major) base="$((major + 1)).0.0" ;;
  *) fail "bump must be patch, minor or major, got '$BUMP'." ;;
esac

remote_tag_exists "v$base" \
  && fail "v$base is already released. Set package.json to the next version, or choose another bump."

last=$(git ls-remote --tags --refs origin "refs/tags/v$base-beta.*" \
  | sed -nE "s#.*refs/tags/v${base//./\\.}-beta\.([0-9]+)\$#\1#p" | sort -n | tail -n1)
n=$(( ${last:-0} + 1 ))
version="$base-beta.$n"

remote_tag_exists "v$version" && fail "Tag v$version already exists."

echo "package.json: $snapshot, bump: $BUMP -> $version"
output version "$version"
output tag "v$version"
output base "$base"
