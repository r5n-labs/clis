#!/bin/sh
# Makes the vendored sources of this directory again from their pinned origins and compares them.
#
#   sh pkg/argus/native/regenerate.sh <empty directory> [--write]
#
# Downloads what README.md lists into <empty directory>, checks each against its
# SHA-256, applies the patches, generates the grammars, makes the tables of the large ones sparse, adds
# the guards of tables/guard.awk, and fails when a file differs from the one in the repository. With
# --write it replaces the repository's files, SHA256SUMS, GENERATED and packed/ instead. Needs macOS
# on arm64 (the pinned tree-sitter CLI), curl, tar, patch, node and clang.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
[ $# -ge 1 ] || { echo "usage: regenerate.sh <empty directory> [--write]" >&2; exit 2; }
mkdir -p "$1"
work=$(CDPATH= cd -- "$1" && pwd)
[ -z "$(ls -A "$work")" ] || { echo "$work is not empty" >&2; exit 2; }
[ "$(uname -sm)" = "Darwin arm64" ] || { echo "The pinned tree-sitter CLI is the one for macOS on arm64" >&2; exit 1; }

RUNTIME=0.27.3
CLI=0.27.0
TYPESCRIPT=f975a621f4e7f532fe322e13c4f79495e0a7b2e7
JAVASCRIPT=0.23.1
GODOT_RESOURCE=302c1895f54bf74d53a08572f7b26a6614209adc
GDSCRIPT=6.1.0
BLOOD=427981f4d5a53da52eaa1f70b75170bd23c2de46
EMSCRIPTEN=09f52557f0d48b65b8c724853ed8f4e8bf80e669

fetch() {
    curl -fsSL --max-time 300 -o "$work/$1" "$2"
    echo "$3  $work/$1" | shasum -a 256 --check --quiet
}

unpack() {
    mkdir -p "$work/$2"
    tar -xzf "$work/$1" -C "$work/$2" --strip-components 1
}

fetch runtime.tar.gz "https://github.com/tree-sitter/tree-sitter/archive/refs/tags/v$RUNTIME.tar.gz" 4aa0c32f52ea3088a26e96caded6c663ff8f10069a0e11011f15f320c0e0e0d7
fetch cli.gz "https://github.com/tree-sitter/tree-sitter/releases/download/v$CLI/tree-sitter-macos-arm64.gz" 70f7573b2b2e5371a5b58cc5227d2ad981fd5374596b9874e770af486060774e
fetch typescript.tar.gz "https://github.com/tree-sitter/tree-sitter-typescript/archive/$TYPESCRIPT.tar.gz" 4de2e82e557810eecb93cb3b31fbb3bd28ba4c91ba9a6c6164bcaa074125b7b5
fetch javascript.tgz "https://registry.npmjs.org/tree-sitter-javascript/-/tree-sitter-javascript-$JAVASCRIPT.tgz" 90e80b25a67517a4daf6ad751557bee21efbda7b7a5a554897933245d1734398
fetch godot-resource.tar.gz "https://github.com/PrestonKnopp/tree-sitter-godot-resource/archive/$GODOT_RESOURCE.tar.gz" ae3d52faab86c400e34d25a55df11b293dfce03a63f5c286df11d03bbd32de0d
fetch gdscript.tgz "https://registry.npmjs.org/tree-sitter-gdscript/-/tree-sitter-gdscript-$GDSCRIPT.tgz" dc6e293c6821c3790412f4c19ba18edda2ef72eacf0df1e6ba222f17c910f13f
for file in LICENSE:b1fe69afe2f6fe0884efc8936dab69bbdf3a319b3828a965ee1304fbd6a60021 \
    editors/tree-sitter/grammar.js:1792cdb1db2dc0afef3741f0bc51abc34cf5a8d346ddc6511780e0123a85e8cd \
    editors/tree-sitter/tree-sitter.json:5b0a26d9658d6caae8764d983de1e23ee4a436672822b48b82a472a742af643b \
    editors/tree-sitter/src/scanner.c:ae50c9e04f2b242f8e51e84c4a003c520b2a2bb9ff4fcb2e7985e4c2c0c3001f; do
    name=${file%:*}
    fetch "blood-$(basename "$name")" "https://raw.githubusercontent.com/anomalyco/blood/$BLOOD/$name" "${file##*:}"
done
fetch alpha.h "https://raw.githubusercontent.com/emscripten-core/emscripten/$EMSCRIPTEN/system/lib/libc/musl/src/ctype/alpha.h" bf14a0a8e2e3722e8d618d00f903be102a0214c4ab30d96dc8d7f3e15c5106e7

gunzip -c "$work/cli.gz" > "$work/tree-sitter"
chmod 755 "$work/tree-sitter"
unpack runtime.tar.gz source/tree-sitter
unpack typescript.tar.gz source/tree-sitter-typescript
unpack javascript.tgz source/node_modules/tree-sitter-javascript
unpack godot-resource.tar.gz source/tree-sitter-godot-resource
unpack gdscript.tgz source/tree-sitter-gdscript
mkdir -p "$work/source/tree-sitter-blood/src"
cp "$work/blood-LICENSE" "$work/source/tree-sitter-blood/LICENSE"
cp "$work/blood-grammar.js" "$work/source/tree-sitter-blood/grammar.js"
cp "$work/blood-tree-sitter.json" "$work/source/tree-sitter-blood/tree-sitter.json"
cp "$work/blood-scanner.c" "$work/source/tree-sitter-blood/src/scanner.c"
for grammar in tree-sitter-typescript tree-sitter-godot-resource tree-sitter-blood; do
    patch -s -p1 -d "$work/source/$grammar" < "$here/patches/$grammar.patch"
done
for grammar in tree-sitter-typescript/typescript tree-sitter-typescript/tsx tree-sitter-godot-resource tree-sitter-blood; do
    (cd "$work/source/$grammar" && XDG_CACHE_HOME="$work/cache" "$work/tree-sitter" generate --abi 15 --js-runtime node)
done
# GENERATED lists each parser as its origin gives it, with the number of its dense states when its
# tables are made sparse. guard.awk then adds what packed/ needs.
for parser in tree-sitter-blood tree-sitter-typescript/typescript tree-sitter-typescript/tsx \
    tree-sitter-gdscript tree-sitter-godot-resource; do
    parser=$parser/src/parser.c
    mv "$work/source/$parser" "$work/generated.c"
    digest=$(shasum -a 256 < "$work/generated.c" | cut -c 1-64)
    case $parser in
        tree-sitter-blood/* | tree-sitter-typescript/*)
            states=$(sed -n 's/^#define LARGE_STATE_COUNT //p' "$work/generated.c")
            awk -v dense=2 -f "$here/sparse-tables.awk" "$work/generated.c" > "$work/changed.c"
            ;;
        *)
            states=-
            cp "$work/generated.c" "$work/changed.c"
            ;;
    esac
    echo "$digest  $states  $parser" >> "$work/source/GENERATED"
    awk -f "$here/tables/guard.awk" "$work/changed.c" > "$work/source/$parser"
done

cp -R "$here/patches" "$work/source/patches"
mkdir -p "$work/source/musl/src/ctype"
cp "$work/alpha.h" "$work/source/musl/src/ctype/alpha.h"
cut -c 67- "$here/SHA256SUMS" > "$work/files"
if [ "${2:-}" = --write ]; then
    while read -r file; do
        mkdir -p "$here/$(dirname "$file")"
        cp "$work/source/$file" "$here/$file"
        chmod 644 "$here/$file"
    done < "$work/files"
    (cd "$here" && while read -r file; do shasum -a 256 "$file"; done < "$work/files") > "$work/SHA256SUMS"
    cp "$work/SHA256SUMS" "$here/SHA256SUMS"
    cp "$work/source/GENERATED" "$here/GENERATED"
    sh "$here/tables/generate.sh" "$here/packed"
fi
(cd "$work/source" && shasum -a 256 --check --quiet "$here/SHA256SUMS")
cmp "$work/source/GENERATED" "$here/GENERATED"
sh "$here/verify.sh"
echo "The pinned origins give the same files"
