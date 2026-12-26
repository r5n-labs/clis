#!/bin/sh
# Compares the <wctype.h> of native/include with the functions of web-tree-sitter's WebAssembly
# runtime for every code point, and checks which header each C source of package.blood includes.
#
#   sh argus/scripts/character-classes.sh <checkout>
#
# <checkout> is a checkout of a commit that still has packages/argus, such as the tag
# @r5n/argus@0.7.5, with its dependencies installed. With Zig installed, the headers are also
# checked against those of glibc, which Zig brings along.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
[ $# -eq 1 ] || { echo "usage: character-classes.sh <checkout>" >&2; exit 2; }
checkout=$(CDPATH= cd -- "$1" && pwd)
[ -f "$checkout/packages/argus/src/cli.ts" ] || { echo "$checkout has no packages/argus" >&2; exit 1; }
own=native/include/wctype.h
users="native/tree-sitter/lib/src/lib.c
native/tree-sitter-typescript/typescript/src/scanner.c
native/tree-sitter-typescript/tsx/src/scanner.c
native/tree-sitter-godot-resource/src/scanner.c"

cd "$here"
mkdir -p .build
sources=$(sed -n 's/^ *"\(native\/.*\.c\)",$/\1/p' package.blood)
includes=$(sed -n '/include_dirs/,/]/s/^ *"\(native\/.*\)",$/-I\1/p' package.blood)

# The sources that get a <wctype.h> from the compiler "$@": all must get the one of argus.
check_headers() {
    label=$1
    shift
    found=$(for source in $sources; do
        # shellcheck disable=SC2086
        for header in $("$@" -M $includes "$source" | tr -s ' \\' '\n\n' | grep '/wctype\.h$' || true); do
            echo "$source $header"
        done
    done)
    wanted=$(for source in $users; do echo "$source $own"; done)
    if [ "$found" != "$wanted" ]; then
        printf '%s: wrong <wctype.h>, found\n%s\nwanted\n%s\n' "$label" "$found" "$wanted" >&2
        exit 1
    fi
    echo "$label: $(echo "$users" | wc -l | tr -d ' ') of $(echo "$sources" | wc -l | tr -d ' ') sources include <wctype.h>, all from native/include"
}

check_headers "$(uname -sm)" clang
if command -v zig > /dev/null; then
    for machine in x86_64 aarch64; do
        check_headers "glibc $machine" zig cc -target "$machine-linux-gnu"
    done
else
    echo "Zig is not installed: the headers of glibc are not checked" >&2
fi

clang -O3 -Inative/include -o .build/character-classes scripts/character-classes.c
.build/character-classes > .build/character-classes.native
bun --no-env-file --config=/dev/null scripts/reference.ts "$checkout" syntax-classes > .build/character-classes.wasm
echo >> .build/character-classes.wasm
diff .build/character-classes.native .build/character-classes.wasm
echo "Every code point has the classes of web-tree-sitter, in $(tr ' ' '\n' < .build/character-classes.native | grep -c -) ranges"
