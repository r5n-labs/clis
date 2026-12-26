#!/bin/sh
# Records what the TypeScript Argus gives the tests of this package.
#
#   sh argus/scripts/record.sh <checkout> [arguments of scripts/test.sh]
#
# <checkout> is a checkout of a commit that still has packages/argus, such as the tag
# @r5n/argus@0.7.6, with its dependencies installed. Every test that has a recording asks the
# TypeScript code, asserts that Blood agrees, and writes what TypeScript gave to fixtures/typescript.
# The queries run with a temporary directory as their home, call no model and reach no network.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
[ $# -gt 0 ] || { echo "usage: record.sh <checkout> [arguments of scripts/test.sh]" >&2; exit 2; }
checkout=$(CDPATH= cd -- "$1" && pwd)
shift
[ -f "$checkout/packages/argus/src/cli.ts" ] || { echo "$checkout has no packages/argus" >&2; exit 1; }

mkdir -p "$here/.build"
ARGUS_REFERENCE="$here/.build/reference"
cat > "$ARGUS_REFERENCE" <<END
#!/bin/sh
exec bun --no-env-file --config=/dev/null "$here/scripts/reference.ts" "$checkout" "\$@"
END
chmod 755 "$ARGUS_REFERENCE"
export ARGUS_REFERENCE
exec sh "$here/scripts/test.sh" "$@"
