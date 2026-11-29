#!/bin/sh
set -eu
. "${0%/*}/layout"

fail() {
  printf '::error::Hydra stopped this job: %s\n' "$1"
  exit 1
}

[ ! -e "$HYDRA_RUN_DIR/jit" ] || fail "the runner configuration is still on the guest"
(set -C && : >"$HYDRA_RUN_DIR/job-started") 2>/dev/null || fail "this guest has already started a job"
workspace=${GITHUB_WORKSPACE:-}
if [ -n "$workspace" ] && [ -d "$workspace" ] && [ -n "$(ls -A "$workspace")" ]; then
  fail "the workspace is not empty"
fi
