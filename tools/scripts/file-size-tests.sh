#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

check=$repository/tools/scripts/file-size.sh
project=$scratch/project
in_project() { (cd "$project" && exec "$@"); }
lines() { awk -v count="$1" 'BEGIN { for (i = 1; i <= count; i++) print "line " i }'; }
reset_project() {
  rm -rf "$scratch/project"
  mkdir "$project"
  echo readme > "$project/README.md"
  commit_all "$project"
}

it "names every oversized file by its unquoted path, line count and limit"
reset_project
lines 1001 | place "$project/src/zażółć gęślą.blood"
lines 1200 | place "$project/scripts/long.sh"
lines 1000 | place "$project/src/at_limit.blood"
commit_all "$project"
run in_project sh "$check"
same "exit code" "$status" 1
has "the Blood file" "$told" "src/zażółć gęślą.blood: 1001 lines, over the 1000-line limit"
has "the script" "$told" "scripts/long.sh: 1200 lines, over the 1000-line limit"
has "summary" "$told" "2 of 3 tracked source files exceed 1000 lines; split them along module seams."
lacks "a file at the limit" "$told" at_limit

it "counts lines as an editor shows them"
reset_project
{ lines 1000; printf 'unterminated'; } | place "$project/a.blood"
commit_all "$project"
run in_project sh "$check"
has "a last line without a break" "$told" "a.blood: 1001 lines"
{ lines 999; printf 'unterminated'; } | place "$project/a.blood"
run in_project sh "$check"
same "exit code at the limit" "$status" 0

it "counts a file that is staged but not yet committed"
reset_project
lines 1001 | place "$project/staged.blood"
git -C "$project" add staged.blood
run in_project sh "$check"
same "exit code" "$status" 1

it "looks at the whole repository from any of its directories"
mkdir "$project/below"
run sh -c 'cd "$1" && exec sh "$2"' sh "$project/below" "$check"
has "the file above" "$told" "staged.blood: 1001 lines"

it "passes over untracked, ignored, generated, deleted and other files"
reset_project
echo 'ignored.blood' > "$project/.gitignore"
echo 'tables.blood linguist-generated' > "$project/.gitattributes"
for path in tables.blood notes.md deleted.blood; do lines 1001 | place "$project/$path"; done
echo short > "$project/short.js"
commit_all "$project"
rm "$project/deleted.blood"
for path in ignored.blood untracked.blood; do lines 1001 | place "$project/$path"; done
git -C "$project" rm -q --cached ignored.blood 2>/dev/null || :
run in_project sh "$check"
same "answer" "$status $said" "0 Checked 1 tracked source files; none exceeds 1000 lines."

it "fails outside a git repository with the words of git"
run sh -c 'cd "$1" && exec sh "$2"' sh "$scratch/tmp" "$check"
same "exit code" "$status" 1
has "git's error" "$told" "not a git repository"

it "passes on this repository"
run sh -c 'cd "$1" && exec sh "$2"' sh "$repository" "$check"
same "exit code with [$told]" "$status" 0

finish
