#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

program=$repository/tools/scripts/npm-bootstrap-placeholder.sh
name=@r5n/atlas-darwin-arm64
message="Placeholder for trusted publishing; install a released version of $name"
described="{ \"description\": \"Placeholder that reserves $name for trusted publishing; install a released version\" }"
stand_in=
stop_registry() {
  [ -n "$stand_in" ] || return 0
  kill "$stand_in" 2>/dev/null || :
  wait "$stand_in" 2>/dev/null || :
  stand_in=
}
trap 'stop_registry; rm -rf "$scratch"' EXIT

set_options() { jq -n --arg name "$name" "{ \$name } + $1" > "$served/options.json"; }
# registry <options as jq>: a new registry, which knows the package only with `existing`.
registry() {
  stop_registry
  served=$scratch/registry-$tests
  rm -rf "$scratch/registry-$tests" "$scratch/npm tmp"
  mkdir "$served" "$scratch/npm tmp"
  set_options "$1"
  node "$repository/tools/scripts/placeholder-registry.js" "$served" &
  stand_in=$!
  tries=0
  until [ -s "$served/address" ]; do
    tries=$((tries + 1))
    [ "$tries" -lt 200 ] || { echo "error: the registry of the test did not start" >&2; exit 1; }
    sleep 0.05
  done
  address=$(cat "$served/address")
  printf 'registry=%s\n%s:_authToken=test-token\n' "$address" "${address#http:}" > "$served/npmrc"
  : > "$served/global-npmrc"
}
puts() { command ls "$served" | grep -c '^put-' || :; }
in_registry() {
  env PATH="$bin:$PATH" TMPDIR="$scratch/npm tmp" TERM=xterm npm_config_browser=false npm_config_cache="$scratch/npm cache" \
    npm_config_fetch_retries=0 npm_config_globalconfig="$served/global-npmrc" npm_config_provenance=false \
    npm_config_registry="$address" npm_config_update_notifier=false npm_config_userconfig="$served/npmrc" "$@"
}
bootstrap() { run in_registry sh "$program" "$@"; }
# at_terminal <text> <answer>: the script at a terminal, where <answer> is typed once <text> shows.
at_terminal() {
  run in_registry sh "$repository/tools/blood/at-terminal.sh" "$scratch/screen" "$1" "$2" sh "$program" "$name"
  screen=$(tr -d '\r' < "$scratch/screen")
}
settings="Workflow filename: release.yml"

it "publishes a deprecated 0.0.0 under the bootstrap tag and prints the settings of the trusted publisher"
registry '{}'
bootstrap "$name"
same "exit code with [$told]" "$status" 0
same "requests" "$(puts)" 2
holds "the publication" "$served/put-1.json" --arg name "$name" '
  .["dist-tags"] == { bootstrap: "0.0.0" } and .access == "public"
  and (.versions["0.0.0"] | .name == $name and .version == "0.0.0" and .license == "Apache-2.0" and .deprecated == null
    and .repository == { type: "git", url: "git+https://github.com/r5n-labs/clis.git" })'
holds "the deprecation" "$served/put-2.json" --arg message "$message" '.versions["0.0.0"].deprecated == $message'
for line in "https://www.npmjs.com/package/$name/access" "Publisher: GitHub Actions" "Organization or user: r5n-labs" \
  "Repository: clis" "$settings" "Environment name: release" \
  "npm trust github $name --file release.yml --repo r5n-labs/clis --env release --allow-publish"; do
  has "settings" "$said" "$line"
done
has "npm's own output" "$said" "+ $name@0.0.0"

it "deprecates only once npm shows the version that it accepted"
registry '{ hiddenViews: 2 }'
bootstrap "$name"
same "exit code with [$told]" "$status $(puts)" "0 2"
has "what it waits for" "$said" "Waiting until npm shows $name@0.0.0"

it "lets npm wait for the second factor at the terminal, for the publication and the deprecation"
registry '{ secondFactor: true }'
at_terminal "Authenticate your account at" ''
same "exit code with [$screen]" "$status $(puts)" "0 2"
holds "the deprecation" "$served/put-2.json" --arg message "$message" '.versions["0.0.0"].deprecated == $message'

it "says how to go on when Ctrl-C ends the wait for the second factor of the deprecation, and does so on a second run"
registry '{ secondFactor: true, unconfirmedAfter: 1 }'
AT_TERMINAL_AFTER=$served/polled
export AT_TERMINAL_AFTER
at_terminal "Deprecating $name" '\003'
unset AT_TERMINAL_AFTER
same "exit code with [$screen]" "$status $(puts)" "1 1"
has "the reason" "$screen" "Deprecating $name@0.0.0 failed: npm deprecate was interrupted"
has "the command" "$screen" "npm deprecate $name@0.0.0 \"$message\""
has "the settings" "$screen" "$settings"
set_options '{ secondFactor: true }'
at_terminal "Authenticate your account at" ''
same "second run with [$screen]" "$status $(puts)" "0 2"
holds "the deprecation" "$served/put-2.json" --arg message "$message" '.versions["0.0.0"].deprecated == $message'
has "the settings after the repair" "$screen" "$settings"

it "names the interrupted publication and leaves no directory behind"
registry '{ secondFactor: true, unconfirmedAfter: 0 }'
AT_TERMINAL_AFTER=$served/polled
export AT_TERMINAL_AFTER
at_terminal "Publishing $name" '\003'
unset AT_TERMINAL_AFTER
same "exit code with [$screen]" "$status $(puts)" "1 0"
has "the reason" "$screen" "Publishing $name@0.0.0 failed: npm publish was interrupted"
same "left behind" "$(command ls "$scratch/npm tmp" | grep npm-bootstrap || :)" ""

it "names the failed publication and leaves npm's own error on stderr"
registry '{ failPublish: true }'
bootstrap "$name"
same "exit code" "$status $(puts)" "1 0"
has "npm's error" "$told" E403
has "the reason" "$told" "Publishing $name@0.0.0 failed: npm publish exited with code 1; its own output above says why"
lacks "the settings" "$said" "Workflow filename"

it "publishes nothing with --dry-run and still prints the settings"
registry '{}'
bootstrap "$name" --dry-run
same "exit code with [$told]" "$status $(puts)" "0 0"
has "the settings" "$said" "$settings"

it "deprecates a placeholder that is published already, and publishes nothing"
for existing in "{ \"0.0.0-stage\": {}, \"0.0.0\": $described }" "{ \"0.0.0\": $described, \"1.0.0\": {} }"; do
  registry "{ existing: $existing }"
  bootstrap "$name"
  same "exit code with [$told]" "$status $(puts)" "0 1"
  holds "only the placeholder is deprecated" "$served/put-1.json" --arg message "$message" --argjson existing "$existing" '
    (.versions | keys) == ($existing | keys) and ([.versions[] | select(.deprecated) | .version] == ["0.0.0"])
    and .versions["0.0.0"].deprecated == $message'
  has "the settings" "$said" "$settings"
done

it "only says that it would deprecate a published placeholder with --dry-run"
registry "{ existing: { \"0.0.0\": $described } }"
bootstrap "$name" --dry-run
same "exit code with [$told]" "$status $(puts)" "0 0"
has "the plan" "$said" "$name@0.0.0 is published but not deprecated; would deprecate it (dry run)"
has "the settings" "$said" "$settings"

it "refuses a name that the registry has for something else"
for existing in '{ "1.0.0": {} }' "{ \"0.0.0\": ($described + { deprecated: \"gone\" }) }" '{ "0.0.0": { description: "A real first version" } }' '{ "0.0.0": {} }'; do
  registry "{ existing: $existing }"
  bootstrap "$name"
  same "$existing" "$status $(puts)" "1 0"
  has "$existing" "$told" "$name already exists on the registry; configure its trusted publisher instead"
done

it "refuses when npm fails on the 0.0.0 of a name that exists, or answers no JSON"
for answer in "echo 'npm error code E500' >&2; exit 1" "echo 'not JSON'" ":"; do
  registry "{ existing: { \"0.0.0\": $described } }"
  printf '#!/bin/sh\ncase "$1 $2" in "view %s@0.0.0") %s; exit ;; esac\nexec "%s" "$@"\n' "$name" "$answer" "$npm_home/tools/npm" | place "$bin/npm" 755
  bootstrap "$name"
  same "[$answer]" "$status $(puts)" "1 0"
  has "[$answer]" "$told" "Cannot tell whether $name@0.0.0 exists on the registry"
done
rm "$bin/npm"

it "refuses when the registry cannot say whether the name exists"
registry '{ failView: true }'
bootstrap "$name"
same "exit code" "$status $(puts)" "1 0"
has "the reason" "$told" "Cannot tell whether $name exists on the registry"

it "prints the command and the settings when only the deprecation fails"
registry '{ failDeprecate: true }'
bootstrap "$name"
same "exit code" "$status $(puts)" "1 1"
has "npm's error" "$told" E403
has "the reason" "$told" "Deprecating $name@0.0.0 failed: npm deprecate exited with code 1"
has "the command" "$told" "npm deprecate $name@0.0.0 \"$message\""
has "the settings" "$told" "$settings"

it "refuses other names, and reports its usage without exactly one"
registry '{}'
for other in left-pad @other/name @r5n/ @r5n/-name @r5n/Name @r5n/a/b "@r5n/a b" "@r5n/name@1.0.0"; do
  bootstrap "$other"
  same "$other" "$status" 1
  has "$other" "$told" "$other is not an @r5n package name"
done
for words in "" "$name @r5n/other" --dry-run "$name --force"; do
  bootstrap $words
  same "[$words]" "$status" 2
  has "[$words]" "$told" "usage:"
done
same "requests" "$(puts)" 0

finish
