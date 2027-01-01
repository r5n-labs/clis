#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

work=$scratch/work
# release <package>...: a release commit that holds these packages; prints its hash.
release() {
  printf '%s\n' "$@" | jq -R . | jq -s '{ currentRelease: { packages: (map({ (.): { newVersion: "1.0.0" } }) | add) } }' | place "$work/.sisyphus/config.json"
  commit_all "$work" "chore(release): $*"
  git -C "$work" rev-parse HEAD
}
# waits <id> <commit>...: the runs that gh lists as waiting; each still waits when it is asked for alone.
waits() {
  rm -rf "$scratch/runs"
  mkdir "$scratch/runs"
  list=
  while [ $# -gt 0 ]; do
    echo waiting > "$scratch/runs/$1"
    list="$list $(jq -nc --argjson id "$1" --arg commit "$2" '{ id: $id, head_sha: $commit }')"
    shift 2
  done
  printf '%s\n' $list | jq -s '{ workflow_runs: . }' > "$scratch/list"
}
cancel_for() {
  : > "$scratch/cancelled"
  run env PATH="$bin:$PATH" GITHUB_REPOSITORY=owner/repo sh -c 'cd "$1" && exec sh "$2" "$3"' sh "$work" "$repository/scripts/cancel-waiting-releases.sh" "$1"
  cancelled=$(tr '\n' ' ' < "$scratch/cancelled")
}
place "$bin/gh" 755 <<STUB
#!/bin/sh
case "\$*" in
  "api repos/owner/repo/actions/workflows/release.yml/runs?status=waiting&per_page=100") cat "$scratch/list" ;;
  "api repos/owner/repo/actions/runs/"*" --jq .status") run=\${2##*/}; cat "$scratch/runs/\$run" ;;
  "api --method POST repos/owner/repo/actions/runs/"*"/cancel") run=\${4%/cancel}; echo "\${run##*/}" >> "$scratch/cancelled" ;;
  *) echo "unexpected: gh \$*" >&2; exit 1 ;;
esac
STUB

first=$(release alpha beta)
second=$(release alpha)
third=$(release alpha beta gamma)

it "cancels every waiting release whose packages the newer one holds, and never its own run"
waits 11 "$first" 12 "$second" 13 "$third"
cancel_for "$third"
same "the answer" "$status $cancelled$told" "0 11 12 "
has "the report" "$said" "Cancelled run 11 of $first, which the release of $third replaces"

it "keeps a release that holds a package which the newer one lacks, because nothing else would publish it"
waits 11 "$first"
cancel_for "$second"
same "the answer" "$status $cancelled" "0 "
has "the report" "$said" "::warning title=A release still waits::Run 11 keeps waiting: only its release holds beta"

it "leaves a release alone that was approved after the list was read"
waits 11 "$first"
echo in_progress > "$scratch/runs/11"
cancel_for "$third"
same "the answer" "$status $cancelled" "0 "
has "the report" "$said" "Run 11 no longer waits (in_progress) and is left alone"

it "never cancels a newer release when the run of an older one comes late"
waits 13 "$third"
cancel_for "$first"
same "the answer" "$status $cancelled" "0 "
has "the report" "$said" "Run 13 is not older than $first and keeps waiting"

it "ends well when nothing waits, and fails when GitHub does not answer"
waits
cancel_for "$third"
same "nothing waits" "$status $cancelled$said" "0 No release waits for its approval"
echo 'not JSON' > "$scratch/list"
cancel_for "$third"
[ "$status" -ne 0 ] || wrong "it passed without a list of runs"

finish
