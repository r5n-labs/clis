#!/bin/sh
# Writes the packed parser of every grammar, from the parsers of this directory, into <directory>.
#
#   sh pkg/argus/native/tables/generate.sh <directory>
#
# Needs clang. regenerate.sh --write puts the result into native/packed/; verify.sh compares.
set -eu

tables=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
native=$(dirname -- "$tables")
[ $# -eq 1 ] || { echo "usage: generate.sh <directory>" >&2; exit 2; }
mkdir -p "$1"
out=$(CDPATH= cd -- "$1" && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/argus-pack.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

while read -r name directory; do
    states=$(awk -v parser="$directory/src/parser.c" '$3 == parser && $2 != "-" { print $2 }' "$native/GENERATED")
    clang -std=c11 -O1 -I "$native/include" -I "$native/tree-sitter/lib/include" -I "$native/tree-sitter-typescript/typescript/src" \
        -DPARSER="\"$native/$directory/src/parser.c\"" -DGRAMMAR="$name" -DDIRECTORY="\"$directory\"" \
        -DDENSE_STATES="${states:-0}" "$tables/pack.c" "$native/$directory/src/scanner.c" -o "$scratch/pack"
    "$scratch/pack" > "$out/$name.c"
done < "$tables/GRAMMARS"
