import { isAbsolute } from "node:path";
import { BUN_RUNTIME_FLAGS, SERVICE_PATH, type ToolchainLayout, toolchainLayout } from "./layout";
import { APPLE_CONTAINER_SIGNER, type ToolchainArtefact, type ToolchainPins } from "./pins";

export type InstallScriptOptions = { group: string; pins: ToolchainPins; stage: string };

export class InstallScriptError extends Error {
  readonly _tag = "InstallScriptError";

  constructor(
    readonly option: string,
    detail: string,
  ) {
    super(`${option} ${detail}`);
    this.name = "InstallScriptError";
  }
}

export const QUARANTINE_ATTRIBUTE = "com.apple.quarantine";

const GROUP_NAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/;
const CONTROL_CHARACTERS = /\p{Cc}/u;
const ROOT_GROUPS: ReadonlySet<string> = new Set(["wheel", "admin", "staff", "everyone"]);
const SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
const UNTAR = "tar --no-same-owner --no-same-permissions -xzf";
const DIGEST_BITS: Record<ToolchainArtefact["algorithm"], number> = { sha256: 256, sha512: 512 };

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export function checkInstallOptions(options: { group: string; stage: string }): void {
  if (!isAbsolute(options.stage) || CONTROL_CHARACTERS.test(options.stage)) {
    throw new InstallScriptError("--stage", "must be an absolute path without control characters");
  }
  if (!GROUP_NAME.test(options.group)) throw new InstallScriptError("--group", "must be a group name");
  if (ROOT_GROUPS.has(options.group)) {
    throw new InstallScriptError(
      "--group",
      `must be the group of the fleet account that runs macOS VMs, not ${options.group}, which would let every member run softnet as root`,
    );
  }
}

export function renderWrapper(layout: ToolchainLayout = toolchainLayout()): string {
  const runtime = [layout.bun, ...BUN_RUNTIME_FLAGS, layout.cli].map(shellQuote).join(" ");
  return [
    "#!/bin/sh",
    "set -eu",
    'if [ "$(/usr/bin/id -u)" = 0 ]; then',
    '  echo "hydra: run hydra as a fleet account; the host daemon runs from its LaunchDaemon" >&2',
    "  exit 1",
    "fi",
    "home=$(/usr/bin/id -P | /usr/bin/cut -d : -f 9)",
    'case "$home" in',
    "  /*) ;;",
    '  *) echo "hydra: this account has no home directory in its directory entry" >&2; exit 1 ;;',
    "esac",
    "cd /",
    `exec /usr/bin/env -i PATH=${shellQuote(SERVICE_PATH.join(":"))} HOME="$home" HYDRA_HOME="$home/.hydra" TART_NO_AUTO_PRUNE=1 TERM="\${TERM:-dumb}" ${runtime} "$@"`,
    "",
  ].join("\n");
}

export function renderInstallScript(
  options: InstallScriptOptions,
  layout: ToolchainLayout = toolchainLayout(),
): string {
  checkInstallOptions(options);
  const { bun, container, hydra, softnet, tart } = options.pins;
  const prefix = layout.prefix;
  const containerPkg = `"$work/${container.file}"`;
  return [
    "#!/bin/sh",
    "set -eu",
    "umask 022",
    `PATH=${SYSTEM_PATH}`,
    "export PATH",
    "cd /",
    "",
    `prefix=${shellQuote(prefix)}`,
    `stage=${shellQuote(options.stage)}`,
    `group=${shellQuote(options.group)}`,
    `container_root=${shellQuote(layout.containerRoot)}`,
    "",
    'fail() { echo "hydra toolchain: $*" >&2; exit 1; }',
    "",
    "trusted_dir() {",
    '  [ -e "$1" ] || return 0',
    '  { [ -d "$1" ] && [ ! -L "$1" ]; } || fail "$1 is not a directory"',
    '  [ "$(stat -f %u "$1")" = 0 ] || fail "$1 is not owned by root"',
    '  case "$(stat -f %03Lp "$1")" in',
    '    ?[2367]? | ??[2367]) fail "$1 is writable by its group or by other users" ;;',
    "  esac",
    "}",
    "",
    "take() {",
    '  file="$stage/$1"',
    '  { [ -f "$file" ] && [ ! -L "$file" ]; } || fail "$file is missing or not a regular file"',
    `  if xattr -p ${QUARANTINE_ATTRIBUTE} "$file" >/dev/null 2>&1; then`,
    `    fail "$file carries ${QUARANTINE_ATTRIBUTE}; download it again with curl and check where it came from"`,
    "  fi",
    '  cat "$file" > "$work/$1"',
    '  actual=$(shasum -a "$3" "$work/$1" | cut -d " " -f 1)',
    '  [ "$actual" = "$2" ] || fail "$1 has SHA-$3 $actual, expected $2"',
    "}",
    "",
    '[ "$(id -u)" = 0 ] || fail "run this script as root"',
    '{ [ "$(uname -s)" = Darwin ] && [ "$(uname -m)" = arm64 ]; } || fail "this toolchain is for macOS on Apple silicon"',
    'dscl . -read "/Groups/$group" PrimaryGroupID >/dev/null 2>&1 || fail "the group $group does not exist"',
    '{ [ -d "$stage" ] && [ ! -L "$stage" ]; } || fail "$stage is not a directory"',
    'for dir in / /opt "$prefix" "$prefix/bin" "$prefix/lib" "$prefix/etc" "$container_root" "$container_root/bin"; do trusted_dir "$dir"; done',
    "",
    'install -d -o root -g wheel -m 0755 "$prefix" "$prefix/bin" "$prefix/lib" "$prefix/lib/hydra" "$prefix/etc"',
    'work=$(mktemp -d "$prefix/.install.XXXXXX")',
    "trap 'rm -rf \"$work\"' EXIT",
    "",
    ...[bun, container, tart, softnet, hydra].map(
      (artefact) => `take ${shellQuote(artefact.file)} ${artefact.digest} ${DIGEST_BITS[artefact.algorithm]}`,
    ),
    "",
    `echo "Checking the signature of Apple container ${container.version}"`,
    `pkgutil --check-signature ${containerPkg} > "$work/signature" || fail "${container.file} is not validly signed"`,
    `grep -q -F 'signed by a developer certificate issued by Apple for distribution' "$work/signature" || fail "${container.file} is not signed for distribution"`,
    `grep -q -F ${shellQuote(APPLE_CONTAINER_SIGNER)} "$work/signature" || fail "${container.file} is not signed by Apple's container team"`,
    "",
    `echo "Installing Bun ${bun.version}"`,
    'mkdir "$work/bun"',
    `unzip -q "$work/${bun.file}" -d "$work/bun"`,
    'install -o root -g wheel -m 0755 "$work/bun/bun-darwin-aarch64/bun" "$prefix/bin/bun"',
    "",
    `echo "Installing hydra ${hydra.version}"`,
    'mkdir "$work/hydra"',
    `${UNTAR} "$work/${hydra.file}" -C "$work/hydra"`,
    '[ -f "$work/hydra/package/dist/cli.js" ] || fail "the hydra package holds no dist/cli.js"',
    `rm -rf "$prefix/lib/hydra/${hydra.version}"`,
    `mv "$work/hydra/package" "$prefix/lib/hydra/${hydra.version}"`,
    "cat > \"$work/wrapper\" <<'HYDRA_WRAPPER'",
    renderWrapper(layout).trimEnd(),
    "HYDRA_WRAPPER",
    'install -o root -g wheel -m 0755 "$work/wrapper" "$prefix/bin/hydra"',
    "",
    `echo "Installing Tart ${tart.version}"`,
    'mkdir "$work/tart"',
    `${UNTAR} "$work/${tart.file}" -C "$work/tart"`,
    '[ -x "$work/tart/tart.app/Contents/MacOS/tart" ] || fail "the Tart archive holds no tart.app"',
    'rm -rf "$prefix/tart.app"',
    'mv "$work/tart/tart.app" "$prefix/tart.app"',
    'ln -sfh "$prefix/tart.app/Contents/MacOS/tart" "$prefix/bin/tart"',
    "",
    'chown -R root:wheel "$prefix/bin" "$prefix/lib" "$prefix/etc" "$prefix/tart.app"',
    'chmod -R go-w "$prefix/bin" "$prefix/lib" "$prefix/etc" "$prefix/tart.app"',
    'chmod -R -N "$prefix" 2>/dev/null || true',
    "",
    `echo "Installing softnet ${softnet.version} for the group $group"`,
    'mkdir "$work/softnet"',
    `${UNTAR} "$work/${softnet.file}" -C "$work/softnet"`,
    '{ [ -f "$work/softnet/softnet" ] && [ ! -L "$work/softnet/softnet" ]; } || fail "the softnet archive holds no softnet"',
    'install -o root -g "$group" -m 4750 "$work/softnet/softnet" "$prefix/bin/softnet"',
    "",
    `echo "Installing Apple container ${container.version}"`,
    `installer -pkg ${containerPkg} -target /`,
    "",
    `if find "$prefix" -xattrname ${QUARANTINE_ATTRIBUTE} | grep -q .; then fail "a file under $prefix carries ${QUARANTINE_ATTRIBUTE}"; fi`,
    "",
    'echo "Recording checksums in $prefix/etc/toolchain.sha256"',
    "{",
    '  find "$prefix/bin" "$prefix/lib" "$prefix/tart.app" -type f -exec shasum -a 256 {} +',
    `  pkgutil --payload-files ${containerPkg} | sed -n 's|^\\./||p' | while IFS= read -r entry; do`,
    '    path="$container_root/$entry"',
    '    if [ -f "$path" ] && [ ! -L "$path" ]; then shasum -a 256 "$path"; fi',
    "  done",
    '} > "$work/manifest"',
    'install -o root -g wheel -m 0644 "$work/manifest" "$prefix/etc/toolchain.sha256"',
    "",
    'for dir in / /opt "$prefix" "$prefix/bin" "$prefix/lib" "$prefix/etc" "$container_root" "$container_root/bin"; do trusted_dir "$dir"; done',
    `echo "Installed. Run ${layout.hydra} toolchain verify as each fleet's account."`,
    "",
  ].join("\n");
}
