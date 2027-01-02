#!/usr/bin/env bash
# Usage: ticket-status.sh [--dry-run] <ticket> [status]
# Shows or sets the status of an issue on the GitHub project board (#4). Setting it adds a missing issue to the board.
set -euo pipefail

DRY_RUN=""
if [[ "${1:-}" == "--dry-run" ]]; then DRY_RUN=1; shift; fi
TICKET="${1:-}"; STATUS="${2:-}"
if [[ ! "$TICKET" =~ ^[0-9]+$ ]]; then
  echo "Usage: ticket-status.sh [--dry-run] <ticket> [status]" >&2
  exit 2
fi

load() {
  gh api graphql -F number="$TICKET" -f query='query($number: Int!) {
  repository(owner: "tn02103", name: "uniformAdministrationApp") { issue(number: $number) {
    projectItems(first: 20) { nodes { id
      project { id number field(name: "Status") { ... on ProjectV2SingleSelectField { id options { id name } } } }
      fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } } } } }' \
  --jq '.data.repository.issue.projectItems.nodes[] | select(.project.number == 4)'
}
DATA="$(load)"
if [[ -z "$DATA" ]]; then
  echo "Issue #${TICKET} is not on the project board."
  [[ -z "$STATUS" || -n "$DRY_RUN" ]] && exit 0
  gh project item-add 4 --owner tn02103 --url "https://github.com/tn02103/uniformAdministrationApp/issues/${TICKET}" > /dev/null
  echo "Added it."
  DATA="$(load)"
fi

node -e '
  const [data, ticket, status, dryRun] = process.argv.slice(1);
  const item = JSON.parse(data);
  const current = item.fieldValueByName?.name ?? "none";
  if (!status) { console.log(`#${ticket}: ${current}`); process.exit(0); }
  const { id: fieldId, options } = item.project.field;
  const option = options.find((o) => o.name.toLowerCase() === status.toLowerCase());
  if (!option) { console.error(`Unknown status. Available: ${options.map((o) => o.name).join(", ")}`); process.exit(1); }
  console.log(`#${ticket}: ${current} -> ${option.name}${dryRun ? " (dry run)" : ""}`);
  if (dryRun || current === option.name) process.exit(0);
  const { status: code } = require("node:child_process").spawnSync("gh", ["project", "item-edit", "--id", item.id,
    "--project-id", item.project.id, "--field-id", fieldId, "--single-select-option-id", option.id],
    { stdio: ["ignore", "ignore", "inherit"] });
  process.exit(code ?? 1);
' "$DATA" "$TICKET" "$STATUS" "$DRY_RUN"
