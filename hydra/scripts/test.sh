#!/bin/sh
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
blood=${BLOOD:-"$HOME/.blood/bin/blood"}

cd "$here"
mkdir -p .build
"$blood" build -o .build/hydra

# The real service managers must stay out of reach of every test, also of one that forgets its own
# stand-ins: these come first on PATH and only fail.
guard="$here/.build/guard"
mkdir -p "$guard"
for tool in launchctl systemctl; do
  printf '#!/bin/sh\necho "a test reached %s: $*" >&2\nexit 99\n' "$tool" > "$guard/$tool"
  chmod 755 "$guard/$tool"
done

PATH="$guard:$PATH" HYDRA_BIN="$here/.build/hydra" BLOOD_TEST_TIMEOUT_MS="${BLOOD_TEST_TIMEOUT_MS:-300000}" "$blood" test hydra "$@"
