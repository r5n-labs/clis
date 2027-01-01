#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

work=$scratch/work
# release <package>...: a release commit that holds these packages; prints its hash.
release() {
  printf '%s\n' "$@" | jq -R . | jq -s '{ currentRelease: { packages: (map({ (.): { newVersion: "1.0.0" } }) | add) } }' | place "$work/.sisyphus/config.json"
  commit_all "$work" "chore(release): $*"
  git -C "$work" rev-parse HEAD
}
# branch <name>: a commit on a release branch that is not on main; prints its hash.
branch() {
  git -C "$work" checkout -q -b "$1"
  echo "$1" > "$work/$1.txt"
  commit_all "$work" "$1"
  sha=$(git -C "$work" rev-parse HEAD)
  git -C "$work" checkout -q main
  echo "$sha"
}
# waits <id> <event> <commit>...: the runs that gh lists as waiting; each still waits when asked for alone.
waits() {
  rm -rf "$scratch/runs" "$scratch/pulls"
  mkdir "$scratch/runs" "$scratch/pulls"
  list=
  while [ $# -gt 0 ]; do
    echo waiting > "$scratch/runs/$1"
    list="$list $(jq -nc --argjson id "$1" --arg event "$2" --arg commit "$3" '{ id: $id, event: $event, head_sha: $commit }')"
    shift 3
  done
  printf '%s\n' $list | jq -s '{ workflow_runs: . }' > "$scratch/list"
}
# pulls <commit> <json>: the pull requests that gh lists for a commit.
pulls() {
  printf '%s\n' "$2" > "$scratch/pulls/$1"
}
cancel_for() {
  : > "$scratch/cancelled"
  printf '%s\n' "${RELEASE_WORKFLOW:-release.yml}" > "$scratch/workflow"
  if [ -n "${RELEASE_WORKFLOW:-}" ]; then
    run env PATH="$bin:$PATH" GITHUB_REPOSITORY=owner/repo RELEASE_WORKFLOW="$RELEASE_WORKFLOW" sh -c 'cd "$1" && exec sh "$2" "$3"' sh "$work" "$repository/scripts/cancel-waiting-releases.sh" "$1"
  else
    run env PATH="$bin:$PATH" GITHUB_REPOSITORY=owner/repo sh -c 'cd "$1" && exec sh "$2" "$3"' sh "$work" "$repository/scripts/cancel-waiting-releases.sh" "$1"
  fi
  cancelled=$(tr '\n' ' ' < "$scratch/cancelled")
}
place "$bin/gh" 755 <<STUB
#!/bin/sh
case "\$*" in
  "api repos/owner/repo/actions/workflows/\$(cat "$scratch/workflow")/runs?status=waiting&per_page=100") cat "$scratch/list" ;;
  "api repos/owner/repo/commits/"*"/pulls")
    path=\${2##*/commits/}
    cat "$scratch/pulls/\${path%/pulls}" ;;
  "api repos/owner/repo/actions/runs/"*" --jq .status") run=\${2##*/}; cat "$scratch/runs/\$run" ;;
  "api --method POST repos/owner/repo/actions/runs/"*"/cancel") run=\${4%/cancel}; echo "\${run##*/}" >> "$scratch/cancelled" ;;
  *) echo "unexpected: gh \$*" >&2; exit 1 ;;
esac
STUB

first=$(release alpha beta)
head=$(branch release-branch)
second=$(release alpha)
head2=$(branch release-branch-2)
third=$(release alpha beta gamma)

it "cancels every waiting release whose packages the newer one holds, and never its own run"
waits 11 push "$first" 12 push "$second" 13 push "$third"
cancel_for "$third"
same "the answer" "$status $cancelled$told" "0 11 12 "
has "the report" "$said" "Cancelled run 11 of $first, which the release of $third replaces"

it "keeps a release that holds a package which the newer one lacks, because nothing else would publish it"
waits 11 push "$first"
cancel_for "$second"
same "the answer" "$status $cancelled" "0 "
has "the report" "$said" "::warning title=A release still waits::Run 11 keeps waiting: only its release holds beta"

it "leaves a release alone that was approved after the list was read"
waits 11 push "$first"
echo in_progress > "$scratch/runs/11"
cancel_for "$third"
same "the answer" "$status $cancelled" "0 "
has "the report" "$said" "Run 11 no longer waits (in_progress) and is left alone"

it "never cancels a newer release when the run of an older one comes late"
waits 13 push "$third"
cancel_for "$first"
same "the answer" "$status $cancelled" "0 "
has "the report" "$said" "Run 13 is not older than $first and keeps waiting"

it "reads the workflow file name from RELEASE_WORKFLOW"
waits 31 push "$first"
RELEASE_WORKFLOW=sis-release.yml
cancel_for "$third"
unset RELEASE_WORKFLOW
same "the answer" "$status $cancelled" "0 31 "
has "the report" "$said" "Cancelled run 31 of $first, which the release of $third replaces"

it "resolves a pull request run to the commit its merged pull request produced"
waits 21 pull_request "$head"
pulls "$head" "$(jq -nc --arg other other --arg head "$head" --arg first "$first" --arg merge "$second" '[{ head: { sha: $other }, merge_commit_sha: $first, merged_at: "2027-01-01T00:00:00Z" }, { head: { sha: $head }, merge_commit_sha: $merge, merged_at: "2027-01-01T00:00:00Z" }]')"
cancel_for "$third"
same "the answer" "$status $cancelled$told" "0 21 "
has "the report" "$said" "Cancelled run 21 of $second, which the release of $third replaces"

it "leaves a pull request run alone when no merged pull request matches its head"
waits 22 pull_request "$head2"
pulls "$head2" "$(jq -nc --arg head "$head2" --arg merge "$third" '[{ head: { sha: $head }, merge_commit_sha: $merge, merged_at: null }]')"
cancel_for "$third"
same "the answer" "$status $cancelled" "0 "
has "the report" "$said" "Run 22 has no merged pull request for $head2 and is left alone"

it "ends well when nothing waits, and fails when GitHub does not answer"
waits
cancel_for "$third"
same "nothing waits" "$status $cancelled$said" "0 No release waits for its approval"
echo 'not JSON' > "$scratch/list"
cancel_for "$third"
[ "$status" -ne 0 ] || wrong "it passed without a list of runs"

finish
