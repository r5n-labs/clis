#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

cd "$repository"
tools=$repository/node_modules/.bin
[ -x "$tools/sis" ] || { echo "error: $tools/sis is missing; run npm ci in $repository first" >&2; exit 1; }

it "installs four tools at exact versions, and a script of lefthook only"
holds "package.json" package.json '
  (.devDependencies | keys == ["@r5n/argus", "@r5n/ariadne", "@r5n/sisyphus", "lefthook"] and all(test("^[0-9]+[.][0-9]+[.][0-9]+$")))
  and .allowScripts == { lefthook: true } and (has("dependencies") or has("scripts") | not)'
holds "package-lock.json" package-lock.json --slurpfile root package.json '
  .packages as $locked | $root[0].devDependencies | to_entries | all(.value == $locked["node_modules/\(.key)"].version)'
holds "package-lock.json: every package from npm, with its digest" package-lock.json '
  [.packages | to_entries[] | select(.key != "") | .value | (.resolved | startswith("https://registry.npmjs.org/")) and (.integrity | startswith("sha512-"))] | all'

it "starts the published programs, not the sources of this checkout"
for case in argus:argus:Argus ariadne:ari:Ariadne sisyphus:sis:SISYPHUS; do
  package=${case%%:*}
  rest=${case#*:}
  run "$tools/${rest%:*}" --version
  same "${rest%:*} with [$told]" "$status $said" "0 ${rest#*:} $(jq -r ".devDependencies[\"@r5n/$package\"]" package.json)"
done

it "shows sis the five launchers at the versions of their units, and no other package"
run "$tools/sis" check --json
same "exit code with [$told]" "$status" 0
for unit in argus ariadne atlas hydra sisyphus; do jq '{ name, version }' "pkg/$unit/npm/$unit/package.json"; done | jq -s 'sort_by(.name)' > "$scratch/launchers"
holds "the packages" "$scratch/said" --slurpfile launchers "$scratch/launchers" '[.packages[] | { name, version }] | sort_by(.name) == $launchers[0]'

it "asks ari in both git hooks, by its name on the PATH"
yaml_json lefthook.yml "$scratch/lefthook.json"
holds "the hooks" "$scratch/lefthook.json" '. == { "pre-commit": { commands: { "ari-pre-commit": { run: "ari scope --staged" } } }, "pre-push": { commands: { "ari-pre-push": { run: "ari verify" } } } }'

finish
