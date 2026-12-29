#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

work=$scratch/work
echo released | place "$work/README.md"
commit_all "$work" "chore(release): tool@1.0.0"
commit=$(git -C "$work" rev-parse HEAD)
tree=$(git -C "$work" rev-parse 'HEAD^{tree}')
other=0123456789abcdef0123456789abcdef01234567

# ran <event> <status> <conclusion> <commit> <tree>: a run as the API of GitHub describes it.
ran() {
  jq -n --arg event "$1" --arg status "$2" --arg conclusion "$3" --arg commit "$4" --arg tree "$5" \
    '{ event: $event, status: $status, conclusion: (if $conclusion == "" then null else $conclusion end), head_sha: $commit, head_commit: { tree_id: $tree }, html_url: "https://ci/\($event)" }'
}
# answers <run>...: the runs that gh reports from now on, and again after the next pause.
answers() {
  printf '%s\n' "$@" | jq -s '{ workflow_runs: . }' > "$scratch/runs"
  cp "$scratch/runs" "$scratch/later"
}
later() {
  printf '%s\n' "$@" | jq -s '{ workflow_runs: . }' > "$scratch/later"
}
wait_for_ci() {
  : > "$scratch/calls"
  run env PATH="$bin:$PATH" GITHUB_REPOSITORY=owner/repo CI_PASSED_MINUTES=2 sh -c 'cd "$1" && exec sh "$2" "$3"' sh "$work" "$repository/scripts/ci-passed.sh" "$commit"
}
printf '#!/bin/sh\necho "$*" >> "%s"\ncat "%s"\n' "$scratch/calls" "$scratch/runs" | place "$bin/gh" 755
printf '#!/bin/sh\ncp "%s" "%s"\n' "$scratch/later" "$scratch/runs" | place "$bin/sleep" 755

it "passes at once when CI has passed for the same files on the release branch"
answers "$(ran push in_progress "" "$commit" "$tree")" "$(ran workflow_dispatch completed success "$other" "$tree")"
wait_for_ci
same "the answer" "$status $said $told" "0 CI passed for the tree $tree: https://ci/workflow_dispatch "
same "the request" "$(cat "$scratch/calls")" "api repos/owner/repo/actions/workflows/ci.yml/runs?per_page=100"

it "waits for a run that has not ended, and for one that has not begun"
for now in "$(ran push in_progress "" "$commit" "$tree")" "$(ran workflow_dispatch completed failure "$other" "$tree")" ""; do
  answers $now
  later "$(ran push completed success "$commit" "$tree")"
  wait_for_ci
  same "after [$now]" "$status" 0
  has "after [$now]" "$said" "CI passed for the tree $tree: https://ci/push"
done

it "fails when every run for these files has ended without success, the one of the commit too"
for conclusion in failure cancelled; do
  answers "$(ran push completed "$conclusion" "$commit" "$tree")" "$(ran workflow_dispatch completed failure "$other" "$tree")"
  wait_for_ci
  same "$conclusion" "$status" 1
  has "$conclusion" "$said" "::error title=CI has not passed::$conclusion https://ci/push, failure https://ci/workflow_dispatch. Re-run its failed jobs"
done

it "does not count other files, nor a run for a pull request"
for run in "$(ran push completed success "$other" "$other")" "$(ran pull_request completed success "$commit" "$tree")"; do
  answers "$run"
  wait_for_ci
  same "[$run]" "$status" 1
  has "[$run]" "$said" "no run of CI for the tree $tree, after 2 minutes of waiting"
  same "how often it asked" "$(wc -l < "$scratch/calls" | tr -d ' ')" 4
done

it "asks again when GitHub does not answer"
answers
later "$(ran push completed success "$commit" "$tree")"
printf '#!/bin/sh\n[ -s "%s" ] || { echo down > "%s"; echo "HTTP 502" >&2; exit 1; }\ncat "%s"\n' "$scratch/down" "$scratch/down" "$scratch/runs" | place "$bin/gh" 755
wait_for_ci
same "the answer" "$status" 0

finish
