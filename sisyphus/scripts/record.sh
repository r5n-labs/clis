#!/bin/sh
# Records what the TypeScript sisyphus gives the tests of this package.
#
#   sh sisyphus/scripts/record.sh <checkout> [arguments of scripts/test.sh]
#
# <checkout> is a checkout of this repository that still has packages/sisyphus and its installed
# dependencies. Every test that has a recording runs the TypeScript code beside the Blood binary,
# asserts that both agree, and writes what TypeScript gave to fixtures/typescript.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
[ $# -gt 0 ] || { echo "usage: record.sh <checkout> [arguments of scripts/test.sh]" >&2; exit 2; }
checkout=$(CDPATH= cd -- "$1" && pwd)
shift
cli="$checkout/packages/sisyphus/src/cli.ts"
[ -f "$cli" ] || { echo "$checkout has no packages/sisyphus" >&2; exit 1; }

mkdir -p "$here/.build"
SIS_REFERENCE="$here/.build/reference"
cat > "$SIS_REFERENCE" <<EOF
#!/bin/sh
if [ "\$1" = sis ]; then
    shift
    exec bun --no-env-file --config=/dev/null "$cli" "\$@"
fi
exec bun --no-env-file --config=/dev/null "$here/scripts/reference.ts" "$checkout" "\$@"
EOF
chmod 755 "$SIS_REFERENCE"
export SIS_REFERENCE
exec sh "$here/scripts/test.sh" "$@"
