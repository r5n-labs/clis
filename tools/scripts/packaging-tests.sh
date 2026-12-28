#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

cd "$repository"
config=.sisyphus/config.json
develop=https://raw.githubusercontent.com/r5n-labs/clis/refs/heads/develop
units="argus ariadne atlas hydra sisyphus"
setting() { sed -n "s/^$2=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" "$1/release.conf"; }
version_of() { sed -n 's/^ *version: "\([^"]*\)"$/\1/p' "$1/package.blood" | head -n 1; }

it "releases the five CLIs, and nothing else"
holds "the units" "$config" --arg units "$units" '(.units | keys) == ($units | split(" "))'
holds "the root package" package.json '.private == true and .version == "0.0.0"'

for unit in $units; do
  launcher=$unit/npm/$unit/bin/$unit
  version=$(version_of "$unit")
  notices=$(setting "$unit" notices)

  it "$unit has the settings that the shared scripts read, for files that exist"
  same "settings" "$(sed 's/=.*//' "$unit/release.conf" | grep -vx notices | LC_ALL=C sort | tr '\n' ' ')" "bin budget extras readme reports title "
  same "the program" "$(setting "$unit" bin)" "$unit"
  shipped=bin
  for extra in $(setting "$unit" extras); do
    [ -f "$unit/${extra%%:*}" ] || wrong "$unit/${extra%%:*} does not exist"
    case $extra in *:*) shipped="$shipped ${extra#*:}" ;; *) shipped="$shipped $(basename "$extra")" ;; esac
  done
  [ -f "$unit/$(setting "$unit" readme)" ] || wrong "the README does not exist"

  it "$unit names the licences of the C sources that it compiles in, if it has any"
  if [ -d "$unit/native" ]; then
    { [ -n "$notices" ] && [ -f "$unit/$notices" ]; } || wrong "release.conf names no file of notices"
    shipped="$shipped $(basename "$notices")"
  else
    same "notices" "$notices" ""
  fi

  it "$unit runs the shared scripts for its own packages"
  for script in build-release pack launcher-test; do
    [ "$unit $script" != "ariadne launcher-test" ] || continue
    same "$script.sh" "$(cat "$unit/scripts/$script.sh")" "#!/bin/sh
set -eu

exec sh \"\$(dirname -- \"\$0\")/../../tools/blood/$script.sh\" $unit \"\$@\""
  done

  it "$unit has the launcher of atlas under its own names, or for ariadne one of its own"
  sed "s/Atlas/$(setting "$unit" title)/g; s/atlas/$unit/g" atlas/npm/atlas/bin/atlas > "$scratch/launcher"
  if cmp -s "$scratch/launcher" "$launcher"; then found=shared; else found=own; fi
  expected=shared
  [ "$unit" != ariadne ] || expected=own
  same "the launcher" "$found" "$expected"
  [ -x "$launcher" ] || wrong "$launcher is not executable"

  it "$unit points its commands at the launcher and pins each platform package to its own version"
  case $unit in ariadne) commands="ari ariadne" ;; sisyphus) commands="sis sisyphus" ;; *) commands=$unit ;; esac
  holds "the launcher" "$unit/npm/$unit/package.json" --arg unit "$unit" --arg version "$version" --arg commands "$commands" --arg shipped "$shipped" '
    .version == $version and .bin == ($commands | split(" ") | map({ (.): "bin/\($unit)" }) | add) and .files == ($shipped | split(" "))
    and .optionalDependencies == (["darwin-arm64", "linux-arm64", "linux-x64"] | map({ "@r5n/\($unit)-\(.)": $version }) | add)'
  for platform in darwin-arm64 linux-arm64 linux-x64; do
    holds "$platform" "$unit/npm/$unit-$platform/package.json" --arg unit "$unit" --arg version "$version" --arg platform "$platform" --arg notices "$notices" '
      .name == "@r5n/\($unit)-\($platform)" and .version == $version and .os == [$platform | split("-")[0]] and .cpu == [$platform | split("-")[1]]
      and .libc == (if $platform | startswith("linux") then ["glibc"] else null end) and (has("bin") | not)
      and .files == (["bin/\($unit)"] + (if $notices == "" then [] else [$notices | split("/")[-1]] end) + ["BLOOD_NOTICES.md"])'
  done
  for manifest in "$unit"/npm/*/package.json; do
    holds "$manifest: for the public" "$manifest" '.publishConfig.access == "public" and .license == "Apache-2.0" and .private == null
      and .repository.url == "git+https://github.com/r5n-labs/clis.git"'
  done

  it "$unit declares to sisyphus every file that records its version, and each names it once"
  jq -r --arg unit "$unit" '.units[$unit] | (.members[], .versionFiles[].path)' "$config" | LC_ALL=C sort > "$scratch/declared"
  git grep -lF -e "\"$version\"" -- "$unit" ":(exclude,glob)$unit/**/*.md" ":(exclude,glob)$unit/**/*_tests.blood" \
    ":(exclude,glob)$unit/fixtures/**" ":(exclude,glob)$unit/scripts/**" | LC_ALL=C sort > "$scratch/recorded"
  same "files" "$(cat "$scratch/declared")" "$(cat "$scratch/recorded")"
  jq -c --arg unit "$unit" '.units[$unit].versionFiles[]' "$config" > "$scratch/version-files"
  while IFS= read -r entry; do
    path=$(printf '%s' "$entry" | jq -r .path)
    holds "$path" /dev/null -n --argjson entry "$entry" --arg version "$version" --rawfile text "$path" \
      '[$text | split("\n")[] | match($entry.pattern; "g") | .captures[0].string] == [$version]'
  done < "$scratch/version-files"
done

it "builds atlas for any x86-64 CPU on Linux, and with the default of Blood elsewhere"
for file in atlas/release.conf atlas/scripts/build-release.sh tools/blood/build-release.sh; do place "$scratch/build/$file" < "$file"; done
printf 'Workspace {\n    toolchain: "1.2.3"\n}\n' | place "$scratch/build/workspace.blood"
place "$scratch/build/blood" 755 <<'STUB'
#!/bin/sh
[ "$1" != --version ] || { echo "blood 1.2.3"; exit; }
while [ "$1" != -o ]; do shift; done
printf %s "${BLOOD_CPU:-default}" > "$2"
STUB
for case in "Linux x86_64 generic" "Linux aarch64 default" "Darwin arm64 default"; do
  set -- $case
  printf '#!/bin/sh\n[ "$1" = -s ] && echo %s || echo %s\n' "$1" "$2" | place "$bin/uname" 755
  run env -u BLOOD_CPU BLOOD="$scratch/build/blood" PATH="$bin:$PATH" sh "$scratch/build/atlas/scripts/build-release.sh" "$scratch/build/binary"
  same "$case with [$told]" "$status $(cat "$scratch/build/binary")" "0 $3"
done
rm "$bin/uname"

it "keeps the editor schemas at the addresses that configurations name"
for unit in argus hydra sisyphus; do
  holds "the former address of $unit" "packages/$unit/schema.json" --arg base "$develop" --arg unit "$unit" \
    '.["$id"] == "\($base)/packages/\($unit)/schema.json" and .["$ref"] == "\($base)/\($unit)/schema.json" and (has("properties") | not)'
done
for case in argus:questions hydra:profiles sisyphus:units; do
  holds "the schema of ${case%:*}" "${case%:*}/schema.json" --arg key "${case#*:}" '.properties | has($key)'
done
for unit in hydra sisyphus; do holds "the address of $unit" "$unit/schema.json" --arg id "$develop/$unit/schema.json" '.["$id"] == $id'; done
has "the comment for hydra" "$(jq -r '.["$comment"]' hydra/schema.json)" "$develop/hydra/schema.json"
has "what sis writes" "$(cat sisyphus/src/services/config/config.blood)" "pub const SCHEMA_URL: str = \"$develop/sisyphus/schema.json\""
holds "this repository" "$config" --arg id "$develop/sisyphus/schema.json" '.["$schema"] == $id'

it "ships the file that the service definitions of Hydra 2 start, and it stands for the program"
holds "the package" hydra/npm/hydra/package.json '.files | index("dist/cli.js") != null'
has "release.conf" "$(cat hydra/release.conf)" "npm/hydra/service-entry.js:dist/cli.js"
run sh hydra/scripts/entry-test.sh "$node" node
same "entry-test.sh with [$told]" "$status" 0

it "keeps the Unicode tables of ariadne as they were generated"
tables=0
for table in ariadne/src/domain/text/*_tables.blood; do
  tables=$((tables + 1))
  same "$table" "$(tail -n +6 "$table" | shasum -a 256 | cut -d " " -f 1)" "$(sed -n "s,^// SHA-256 of what follows: ,,p" "$table")"
done
same "tables" "$tables" 4

it "lets ariadne wait and change files through the functions of its platform/ only"
# A wait of std.sys hears no signal, and its file calls give other modes or reach wider than ari's own.
waits='std\.sys\.(Clock\.sleep|Process\.(run|spawn)[[:alnum:]_]*|spawn_io|Fs\.[[:alnum:]_]*lock[[:alnum:]_]*|read_fd[[:alnum:]_]*)\(|std\.sys\.Stdio\.read_[[:alnum:]_]+\('
writes='std\.sys\.Fs\.(write(_text|_atomic[[:alnum:]_]*|_durable[[:alnum:]_]*|_os)?|remove[[:alnum:]_]*|make_dir_all|create_dir[[:alnum:]_]*)\('
forbidden() { (cd "$1" && find . -name '*.blood' ! -name '*_tests.blood' ! -path './platform/*' ! -path './testing/*' -exec grep -nHE "$waits|$writes" {} +) || :; }
same "calls outside platform/" "$(forbidden ariadne/src)" ""
for call in 'std.sys.Clock.sleep(1)' 'std.sys.Process.run_status(c)' 'std.sys.spawn_io(c)' 'std.sys.Fs.try_lock(f)' 'std.sys.Stdio.read_all()' 'std.sys.Fs.write(p, b)' 'std.sys.Fs.remove(p)'; do
  printf '    %s\n' "$call" | place "$scratch/rule/services/one.blood"
  same "a file with $call" "$(forbidden "$scratch/rule")" "./services/one.blood:1:    $call"
done

finish
