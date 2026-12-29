#!/bin/sh
# Waits until CI has passed for the files of a commit. The release relies on it and repeats none of its tests.
#
#   sh scripts/ci-passed.sh <commit>
#
# A run counts when it ran on a commit with the same tree: the head of the release pull request, which its
# squash merge puts on develop unchanged, or the commit itself. A run for a pull request does not count, since
# GitHub takes the workflow of such a run from a merge with the base. Needs git, gh with GH_TOKEN, jq and
# GITHUB_REPOSITORY; CI_PASSED_MINUTES sets how long it waits.
set -eu

[ $# -eq 1 ] || { echo "usage: sh scripts/ci-passed.sh <commit>" >&2; exit 2; }
commit=$(git rev-parse --verify "$1^{commit}")
tree=$(git rev-parse --verify "$commit^{tree}")
polls=$((${CI_PASSED_MINUTES:-90} * 2))
found="no run of CI for the tree $tree"

while [ "$polls" -gt 0 ]; do
  if answer=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?per_page=100") && runs=$(
    printf '%s\n' "$answer" | jq -c --arg tree "$tree" '
      [.workflow_runs[] | select(.head_commit.tree_id == $tree and (.event == "push" or .event == "workflow_dispatch"))
        | { commit: .head_sha, status, conclusion, url: .html_url }]'
  ); then
    passed=$(printf '%s\n' "$runs" | jq -r 'map(select(.status == "completed" and .conclusion == "success"))[0].url // empty')
    if [ -n "$passed" ]; then
      echo "CI passed for the tree $tree: $passed"
      exit 0
    fi
    now=$(printf '%s\n' "$runs" | jq -r 'map("\(.conclusion // .status) \(.url)") | join(", ")')
    if [ -n "$now" ] && [ "$now" != "$found" ]; then
      found=$now
      echo "$found"
    fi
    # The commit's own run may still be on its way when the one of the pull request has failed.
    if printf '%s\n' "$runs" | jq -e --arg commit "$commit" 'all(.status == "completed") and any(.commit == $commit)' > /dev/null; then
      echo "::error title=CI has not passed::$found. Re-run its failed jobs, then the failed jobs of this run"
      exit 1
    fi
  fi
  polls=$((polls - 1))
  [ "$polls" -eq 0 ] || sleep 30
done
echo "::error title=CI has not passed::$found, after ${CI_PASSED_MINUTES:-90} minutes of waiting"
exit 1
