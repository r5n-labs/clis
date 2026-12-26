#!/bin/sh
# Records what the TypeScript Hydra gives the tests of this package.
#
#   sh hydra/scripts/record.sh <checkout> [arguments of scripts/test.sh]
#
# <checkout> is a checkout of a commit that still has packages/hydra, such as the tag
# @r5n/hydra@2.1.4, with its dependencies installed. Every test that has a recording asks the TypeScript code, asserts that Blood agrees,
# and writes what TypeScript gave to fixtures/typescript. The queries run with a temporary directory
# as their home, start no runner and reach no network.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
[ $# -gt 0 ] || { echo "usage: record.sh <checkout> [arguments of scripts/test.sh]" >&2; exit 2; }
checkout=$(CDPATH= cd -- "$1" && pwd)
shift
[ -f "$checkout/packages/hydra/src/cli.ts" ] || { echo "$checkout has no packages/hydra" >&2; exit 1; }

mkdir -p "$here/.build"
HYDRA_REFERENCE="$here/.build/reference"
cat > "$HYDRA_REFERENCE" <<EOF
#!/bin/sh
exec bun --no-env-file --config=/dev/null "$here/scripts/reference.ts" "$checkout" "\$@"
EOF
chmod 755 "$HYDRA_REFERENCE"
export HYDRA_REFERENCE
exec sh "$here/scripts/test.sh" "$@"
