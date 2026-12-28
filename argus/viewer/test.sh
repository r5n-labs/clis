#!/bin/sh
# Tests the page of the HTML report, and that the Blood sources hold it as it is. Needs only node.
set -eu
cd "$(dirname -- "$0")"
exec node --test tests/*.test.mjs
