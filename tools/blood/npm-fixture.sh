# Sourced by the tests that install packed packages. The caller has set `repository`, and `scratch`, a new
# directory with a whole path that it removes when it ends.
#
#   npm_fixture_start <directory of tarballs>   serves the tarballs, until npm_fixture_stop
#   with_npm <command> [<argument>...]          runs a command that finds npm, node and this registry only
#
# npm keeps its cache, its configuration and its global packages in $npm_home, a home in $scratch.
npm_home="$scratch/home of npm"
npm_prefix=$npm_home/prefix
registry_process=

# The node of a version manager starts through a script that needs the home of its user, so the tests take
# the program behind it, and the npm beside that.
npm_fixture_programs() {
  node=$(node -p process.execPath) || { echo "error: node does not start" >&2; exit 1; }
  npm=$(dirname -- "$node")/npm
  [ -e "$npm" ] && [ -z "${GITHUB_ACTIONS:-}" ] || npm=$(command -v npm) || { echo "error: npm is not on PATH" >&2; exit 1; }
  npm=$("$node" -p 'fs.realpathSync(process.argv[1])' "$npm")
  mkdir -p "$npm_home/tools" "$npm_home/tmp"
  printf '#!/bin/sh\nexec "%s" "$@"\n' "$node" > "$npm_home/tools/node"
  printf '#!/bin/sh\nexec "%s" "%s" "$@"\n' "$node" "$npm" > "$npm_home/tools/npm"
  chmod 755 "$npm_home/tools/node" "$npm_home/tools/npm"
}

npm_fixture_start() {
  case "$scratch/" in
    //* | "$HOME/") echo "error: '$scratch' is no directory of a test" >&2; exit 1 ;;
  esac
  npm_fixture_programs
  "$node" "$repository/tools/blood/registry.js" "$1" "$scratch/registry" &
  registry_process=$!
  tries=0
  until [ -s "$scratch/registry" ]; do
    tries=$((tries + 1))
    if [ "$tries" -gt 200 ] || ! kill -0 "$registry_process" 2>/dev/null; then
      echo "error: the registry of the test did not start" >&2
      exit 1
    fi
    sleep 0.1
  done
  registry=$(cat "$scratch/registry")
}

npm_fixture_stop() {
  [ -n "$registry_process" ] || return 0
  kill "$registry_process" 2>/dev/null || :
  wait "$registry_process" 2>/dev/null || :
  registry_process=
}

with_npm() {
  env -i HOME="$npm_home" PATH="$npm_prefix/bin:$npm_home/tools:/usr/bin:/bin" TMPDIR="$npm_home/tmp" \
    npm_config_audit=false npm_config_cache="$npm_home/cache" npm_config_fund=false \
    npm_config_globalconfig="$npm_home/global npmrc" npm_config_prefix="$npm_prefix" \
    npm_config_registry="$registry" npm_config_update_notifier=false npm_config_userconfig="$npm_home/user npmrc" "$@"
}
