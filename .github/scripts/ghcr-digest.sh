#!/usr/bin/env bash
# Prints the manifest digest of <repository>:<tag> on GHCR, or nothing if the tag does not exist.
# Any answer other than 200/404 fails, so a registry error can never be mistaken for "does not exist".
#   GITHUB_TOKEN=... ghcr-digest.sh tn02103/uniform-administration 2.8.2-beta.1
set -euo pipefail

repository="$1"
tag="$2"
: "${GITHUB_TOKEN:?GITHUB_TOKEN is required}"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

token=$(curl -fsS -u "token:$GITHUB_TOKEN" "https://ghcr.io/token?scope=repository:$repository:pull" | jq -r .token)
code=$(curl -sS -I -o "$tmp/headers" -w '%{http_code}' \
  -H "Authorization: Bearer $token" \
  -H "Accept: application/vnd.oci.image.manifest.v1+json, application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.docker.distribution.manifest.list.v2+json" \
  "https://ghcr.io/v2/$repository/manifests/$tag")
case "$code" in
  200)
    digest=$(grep -i '^docker-content-digest:' "$tmp/headers" | awk '{print $2}' | tr -d '\r')
    if [[ -z "$digest" ]]; then
      echo "::error::GHCR returned no digest for $repository:$tag" >&2
      exit 1
    fi
    echo "$digest"
    ;;
  404) ;;
  *)
    echo "::error::Unexpected HTTP $code from GHCR for $repository:$tag" >&2
    cat "$tmp/headers" >&2
    exit 1
    ;;
esac
