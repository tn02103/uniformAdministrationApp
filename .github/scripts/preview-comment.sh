#!/usr/bin/env bash
# Creates or updates the one PR comment that shows the state of a PR preview (preview*.yml).
# The comment is found by the marker in its first line, so every workflow updates the same comment.
#   GH_TOKEN=... REPO=owner/name PR=731 STATE=live URL=https://... SHA=<head sha> preview-comment.sh
#   STATE     building | rolling-out | live | failed | build-failed | stopped | removed
#   RUN_URL   optional, link to the workflow run (building, build-failed)
#   CREATE    optional, `false` = only update an existing comment, never create one (default true)
set -euo pipefail

: "${GH_TOKEN:?}" "${REPO:?}" "${PR:?}" "${STATE:?}" "${URL:?}"
SHA="${SHA:-}"
RUN_URL="${RUN_URL:-}"
CREATE="${CREATE:-true}"
marker='<!-- uniformadmin-preview -->'
run_link="${RUN_URL:+ ([workflow run]($RUN_URL))}"

case "$STATE" in
  building) status="⏳ Building the image$run_link" ;;
  rolling-out) status="⏳ Image built, ArgoCD is rolling it out (it checks for new commits every few minutes)" ;;
  live) status="✅ Live, runs this commit" ;;
  failed) status="❌ Rollout failed, see the commit status \`preview\`" ;;
  build-failed) status="❌ The image could not be built$run_link" ;;
  stopped) status="⏹️ Stopped: the label \`preview\` was removed. Add it again to start a new instance." ;;
  removed) status="🗑️ Removed: the PR was closed." ;;
  *)
    echo "::error::Unknown preview state '$STATE'" >&2
    exit 1
    ;;
esac

case "$STATE" in
  stopped | removed) url_cell="~~$URL~~" ;;
  *) url_cell="$URL" ;;
esac

body=$(cat <<EOF
$marker
### PR preview

| | |
|---|---|
| URL | $url_cell |
| Commit | ${SHA:+\`${SHA::8}\`} |
| State | $status |

Reachable on the tailnet only. The database holds seed data only and is reset on every new commit and every pod restart.
Stop the preview by removing the label \`preview\`; closing the PR removes it as well.
EOF
)

id=$(gh api --paginate "repos/$REPO/issues/$PR/comments" \
  --jq ".[] | select(.user.login == \"github-actions[bot]\" and (.body | startswith(\"$marker\"))) | .id" | tail -n 1)

if [[ -n "$id" ]]; then
  gh api -X PATCH "repos/$REPO/issues/comments/$id" -f body="$body" --silent
  echo "Updated preview comment $id: $STATE"
elif [[ "$CREATE" == true ]]; then
  gh api "repos/$REPO/issues/$PR/comments" -f body="$body" --silent
  echo "Created preview comment: $STATE"
else
  echo "No preview comment on PR #$PR, nothing to update."
fi
