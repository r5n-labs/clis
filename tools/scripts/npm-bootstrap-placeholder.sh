#!/bin/sh
# Reserves a new package name for trusted publishing: publishes a 0.0.0 under the dist-tag `bootstrap`,
# deprecates it, and prints the settings of the trusted publisher.
#
#   sh tools/scripts/npm-bootstrap-placeholder.sh <@r5n/name> [--dry-run]
#
# A person who is logged in to npm runs it at a terminal, where npm waits for the second factor. It needs jq.
set -eu

version=0.0.0
visible_within=300
visible_poll=2

usage() {
  echo "usage: sh tools/scripts/npm-bootstrap-placeholder.sh <@r5n/name> [--dry-run]" >&2
  exit 2
}

fail() {
  echo "$1" >&2
  exit 1
}

name=
dry_run=false
for word in "$@"; do
  case $word in
    --dry-run) dry_run=true ;;
    -* | "") usage ;;
    *) [ -z "$name" ] || usage; name=$word ;;
  esac
done
[ -n "$name" ] || usage
rest=${name#@r5n/}
case $rest in
  "$name" | "" | -* | *[!abcdefghijklmnopqrstuvwxyz0123456789-]*) fail "$name is not an @r5n package name" ;;
esac

placeholder=$name@$version
description="Placeholder that reserves $name for trusted publishing; install a released version"
message="Placeholder for trusted publishing; install a released version of $name"

print_settings() {
  cat <<END
Configure the trusted publisher of $name at https://www.npmjs.com/package/$name/access:
  Publisher: GitHub Actions
  Organization or user: r5n-labs
  Repository: clis
  Workflow filename: release.yml
  Environment name: release
or run, with npm 11.15 or later:
  npm trust github $name --file release.yml --repo r5n-labs/clis --env release --allow-publish
END
}

npm_failure() {
  if [ "$2" -eq 130 ]; then
    echo "npm $1 was interrupted"
  else
    echo "npm $1 exited with code $2; its own output above says why"
  fi
}

# view <package>: whether the registry has it, with its description and deprecation in $scratch/view.
view() {
  status=0
  npm view "$1" name description deprecated --json > "$scratch/answer" 2> "$scratch/said" < /dev/null || status=$?
  if [ "$status" -ne 0 ] && cat "$scratch/answer" "$scratch/said" | grep -qw E404; then return 1; fi
  if [ "$status" -eq 0 ] && jq -es 'length == 1' "$scratch/answer" > /dev/null 2>&1; then
    jq '[.] | flatten | .[0] | if type == "object" then . else {} end' "$scratch/answer" > "$scratch/view"
    return
  fi
  reason=$(cat "$scratch/answer" "$scratch/said")
  fail "Cannot tell whether $1 exists on the registry: ${reason:-$(npm_failure view "$status")}"
}

publish() {
  mkdir "$scratch/npm-bootstrap"
  jq -n --arg name "$name" --arg description "$description" --arg version "$version" '{
    $description, license: "Apache-2.0", $name, publishConfig: { access: "public" },
    repository: { type: "git", url: "git+https://github.com/r5n-labs/clis.git" }, $version
  }' > "$scratch/npm-bootstrap/package.json"
  printf '# %s\n\n%s.\n' "$name" "$message" > "$scratch/npm-bootstrap/README.md"
  set -- --tag bootstrap --access public --ignore-scripts
  [ "$dry_run" = false ] || set -- "$@" --dry-run
  status=0
  (cd "$scratch/npm-bootstrap" && exec npm publish "$@") || status=$?
  [ "$status" -eq 0 ] || fail "Publishing $placeholder failed: $(npm_failure publish "$status")"
}

wait_until_visible() {
  waited=0
  until view "$placeholder"; do
    if [ "$waited" -ge "$visible_within" ]; then
      fail "npm accepted $placeholder but does not show it yet; run this script again later to deprecate it
$(print_settings)"
    fi
    sleep "$visible_poll"
    waited=$((waited + visible_poll))
  done
}

deprecate() {
  status=0
  npm deprecate "$placeholder" "$message" || status=$?
  [ "$status" -eq 0 ] || fail "Deprecating $placeholder failed: $(npm_failure deprecate "$status")
The placeholder is published; run this script again, or deprecate it with: npm deprecate $placeholder \"$message\"
$(print_settings)"
}

scratch=$(mktemp -d "${TMPDIR:-/tmp}/npm-bootstrap-XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP TERM
# Ctrl-C ends npm, and this script goes on to say what is left to do.
trap : INT

published=false
if view "$name"; then
  if view "$placeholder" && jq -e --arg description "$description" '.description == $description and (.deprecated // "") == ""' "$scratch/view" > /dev/null; then
    published=true
  else
    fail "$name already exists on the registry; configure its trusted publisher instead"
  fi
fi

if [ "$published" = true ]; then
  if [ "$dry_run" = true ]; then
    echo "$placeholder is published but not deprecated; would deprecate it (dry run)"
  else
    echo "$placeholder is published but not deprecated"
  fi
else
  if [ "$dry_run" = true ]; then
    echo "Publishing $placeholder under the bootstrap dist-tag (dry run)"
  else
    echo "Publishing $placeholder under the bootstrap dist-tag"
  fi
  publish
fi
if [ "$dry_run" = false ]; then
  if [ "$published" = false ]; then
    echo "Waiting until npm shows $placeholder"
    wait_until_visible
  fi
  echo "Deprecating $placeholder"
  deprecate
fi
print_settings
