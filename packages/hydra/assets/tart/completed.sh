#!/bin/sh
set -eu
. "${0%/*}/layout"

[ "$HYDRA_SECRET_BEARING" = 1 ] || exit 0
found=$(find / -xdev \( -name '*.p8' -o -name '*.p12' -o -name '*.keychain-db' -o -name '*.mobileprovision' -o -name '*.jks' \) \
  -not -path "$HYDRA_RUNNER_HOME/*" -not -path "$HYDRA_RUNNER_DIR/_work/_temp/*" -not -path '/System/*' \
  -not -path '/Library/Keychains/*' -not -path '/private/var/db/*' 2>/dev/null | head -n 5)
if [ -n "$found" ]; then
  printf '::error::Hydra failed this job: signing material outside the RAM disks:\n%s\n' "$found"
  exit 1
fi
