#!/usr/bin/env bash
# GitHub Deployments of the PR previews (docs/preview.md). They give the PR its "View deployment" button.
# All previews share the environment `preview`; the deployments of one PR are found by their task `preview:pr-<number>`.
#   GH_TOKEN=... REPO=owner/name PR=731 preview-deployments.sh create <sha> <url>
#       new deployment of <sha> with state success and environment_url <url>; the PR's older ones become inactive
#   GH_TOKEN=... REPO=owner/name PR=731 preview-deployments.sh deactivate
#       all deployments of the PR become inactive (preview stopped or removed)
set -euo pipefail

: "${GH_TOKEN:?}" "${REPO:?}" "${PR:?}"
environment=preview
task="preview:pr-$PR"

# Sets every deployment of the PR except <keep> to inactive, unless it already is.
deactivate() {
  local keep="${1:-}" id state
  gh api --paginate "repos/$REPO/deployments?environment=$environment&task=$(jq -rn --arg t "$task" '$t | @uri')" \
    --jq '.[].id' | while read -r id; do
    [[ "$id" == "$keep" ]] && continue
    state=$(gh api "repos/$REPO/deployments/$id/statuses?per_page=1" --jq '.[0].state // ""')
    [[ "$state" == inactive ]] && continue
    gh api "repos/$REPO/deployments/$id/statuses" -f state=inactive --silent
    echo "Deployment $id: inactive"
  done
}

case "${1:-}" in
  create)
    sha="${2:?sha}"
    url="${3:?url}"
    # required_contexts [] : do not wait for other checks, the instance already runs.
    # transient_environment: the instance disappears with the PR.
    id=$(jq -n --arg sha "$sha" --arg env "$environment" --arg task "$task" --argjson pr "$PR" '{
        ref: $sha, environment: $env, task: $task, payload: { pr: $pr },
        description: "PR #\($pr)", auto_merge: false, required_contexts: [],
        transient_environment: true, production_environment: false
      }' | gh api "repos/$REPO/deployments" --input - --jq .id)
    # auto_inactive false: all previews share the environment, so a new deployment must not deactivate
    # the deployments of other PRs. The PR's own older ones are deactivated below.
    jq -n --arg url "$url" '{
        state: "success", environment_url: $url, description: "Preview is live", auto_inactive: false
      }' | gh api "repos/$REPO/deployments/$id/statuses" --input - --silent
    echo "Deployment $id: $sha → $url"
    deactivate "$id"
    ;;
  deactivate)
    deactivate
    ;;
  *)
    echo "usage: preview-deployments.sh create <sha> <url> | deactivate" >&2
    exit 2
    ;;
esac
