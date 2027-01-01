#!/bin/sh
# Cancels the release runs that wait for their approval when the release of a commit replaces them.
#
#   sh scripts/cancel-waiting-releases.sh [<commit>]
#
# Without a commit it uses RELEASE_COMMIT, then GITHUB_SHA, as the generated workflow runs it.
#
# Only a run with the status `waiting` is cancelled: one that publishes must end, or some of its versions stay
# unpublished. A release that holds a package which the newer one does not hold keeps waiting, since nothing
# else would publish that package. Needs git with the full history, gh with GH_TOKEN, jq and GITHUB_REPOSITORY.
# RELEASE_WORKFLOW names the release workflow file, `release.yml` by default.
set -eu

[ $# -le 1 ] || { echo "usage: sh scripts/cancel-waiting-releases.sh <commit>" >&2; exit 2; }
target=${1:-${RELEASE_COMMIT:-${GITHUB_SHA:-}}}
[ -n "$target" ] || { echo "usage: sh scripts/cancel-waiting-releases.sh <commit>" >&2; exit 2; }
commit=$(git rev-parse --verify "$target^{commit}")
repo=repos/$GITHUB_REPOSITORY
runs=$repo/actions
workflow=${RELEASE_WORKFLOW:-release.yml}

# released <commit>: the packages of its release, as a JSON list.
released() {
  config=$(git show "$1:.sisyphus/config.json")
  printf '%s\n' "$config" | jq -ce '.currentRelease.packages | keys'
}

newest=$(released "$commit")
answer=$(gh api "$runs/workflows/$workflow/runs?status=waiting&per_page=100")
waiting=$(printf '%s\n' "$answer" | jq -r '.workflow_runs[] | "\(.id) \(.event) \(.head_sha)"')
[ -n "$waiting" ] || { echo "No release waits for its approval"; exit 0; }

printf '%s\n' "$waiting" | while read -r run event sha; do
  # GitHub names the head of the pull request for such a run, and after a squash merge the base branch lacks it.
  if [ "$event" = pull_request ]; then
    prs=$(gh api "$repo/commits/$sha/pulls")
    merged=$(printf '%s\n' "$prs" | jq -r --arg sha "$sha" '[.[] | select(.head.sha == $sha and .merged_at != null)][0].merge_commit_sha // empty')
    if [ -z "$merged" ]; then
      echo "Run $run has no merged pull request for $sha and is left alone"
      continue
    fi
    sha=$merged
  fi
  [ "$sha" != "$commit" ] || continue
  if ! git merge-base --is-ancestor "$sha" "$commit"; then
    echo "Run $run is not older than $commit and keeps waiting"
    continue
  fi
  older=$(released "$sha")
  missing=$(jq -nr --argjson older "$older" --argjson newest "$newest" '$older - $newest | join(", ")')
  if [ -n "$missing" ]; then
    echo "::warning title=A release still waits::Run $run keeps waiting: only its release holds $missing"
    continue
  fi
  # Somebody may have approved it since the list was read.
  status=$(gh api "$runs/runs/$run" --jq .status)
  if [ "$status" != waiting ]; then
    echo "Run $run no longer waits ($status) and is left alone"
    continue
  fi
  gh api --method POST "$runs/runs/$run/cancel" > /dev/null
  echo "::notice title=Release replaced::Cancelled run $run of $sha, which the release of $commit replaces"
done
