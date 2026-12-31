#!/usr/bin/env bash
# An alert for the backups (Keeper's brief, fix 7): one open GitHub issue, "Backups need attention", with a comment
# for each problem, until it's closed. GitHub emails the repository's owner about it; email from the app itself
# isn't live yet. Never anyone's data or a secret: only what happened and where to look.
#   scripts/backup-alert.sh "<what happened>" "<details>"
set -euo pipefail
title="Backups need attention"
body="**$1**"$'\n\n'"$2"$'\n\n'"(docs/BACKUPS_AND_SECURITY.md)"
n=$(gh issue list --state open --search "in:title \"$title\"" --json number --jq '.[0].number // empty' || true)
if [ -n "$n" ]; then
  gh issue comment "$n" --body "$body"
else
  gh issue create --title "$title" --body "$body"
fi
echo "::error::$1"
