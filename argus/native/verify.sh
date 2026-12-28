#!/bin/sh
# Checks that the vendored C sources are exactly the files that SHA256SUMS lists, and that the parsers
# with sparse tables are the ones that tree-sitter generated, whose digests GENERATED lists.
set -eu

cd "$(dirname -- "$0")"
if command -v sha256sum > /dev/null; then sha256=sha256sum; else sha256='shasum -a 256'; fi

listed=$(cut -c 67- SHA256SUMS | sort)
present=$(find musl patches tree-sitter tree-sitter-blood tree-sitter-gdscript tree-sitter-godot-resource tree-sitter-typescript -type f | sort)
if [ "$listed" != "$present" ]; then
    echo "SHA256SUMS and argus/native name different files" >&2
    exit 1
fi
$sha256 --check --quiet SHA256SUMS
echo "$(printf '%s\n' "$listed" | wc -l | tr -d ' ') files match SHA256SUMS"

scratch=$(mktemp -d "${TMPDIR:-/tmp}/argus-tables.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM
while read -r digest states parser; do
    awk -v dense="$states" -f sparse-tables.awk "$parser" > "$scratch/generated.c"
    awk -v dense=2 -f sparse-tables.awk "$scratch/generated.c" > "$scratch/sparse.c"
    if [ "$($sha256 < "$scratch/generated.c" | cut -c 1-64)" != "$digest" ] || ! cmp -s "$scratch/sparse.c" "$parser"; then
        echo "$parser does not give back the parser that tree-sitter generated" >&2
        exit 1
    fi
done < GENERATED
echo "$(wc -l < GENERATED | tr -d ' ') parsers give back what tree-sitter generated"
