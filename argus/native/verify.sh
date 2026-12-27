#!/bin/sh
# Checks that the vendored C sources are exactly the files that SHA256SUMS lists.
set -eu

cd "$(dirname -- "$0")"
listed=$(cut -c 67- SHA256SUMS | sort)
present=$(find musl patches tree-sitter tree-sitter-blood tree-sitter-gdscript tree-sitter-godot-resource tree-sitter-typescript -type f | sort)
if [ "$listed" != "$present" ]; then
    echo "SHA256SUMS and argus/native name different files" >&2
    exit 1
fi
if command -v sha256sum > /dev/null; then
    sha256sum --check --quiet SHA256SUMS
else
    shasum -a 256 --check --quiet SHA256SUMS
fi
echo "$(printf '%s\n' "$listed" | wc -l | tr -d ' ') files match SHA256SUMS"
