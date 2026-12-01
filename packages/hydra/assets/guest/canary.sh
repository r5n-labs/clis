#!/bin/bash
set -euo pipefail
. "${0%/*}/layout"

fail() {
  printf '::error::Hydra stopped this job: %s\n' "$1"
  exit 1
}

[ ! -e "$HYDRA_RUN_DIR/jit" ] || fail "the runner configuration is still on the guest"
(set -C && : >"$HYDRA_STATE_DIR/job-started") 2>/dev/null || fail "this guest has already started a job"

workspace=${GITHUB_WORKSPACE:-}
if [ -n "$workspace" ] && [ -d "$workspace" ] && [ -n "$(ls -A "$workspace")" ]; then
  fail "the workspace is not empty"
fi

current=$(cd "$HYDRA_RUNNER_HOME" && find . -mindepth 1 | LC_ALL=C sort)
expected=$(cat "$HYDRA_HOME_MANIFEST")
[ "$current" = "$expected" ] || fail "the home holds files the image does not"
