#!/bin/sh
set -eu

usage() {
  echo "usage: pack.sh <unit> [--binaries <dir>] [--dry-run]" >&2
  exit 2
}

[ $# -ge 1 ] || usage
unit=$1
shift
binaries=""
dry_run=false
while [ $# -gt 0 ]; do
  case $1 in
    --binaries)
      [ $# -ge 2 ] || usage
      binaries=$2
      shift 2
      ;;
    --dry-run)
      dry_run=true
      shift
      ;;
    *) usage ;;
  esac
done

repository=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
here=$(CDPATH= cd -- "$repository/pkg/$unit" && pwd)
notices=
. "$here/release.conf"
platforms="darwin-arm64 linux-x64 linux-arm64"
stage=$here/.build/npm
version=$(sed -n 's/^ *version: *"\(.*\)" *$/\1/p' "$here/package.blood")

if [ -z "$version" ]; then
  echo "error: no version in $here/package.blood" >&2
  exit 1
fi

json_field() {
  node -e '
    const [file, path] = process.argv.slice(1);
    let value = JSON.parse(require("node:fs").readFileSync(file, "utf8"));
    for (const key of path.split(".")) value = value?.[key];
    process.stdout.write(value === undefined ? "" : String(value));
  ' "$1" "$2"
}

mismatch=false
check_version() {
  found=$(json_field "$1" "$2")
  if [ "$found" != "$version" ]; then
    echo "error: $1 has $2 \"$found\", but pkg/$unit/package.blood has version \"$version\"" >&2
    mismatch=true
  fi
}

check_version "$here/npm/$bin/package.json" version
for platform in $platforms; do
  check_version "$here/npm/$bin/package.json" "optionalDependencies.@r5n/$bin-$platform"
  check_version "$here/npm/$bin-$platform/package.json" version
done
if [ "$mismatch" = true ]; then
  exit 1
fi

host_platform() {
  case "$(uname -s) $(uname -m)" in
    "Darwin arm64") echo darwin-arm64 ;;
    "Linux x86_64") echo linux-x64 ;;
    "Linux aarch64" | "Linux arm64") echo linux-arm64 ;;
    *) echo none ;;
  esac
}

platform_binaries() {
  case $1 in
    darwin-arm64) echo "$bin-darwin-arm64" ;;
    linux-x64) echo "$bin-linux-x64 $bin-linux-x64-static" ;;
    linux-arm64) echo "$bin-linux-arm64 $bin-linux-arm64-static" ;;
  esac
}

header_of() {
  od -An -tx1 -N20 "$1" | tr -d ' \n'
}

expected_header() {
  case $1 in
    darwin-arm64) echo "cffaedfe0c000001" ;;
    linux-x64) echo "7f454c46020101" ;;
    linux-arm64) echo "7f454c46020101" ;;
  esac
}

expected_machine() {
  case $1 in
    darwin-arm64) echo "" ;;
    linux-x64) echo "3e00" ;;
    linux-arm64) echo "b700" ;;
  esac
}

check_binary() {
  header=$(header_of "$2")
  shown=${3:-$2}
  prefix=$(expected_header "$1")
  machine=$(expected_machine "$1")
  case $header in
    "$prefix"*) ;;
    *)
      echo "error: $shown is not a $1 executable" >&2
      exit 1
      ;;
  esac
  if [ -n "$machine" ] && [ "$(printf %s "$header" | cut -c37-40)" != "$machine" ]; then
    echo "error: $shown is not a $1 executable" >&2
    exit 1
  fi
}

elf_has_interp() {
  od -An -v -tu1 -N4096 "$1" | awk '
    { for (i = 1; i <= NF; i++) b[n++] = $i }
    END {
      if (n < 64) { print "short"; exit }
      phoff = 0
      for (i = 0; i < 8; i++) phoff += b[32 + i] * (2 ^ (8 * i))
      phentsize = b[54] + b[55] * 256
      phnum = b[56] + b[57] * 256
      if (phnum == 0) { print 0; exit }
      if (phentsize < 4 || phoff + phentsize * phnum > n) { print "outside"; exit }
      for (e = 0; e < phnum; e++) {
        off = phoff + e * phentsize
        type = b[off] + b[off + 1] * 256 + b[off + 2] * 65536 + b[off + 3] * 16777216
        if (type == 3) { print 1; exit }
      }
      print 0
    }
  '
}

check_linkage() {
  platform=$1
  file=$2
  name=$3
  shown=$4
  case $platform in
    linux-x64 | linux-arm64)
      has=$(elf_has_interp "$file")
      case $has in
        0 | 1) ;;
        outside)
          echo "error: $shown has program headers outside its first 4096 bytes" >&2
          exit 1
          ;;
        *)
          echo "error: $shown is too short for an ELF header" >&2
          exit 1
          ;;
      esac
      case $name in
        *-static)
          if [ "$has" != 0 ]; then
            echo "error: $shown is the static program of $platform, but has a PT_INTERP program header" >&2
            exit 1
          fi
          ;;
        *)
          if [ "$has" != 1 ]; then
            echo "error: $shown is the glibc program of $platform, but has no PT_INTERP program header" >&2
            exit 1
          fi
          ;;
      esac
      ;;
  esac
}

host=$(host_platform)
if [ -n "$binaries" ]; then
  if [ ! -d "$binaries" ]; then
    echo "error: --binaries $binaries is not a directory" >&2
    exit 1
  fi
  binaries=$(CDPATH= cd -P -- "$binaries" && pwd)
  mkdir -p "$stage"
  case "$binaries/" in
    "$(CDPATH= cd -P -- "$stage" && pwd)/"*)
      echo "error: --binaries must be outside $stage, which pack.sh replaces" >&2
      exit 1
      ;;
  esac
fi
rm -rf "$stage"
mkdir -p "$stage/binaries"

found=""
if [ -n "$binaries" ]; then
  for platform in $platforms; do
    needed=$(platform_binaries "$platform")
    present=0
    total=0
    for name in $needed; do
      total=$((total + 1))
      if [ -f "$binaries/$name" ]; then present=$((present + 1)); fi
    done
    if [ "$present" -eq "$total" ]; then
      for name in $needed; do
        cp "$binaries/$name" "$stage/binaries/$name"
      done
      found="$found $platform"
    elif [ "$present" -ne 0 ]; then
      echo "error: $binaries holds only part of the $platform programs; it needs $needed" >&2
      exit 1
    fi
  done
  if [ -z "$found" ]; then
    echo "error: $binaries holds none of $bin-darwin-arm64, $bin-linux-x64, $bin-linux-x64-static, $bin-linux-arm64 and $bin-linux-arm64-static" >&2
    exit 1
  fi
else
  if [ "$host" = none ]; then
    echo "error: cannot build $title for $(uname -s) $(uname -m); pass --binaries <dir>" >&2
    exit 1
  fi
  case $host in
    darwin-arm64)
      sh "$repository/scripts/build-release.sh" "$unit" "$stage/binaries/$bin-darwin-arm64"
      ;;
    linux-x64 | linux-arm64)
      sh "$repository/scripts/build-release.sh" "$unit" "$stage/binaries/$bin-$host"
      sh "$repository/scripts/build-release.sh" "$unit" "$stage/binaries/$bin-$host-static" --static
      ;;
  esac
  found=" $host"
fi

for platform in $found; do
  needed=$(platform_binaries "$platform")
  for name in $needed; do
    file="$stage/binaries/$name"
    source=""
    if [ -n "$binaries" ]; then source="$binaries/$name"; fi
    check_binary "$platform" "$file" "${source:-$file}"
    check_linkage "$platform" "$file" "$name" "${source:-$file}"
    chmod 755 "$file"
    if [ "$platform" = "$host" ]; then
      reported=$("$file" --version)
      if [ "$reported" != "$reports $version" ]; then
        echo "error: the $name binary reports \"$reported\", but the packages are version $version" >&2
        exit 1
      fi
    fi
  done
done

if [ "$dry_run" = false ]; then
  for platform in $platforms; do
    case " $found " in
      *" $platform "*) ;;
      *)
        echo "error: no binaries for $platform; packing needs --binaries <dir> with $bin-darwin-arm64, $bin-linux-x64, $bin-linux-x64-static, $bin-linux-arm64 and $bin-linux-arm64-static" >&2
        exit 1
        ;;
    esac
  done
fi

blood_notices=BLOOD_NOTICES.md
licences=LICENSE
if [ -n "$notices" ]; then
  licences="$licences,$(basename -- "$notices")"
fi
copy_licences() {
  cp "$repository/LICENSE" "$1/LICENSE"
  if [ -n "$notices" ]; then
    cp "$here/$notices" "$1/"
  fi
}

mkdir -p "$stage/$bin/bin"
cp "$here/npm/$bin/package.json" "$stage/$bin/package.json"
cp "$here/npm/$bin/bin/$bin" "$stage/$bin/bin/$bin"
chmod 755 "$stage/$bin/bin/$bin"
cp "$here/$readme" "$stage/$bin/README.md"
launcher_files=
for extra in $extras; do
  case $extra in
    *:*) place=${extra#*:} ;;
    *) place=$(basename -- "$extra") ;;
  esac
  mkdir -p "$(dirname -- "$stage/$bin/$place")"
  cp "$here/${extra%%:*}" "$stage/$bin/$place"
  launcher_files="$launcher_files,$place"
done
copy_licences "$stage/$bin"
packages=$bin

for platform in $platforms; do
  case " $found " in
    *" $platform "*) ;;
    *)
      echo "warning: no binaries for $platform; skipping @r5n/$bin-$platform" >&2
      continue
      ;;
  esac
  dir=$stage/$bin-$platform
  mkdir -p "$dir/bin"
  cp "$here/npm/$bin-$platform/package.json" "$here/npm/$bin-$platform/README.md" "$dir/"
  copy_licences "$dir"
  cp "$repository/scripts/$blood_notices" "$dir/"
  cp "$stage/binaries/$bin-$platform" "$dir/bin/$bin"
  chmod 755 "$dir/bin/$bin"
  case $platform in
    linux-x64 | linux-arm64)
      cp "$stage/binaries/$bin-$platform-static" "$dir/bin/$bin-static"
      chmod 755 "$dir/bin/$bin-static"
      ;;
  esac
  packages="$packages $bin-$platform"
done

npm_config=$stage/npmrc
: > "$npm_config"

describe() {
  node -e '
    const [report, expected, executables] = process.argv.slice(1);
    const parsed = JSON.parse(require("node:fs").readFileSync(report, "utf8"));
    const pack = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
    const files = pack.files.map((file) => file.path).sort().join();
    console.log(`${pack.name}@${pack.version} (${pack.size} bytes packed, ${pack.unpackedSize} unpacked)`);
    for (const file of pack.files) {
      console.log(`  ${file.mode.toString(8).padStart(4, "0")} ${String(file.size).padStart(9)} ${file.path}`);
    }
    const problems = [];
    const wanted = expected.split(",").sort().join();
    if (files !== wanted) problems.push(`files ${files}, expected ${wanted}`);
    for (const executable of executables.split(",")) {
      const binary = pack.files.find((file) => file.path === executable);
      if (!binary || (binary.mode & 0o777) !== 0o755) problems.push(`${executable} is not mode 0755`);
    }
    if (problems.length > 0) {
      console.error(`error: ${pack.name}: ${problems.join("; ")}`);
      process.exit(1);
    }
  ' "$1" "$2" "$3"
}

for package in $packages; do
  report=$stage/$package.pack.json
  if [ "$dry_run" = true ]; then
    set -- --dry-run
  else
    mkdir -p "$stage/tarballs"
    set -- --pack-destination "$stage/tarballs"
  fi
  (cd "$stage/$package" && npm_config_userconfig="$npm_config" npm pack "$@" --json --ignore-scripts --offline >"$report")
  expected="$licences,README.md,bin/$bin,package.json"
  executables="bin/$bin"
  if [ "$package" = "$bin" ]; then
    expected="$expected$launcher_files"
  else
    expected="$expected,$blood_notices"
    case $package in
      "$bin-linux-x64" | "$bin-linux-arm64")
        expected="$expected,bin/$bin-static"
        executables="$executables,bin/$bin-static"
        ;;
    esac
  fi
  describe "$report" "$expected" "$executables"
done

if [ "$dry_run" = true ]; then
  echo "dry run: nothing was packed or published"
else
  echo "tarballs: $stage/tarballs"
fi
