#!/bin/sh
# Fails when a tracked source file has more than 1000 lines, and names each one with its line count.
#
#   sh tools/scripts/file-size.sh
#
# It reads the repository around the working directory: Blood, shell and JavaScript files, without those
# that .gitattributes marks as generated.
set -eu

limit=1000

root=$(git rev-parse --show-toplevel) || { echo "file-size.sh: git finds no repository here" >&2; exit 1; }
cd "$root"
listed=$(git ls-files -z -- '*.blood' '*.sh' '*.js' '*.mjs' ':(exclude,attr:linguist-generated)' | tr '\0' '\n') || exit 1

checked=0
oversized=0
while IFS= read -r path; do
  [ -f "$path" ] || continue
  checked=$((checked + 1))
  lines=$(awk 'END { print NR }' < "$path")
  [ "$lines" -gt "$limit" ] || continue
  echo "$path: $lines lines, over the $limit-line limit" >&2
  oversized=$((oversized + 1))
done <<END
$listed
END

if [ "$oversized" -gt 0 ]; then
  echo "$oversized of $checked tracked source files exceed $limit lines; split them along module seams." >&2
  exit 1
fi
echo "Checked $checked tracked source files; none exceeds $limit lines."
