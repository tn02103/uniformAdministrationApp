#!/usr/bin/env bash
# Determines which beta a Pro release promotes (release-pro.yml). Run in a full checkout (all tags) of the branch.
#   BRANCH  develop or releases/vX.Y.x
#   BETA    optional: beta to promote, e.g. 2.8.2-beta.2 or v2.8.2-beta.2.
#           Default: the newest beta on the branch whose version has no Pro tag yet.
# Fails if the Pro tag vX.Y.Z already exists or the beta is not on the branch.
# Outputs: beta_version, beta_tag, version (X.Y.Z), tag (vX.Y.Z), sha (commit of the beta tag),
#          latest (true if X.Y.Z is the highest Pro version), previous_tag (highest lower Pro tag, may be empty),
#          release_branch (releases/vX.Y.x)
set -euo pipefail
source "$(dirname "$0")/release-lib.sh"

: "${BRANCH:?}"
BETA="${BETA:-}"
beta_pattern='^v([0-9]+\.[0-9]+\.[0-9]+)-beta\.([0-9]+)$'

branch_kind=$(check_release_branch "$BRANCH")

if [[ -n "$BETA" ]]; then
  beta_tag="v${BETA#v}"
  [[ "$beta_tag" =~ $beta_pattern ]] || fail "'$BETA' is not a beta version (X.Y.Z-beta.N)."
  git rev-parse -q --verify "refs/tags/$beta_tag" > /dev/null || fail "Tag $beta_tag does not exist."
  git merge-base --is-ancestor "$beta_tag^{commit}" HEAD || fail "$beta_tag is not on $BRANCH."
else
  # Betas on this branch whose X.Y.Z has no Pro tag; the highest one wins.
  beta_tag=$(git tag --merged HEAD --list 'v*-beta.*' | grep -E "$beta_pattern" | while read -r tag; do
      [[ "$tag" =~ $beta_pattern ]]
      git rev-parse -q --verify "refs/tags/v${BASH_REMATCH[1]}" > /dev/null || echo "$tag"
    done | sort -V | tail -n1)
  [[ -n "$beta_tag" ]] || fail "No unreleased beta found on $BRANCH. Run the Beta release first."
fi

[[ "$beta_tag" =~ $beta_pattern ]]
version=${BASH_REMATCH[1]}
beta_version=${beta_tag#v}

if [[ "$branch_kind" != develop ]]; then
  [[ "$(release_branch_of "$version")" == "$BRANCH" ]] || fail "$beta_tag does not belong to $BRANCH."
fi
remote_tag_exists "v$version" && fail "v$version is already released."

pro_tags=$(git tag --list 'v*' | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sed 's/^v//' | sort -V || true)
highest=$(tail -n1 <<< "$pro_tags")
previous=$(while read -r v; do [[ -n "$v" ]] && version_gt "$version" "$v" && echo "$v"; done <<< "$pro_tags" | tail -n1 || true)
latest=false
if [[ -z "$highest" ]] || version_gt "$version" "$highest"; then latest=true; fi

echo "Promoting $beta_tag to v$version (latest: $latest, previous release: ${previous:-none})"
output beta_version "$beta_version"
output beta_tag "$beta_tag"
output version "$version"
output tag "v$version"
output sha "$(git rev-parse "$beta_tag^{commit}")"
output latest "$latest"
output previous_tag "${previous:+v$previous}"
output release_branch "$(release_branch_of "$version")"
