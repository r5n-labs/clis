#!/bin/sh
# Checks that native/packed/ is what generate.sh writes from the vendored parsers, and that each of its
# files gives the tables of its parser. Needs clang.
set -eu

tables=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
native=$(dirname -- "$tables")
scratch=$(mktemp -d "${TMPDIR:-/tmp}/argus-check.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

compile() {
    clang -std=c11 -O1 -I "$native/include" -I "$native/tree-sitter/lib/include" \
        -I "$native/tree-sitter-typescript/typescript/src" "$@"
}

sh "$tables/generate.sh" "$scratch/packed"
if ! diff -rq "$scratch/packed" "$native/packed" >&2; then
    echo "pkg/argus/native/packed is not what generate.sh writes from the parsers" >&2
    exit 1
fi

checked=0
while read -r name directory; do
    states=$(awk -v parser="$directory/src/parser.c" '$3 == parser && $2 != "-" { print $2 }' "$native/GENERATED")
    compile -c "-Dtree_sitter_$name=argus_vendored" -DPARSER="\"$native/$directory/src/parser.c\"" \
        -DGRAMMAR="$name" -DDENSE_STATES="${states:-0}" "$tables/check.c" -o "$scratch/vendored.o"
    compile "$scratch/vendored.o" "$native/packed/$name.c" "$tables/unpack.c" "$native/$directory/src/scanner.c" \
        -o "$scratch/check"
    "$scratch/check"
    checked=$((checked + 1))
done < "$tables/GRAMMARS"
echo "$checked packed parsers give the tables of the vendored ones"
