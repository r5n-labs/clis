#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

cd "$repository"
. "$repository/scripts/stand-ins.sh"
config=.sisyphus/config.json
develop=https://raw.githubusercontent.com/r5n-labs/clis/refs/heads/develop
units="argus ariadne atlas hydra sisyphus"
setting() { sed -n "s/^$2=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p" "$1/release.conf"; }
version_of() { sed -n 's/^ *version: "\([^"]*\)"$/\1/p' "$1/package.blood" | head -n 1; }

it "releases the five CLIs, and nothing else"
holds "the units" "$config" --arg units "$units" '(.units | keys) == ($units | split(" "))'
holds "the root package" package.json '.private == true and .version == "0.0.0"'

it "keeps in a package only the scripts that no other package needs"
for script in scripts/*.sh; do
  for unit in $units clikit; do
    [ "$unit $script" = "ariadne scripts/launcher-test.sh" ] || [ ! -e "pkg/$unit/$script" ] || wrong "pkg/$unit/$script stands beside the shared one"
  done
done

for unit in $units; do
  home=pkg/$unit
  launcher=$home/npm/$unit/bin/$unit
  version=$(version_of "$home")
  notices=$(setting "$home" notices)

  it "$unit has the settings that the shared scripts read, for files that exist"
  same "settings" "$(sed 's/=.*//' "$home/release.conf" | grep -vx notices | LC_ALL=C sort | tr '\n' ' ')" "bin budget extras readme reports title "
  same "the program" "$(setting "$home" bin)" "$unit"
  shipped=bin
  for extra in $(setting "$home" extras); do
    [ -f "$home/${extra%%:*}" ] || wrong "$home/${extra%%:*} does not exist"
    case $extra in *:*) shipped="$shipped ${extra#*:}" ;; *) shipped="$shipped $(basename "$extra")" ;; esac
  done
  [ -f "$home/$(setting "$home" readme)" ] || wrong "the README does not exist"

  it "$unit names the licences of the C sources that it compiles in, if it has any"
  if [ -d "$home/native" ]; then
    { [ -n "$notices" ] && [ -f "$home/$notices" ]; } || wrong "release.conf names no file of notices"
    shipped="$shipped $(basename "$notices")"
  else
    same "notices" "$notices" ""
  fi

  it "$unit has the launcher of atlas under its own names, or for ariadne one of its own"
  sed "s/Atlas/$(setting "$home" title)/g; s/atlas/$unit/g" pkg/atlas/npm/atlas/bin/atlas > "$scratch/launcher"
  if cmp -s "$scratch/launcher" "$launcher"; then found=shared; else found=own; fi
  expected=shared
  [ "$unit" != ariadne ] || expected=own
  same "the launcher" "$found" "$expected"
  [ -x "$launcher" ] || wrong "$launcher is not executable"

  it "$unit points its commands at the launcher and pins each platform package to its own version"
  case $unit in ariadne) commands="ari ariadne" ;; sisyphus) commands="sis sisyphus" ;; *) commands=$unit ;; esac
  holds "the launcher" "$home/npm/$unit/package.json" --arg unit "$unit" --arg version "$version" --arg commands "$commands" --arg shipped "$shipped" '
    .version == $version and .bin == ($commands | split(" ") | map({ (.): "bin/\($unit)" }) | add) and .files == ($shipped | split(" "))
    and .optionalDependencies == (["darwin-arm64", "linux-arm64", "linux-x64"] | map({ "@r5n/\($unit)-\(.)": $version }) | add)'
  for platform in darwin-arm64 linux-arm64 linux-x64; do
    holds "$platform" "$home/npm/$unit-$platform/package.json" --arg unit "$unit" --arg version "$version" --arg platform "$platform" --arg notices "$notices" '
      .name == "@r5n/\($unit)-\($platform)" and .version == $version and .os == [$platform | split("-")[0]] and .cpu == [$platform | split("-")[1]]
      and (has("libc") | not) and (has("bin") | not)
      and (.description | if ($platform | startswith("linux")) then contains("glibc and static musl") else contains("macOS arm64") end)
      and .files == (["bin/\($unit)"] + (if ($platform | startswith("linux")) then ["bin/\($unit)-static"] else [] end)
        + (if $notices == "" then [] else [$notices | split("/")[-1]] end) + ["BLOOD_NOTICES.md"])'
  done
  for manifest in "$home"/npm/*/package.json; do
    holds "$manifest: for the public" "$manifest" '.publishConfig.access == "public" and .license == "Apache-2.0" and .private == null'
  done

  it "$unit declares to sisyphus every file that records its version, and each names it once"
  jq -r --arg unit "$unit" '.units[$unit] | (.members[], .versionFiles[].path)' "$config" | LC_ALL=C sort > "$scratch/declared"
  git grep -lF -e "\"$version\"" -- "$home" ":(exclude,glob)$home/**/*.md" ":(exclude,glob)$home/**/*_tests.blood" \
    ":(exclude,glob)$home/fixtures/**" ":(exclude,glob)$home/scripts/**" | LC_ALL=C sort > "$scratch/recorded"
  same "files" "$(cat "$scratch/declared")" "$(cat "$scratch/recorded")"
  jq -c --arg unit "$unit" '.units[$unit].versionFiles[]' "$config" > "$scratch/version-files"
  while IFS= read -r entry; do
    path=$(printf '%s' "$entry" | jq -r .path)
    holds "$path" /dev/null -n --argjson entry "$entry" --arg version "$version" --rawfile text "$path" \
      '[$text | split("\n")[] | match($entry.pattern; "g") | .captures[0].string] == [$version]'
  done < "$scratch/version-files"
done

it "declares in every published manifest the repository that npm provenance checks"
for manifest in pkg/*/npm/*/package.json; do
  holds "$manifest" "$manifest" '.repository.type == "git" and .repository.url == "git+https://github.com/r5n-labs/clis.git"'
done

it "builds atlas for any x86-64 CPU on Linux, and with the default of Blood elsewhere"
for file in pkg/atlas/release.conf scripts/build-release.sh; do place "$scratch/build/$file" < "$file"; done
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
  run env -u BLOOD_CPU BLOOD="$scratch/build/blood" PATH="$bin:$PATH" sh "$scratch/build/scripts/build-release.sh" atlas "$scratch/build/binary"
  same "$case with [$told]" "$status $(cat "$scratch/build/binary")" "0 $3"
done
rm "$bin/uname"

it "builds the static program on Linux only, with the target and the same flags and budget"
for file in pkg/atlas/release.conf scripts/build-release.sh; do place "$scratch/static/$file" < "$file"; done
printf 'Workspace {\n    toolchain: "1.2.3"\n}\n' | place "$scratch/static/workspace.blood"
place "$scratch/static/blood" 755 <<'STUB'
#!/bin/sh
[ "$1" != --version ] || { echo "blood 1.2.3"; exit; }
if [ "${BLOOD_FAIL:-}" = 1 ]; then
  echo "missing musl CRT or static libc for x86_64-unknown-linux-musl: install musl-dev (Debian/Ubuntu) or set BLOOD_MUSL_SYSROOT" >&2
  exit 1
fi
printf '%s|%s\n' "${BLOOD_CPU:-}" "$*" > "$BLOOD_ARGS"
while [ "$1" != -o ]; do shift; done
printf '%s' "${BLOOD_OUTPUT:-static}" > "$2"
STUB
uname_shim() {
  printf '#!/bin/sh\n[ "$1" = -s ] && echo %s || echo %s\n' "$1" "$2" | place "$bin/uname" 755
}
uname_shim Linux x86_64
: > "$scratch/static/args"
run env -u BLOOD_CPU BLOOD="$scratch/static/blood" BLOOD_ARGS="$scratch/static/args" PATH="$bin:$PATH" \
  sh "$scratch/static/scripts/build-release.sh" atlas "$scratch/static/out"
same "x64 build with [$told]" "$status" 0
x64_flags=$(cat "$scratch/static/args")
: > "$scratch/static/args"
run env -u BLOOD_CPU BLOOD="$scratch/static/blood" BLOOD_ARGS="$scratch/static/args" PATH="$bin:$PATH" \
  sh "$scratch/static/scripts/build-release.sh" atlas "$scratch/static/out" --static
same "x64 static with [$told]" "$status" 0
same "x64 flags and target" "$(cat "$scratch/static/args")" "$x64_flags --target x86_64-unknown-linux-musl"
uname_shim Linux aarch64
: > "$scratch/static/args"
run env -u BLOOD_CPU BLOOD="$scratch/static/blood" BLOOD_ARGS="$scratch/static/args" PATH="$bin:$PATH" \
  sh "$scratch/static/scripts/build-release.sh" atlas "$scratch/static/out"
same "arm64 build with [$told]" "$status" 0
arm64_flags=$(cat "$scratch/static/args")
: > "$scratch/static/args"
run env -u BLOOD_CPU BLOOD="$scratch/static/blood" BLOOD_ARGS="$scratch/static/args" PATH="$bin:$PATH" \
  sh "$scratch/static/scripts/build-release.sh" atlas "$scratch/static/out" --static
same "arm64 static with [$told]" "$status" 0
same "arm64 flags and target" "$(cat "$scratch/static/args")" "$arm64_flags --target aarch64-unknown-linux-musl"
uname_shim Darwin arm64
: > "$scratch/static/args"
run env -u BLOOD_CPU BLOOD="$scratch/static/blood" BLOOD_ARGS="$scratch/static/args" PATH="$bin:$PATH" \
  sh "$scratch/static/scripts/build-release.sh" atlas "$scratch/static/out" --static
same "static refused off Linux" "$status" 1
has "static refusal names Linux" "$told" "on Linux only"
same "no build off Linux" "$(cat "$scratch/static/args")" ""
uname_shim Linux x86_64
run env BLOOD="$scratch/static/blood" BLOOD_FAIL=1 PATH="$bin:$PATH" sh "$scratch/static/scripts/build-release.sh" atlas "$scratch/static/out" --static
same "missing musl library" "$status" 1
has "missing library names musl-dev" "$told" "musl-dev"
for words in "atlas" "atlas out extra" "atlas out --bogus" "atlas out --static --static" "--static atlas out"; do
  run env -u BLOOD_CPU BLOOD="$scratch/static/blood" PATH="$bin:$PATH" sh "$scratch/static/scripts/build-release.sh" $words
  same "[$words]" "$status" 2
  has "[$words]" "$told" "usage:"
done
sed 's/^budget=.*/budget=5/' pkg/atlas/release.conf | place "$scratch/static/pkg/atlas/release.conf"
run env -u BLOOD_CPU BLOOD="$scratch/static/blood" BLOOD_ARGS="$scratch/static/args" BLOOD_OUTPUT=static PATH="$bin:$PATH" \
  sh "$scratch/static/scripts/build-release.sh" atlas "$scratch/static/out" --static
same "static budget" "$status" 1
has "static budget message" "$told" "over the 5-byte budget"
rm "$bin/uname"

it "refuses swapped Linux programs and partial Linux binaries in pack.sh"
pack_fixture() {
  rm -rf "$scratch/pack"
  mkdir -p "$scratch/pack/scripts" "$scratch/pack/binaries"
  cp "$repository/scripts/pack.sh" "$scratch/pack/scripts/pack.sh"
  cp "$repository/scripts/BLOOD_NOTICES.md" "$scratch/pack/scripts/BLOOD_NOTICES.md"
  cp "$repository/LICENSE" "$scratch/pack/LICENSE"
  printf 'Package {\n    name: "tool"\n    version: "1.0.0"\n}\n' | place "$scratch/pack/pkg/tool/package.blood"
  printf 'bin=tool\nbudget=1000\ntitle=Tool\nreports=tool\nreadme=README.md\nextras=\n' | place "$scratch/pack/pkg/tool/release.conf"
  printf '# tool\n' | place "$scratch/pack/pkg/tool/README.md"
  printf '#!/bin/sh\n' | place "$scratch/pack/pkg/tool/npm/tool/bin/tool" 755
  printf '{"name":"@r5n/tool","version":"1.0.0","bin":{"tool":"bin/tool"},"files":["bin"],"optionalDependencies":{"@r5n/tool-darwin-arm64":"1.0.0","@r5n/tool-linux-x64":"1.0.0","@r5n/tool-linux-arm64":"1.0.0"}}\n' | place "$scratch/pack/pkg/tool/npm/tool/package.json"
  for platform in darwin-arm64 linux-x64 linux-arm64; do
    printf '{"name":"@r5n/tool-%s","version":"1.0.0","files":["bin/tool","BLOOD_NOTICES.md"]}\n' "$platform" | place "$scratch/pack/pkg/tool/npm/tool-$platform/package.json"
    printf '# tool\n' | place "$scratch/pack/pkg/tool/npm/tool-$platform/README.md"
  done
  printf '\317\372\355\376\014\000\000\001' | place "$scratch/pack/binaries/tool-darwin-arm64"
  write_fake_elf "$scratch/pack/binaries/tool-linux-x64" x64 glibc
  write_fake_elf "$scratch/pack/binaries/tool-linux-x64-static" x64 static
  write_fake_elf "$scratch/pack/binaries/tool-linux-arm64" arm64 glibc
  write_fake_elf "$scratch/pack/binaries/tool-linux-arm64-static" arm64 static
  printf '#!/bin/sh\ncase "$1" in\n  -s) echo FreeBSD ;;\n  -m) echo amd64 ;;\n  *) exit 1 ;;\nesac\n' | place "$bin/uname" 755
}
pack_tool() {
  run env PATH="$bin:$PATH" sh "$scratch/pack/scripts/pack.sh" tool --binaries "$scratch/pack/binaries" --dry-run
}
pack_fixture
write_fake_elf "$scratch/pack/binaries/tool-linux-x64" x64 static
write_fake_elf "$scratch/pack/binaries/tool-linux-x64-static" x64 glibc
pack_tool
same "swapped glibc program" "$status" 1
has "swapped glibc program" "$told" "tool-linux-x64 is the glibc program of linux-x64, but has no PT_INTERP program header"
pack_fixture
write_fake_elf "$scratch/pack/binaries/tool-linux-x64-static" x64 glibc
pack_tool
same "swapped static program" "$status" 1
has "swapped static program" "$told" "tool-linux-x64-static is the static program of linux-x64, but has a PT_INTERP program header"
pack_fixture
rm -f "$scratch/pack/binaries/tool-linux-x64-static"
pack_tool
same "partial Linux binaries" "$status" 1
has "partial Linux binaries" "$told" "holds only part of the linux-x64 programs; it needs tool-linux-x64 tool-linux-x64-static"
pack_fixture
printf '\000\020\000\000\000\000\000\000' | dd of="$scratch/pack/binaries/tool-linux-x64" bs=1 seek=32 conv=notrunc 2>/dev/null
pack_tool
same "program headers outside the first 4096 bytes" "$status" 1
has "program headers outside the first 4096 bytes" "$told" "tool-linux-x64 has program headers outside its first 4096 bytes"
rm "$bin/uname"

it "keeps the editor schemas at the addresses that configurations name"
for case in argus:questions ariadne:pack atlas:profiles hydra:profiles sisyphus:units; do
  holds "the schema of ${case%:*}" "pkg/${case%:*}/schema.json" --arg key "${case#*:}" '.properties | has($key)'
done
for unit in ariadne atlas hydra sisyphus; do holds "the address of $unit" "pkg/$unit/schema.json" --arg id "$develop/pkg/$unit/schema.json" '.["$id"] == $id'; done
has "the comment for atlas" "$(jq -r '.["$comment"]' pkg/atlas/schema.json)" "$develop/pkg/atlas/schema.json"
has "the comment for hydra" "$(jq -r '.["$comment"]' pkg/hydra/schema.json)" "$develop/pkg/hydra/schema.json"
has "the comment for ariadne" "$(jq -r '.["$comment"]' pkg/ariadne/schema.json)" "$develop/pkg/ariadne/schema.json"
holds "the draft of ariadne" pkg/ariadne/schema.json '.["$schema"] == "http://json-schema.org/draft-07/schema#"'
has "what atlas writes" "$(cat pkg/atlas/src/domain/config.blood)" "pub const SCHEMA_URL: str = \"$develop/pkg/atlas/schema.json\""
has "what sis writes" "$(cat pkg/sisyphus/src/services/config/config.blood)" "pub const SCHEMA_URL: str = \"$develop/pkg/sisyphus/schema.json\""
has "what ari writes" "$(cat pkg/ariadne/src/domain/formats/config.blood)" "SCHEMA_URL: str = \"$develop/pkg/ariadne/schema.json\""
holds "this repository" "$config" --arg id "$develop/pkg/sisyphus/schema.json" '.["$schema"] == $id'

it "ships the file that the service definitions of Hydra 2 start, and it stands for the program"
holds "the package" pkg/hydra/npm/hydra/package.json '.files | index("dist/cli.js") != null'
has "release.conf" "$(cat pkg/hydra/release.conf)" "npm/hydra/service-entry.js:dist/cli.js"
run sh pkg/hydra/scripts/entry-test.sh "$node" node
same "entry-test.sh with [$told]" "$status" 0

it "keeps the Unicode tables of ariadne as they were generated"
tables=0
for table in pkg/ariadne/src/domain/text/*_tables.blood; do
  tables=$((tables + 1))
  same "$table" "$(tail -n +6 "$table" | shasum -a 256 | cut -d " " -f 1)" "$(sed -n "s,^// SHA-256 of what follows: ,,p" "$table")"
done
same "tables" "$tables" 4

it "lets ariadne wait and change files through the functions of its platform/ only"
# A wait of std.sys hears no signal, and its file calls give other modes or reach wider than ari's own.
waits='std\.sys\.(Clock\.sleep|Process\.(run|spawn)[[:alnum:]_]*|spawn_io|Fs\.[[:alnum:]_]*lock[[:alnum:]_]*|read_fd[[:alnum:]_]*)\(|std\.sys\.Stdio\.read_[[:alnum:]_]+\('
writes='std\.sys\.Fs\.(write(_text|_atomic[[:alnum:]_]*|_durable[[:alnum:]_]*|_os)?|remove[[:alnum:]_]*|make_dir_all|create_dir[[:alnum:]_]*)\('
forbidden() { (cd "$1" && find . -name '*.blood' ! -name '*_tests.blood' ! -path './platform/*' ! -path './testing/*' -exec grep -nHE "$waits|$writes" {} +) || :; }
same "calls outside platform/" "$(forbidden pkg/ariadne/src)" ""
for call in 'std.sys.Clock.sleep(1)' 'std.sys.Process.run_status(c)' 'std.sys.spawn_io(c)' 'std.sys.Fs.try_lock(f)' 'std.sys.Stdio.read_all()' 'std.sys.Fs.write(p, b)' 'std.sys.Fs.remove(p)'; do
  printf '    %s\n' "$call" | place "$scratch/rule/services/one.blood"
  same "a file with $call" "$(forbidden "$scratch/rule")" "./services/one.blood:1:    $call"
done

finish
