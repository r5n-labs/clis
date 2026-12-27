#!/bin/sh
# Records what the TypeScript Ariadne gives the tests of this package.
#
#   sh ariadne/scripts/record.sh <checkout> [arguments of scripts/test.sh]
#
# <checkout> is a checkout of a commit that still has packages/ariadne, such as the tag of 0.18, and its installed
# dependencies. Every test that has a recording asks the TypeScript code, asserts that Blood agrees,
# and writes what TypeScript gave to fixtures/typescript. The queries run with a temporary directory
# as their home, start no agent and reach no network.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
[ $# -gt 0 ] || { echo "usage: record.sh <checkout> [arguments of scripts/test.sh]" >&2; exit 2; }
checkout=$(CDPATH= cd -- "$1" && pwd)
shift
[ -f "$checkout/packages/ariadne/src/cli.ts" ] || { echo "$checkout has no packages/ariadne" >&2; exit 1; }

# The guard around the home reads the paths of these sources, so it is tested with them first.
ARIADNE_CHECKOUT=$checkout bun test "$here/scripts/own-home.test.ts" >&2

mkdir -p "$here/.build"
ARIADNE_REFERENCE="$here/.build/reference"
cat > "$ARIADNE_REFERENCE" <<END
#!/bin/sh
exec bun --no-env-file --config=/dev/null --preload "$here/scripts/fence-preload.ts" "$here/scripts/reference.ts" "$checkout" "\$@"
END
chmod 755 "$ARIADNE_REFERENCE"
export ARIADNE_REFERENCE
exec sh "$here/scripts/test.sh" "$@"
