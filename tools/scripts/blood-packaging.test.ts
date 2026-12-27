import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

type Manifest = {
  bin?: Record<string, string>;
  cpu?: string[];
  files?: string[];
  libc?: string[];
  name: string;
  optionalDependencies?: Record<string, string>;
  os?: string[];
  version: string;
};

const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const REFERENCE = "atlas";
const UNITS = ["argus", "ariadne", "atlas", "hydra", "sisyphus"];
const WITH_OWN_LAUNCHER = ["ariadne"];
const BINS: Record<string, string[]> = {
  argus: ["argus"],
  ariadne: ["ari", "ariadne"],
  atlas: ["atlas"],
  hydra: ["hydra"],
  sisyphus: ["sis", "sisyphus"],
};
const SETTINGS = ["bin", "budget", "extras", "readme", "reports", "title"];
const OPTIONAL_SETTING = "notices";
const C_SOURCES = "native";
const PLATFORMS = [
  { cpu: ["arm64"], os: ["darwin"], platform: "darwin-arm64" },
  { cpu: ["arm64"], libc: ["glibc"], os: ["linux"], platform: "linux-arm64" },
  { cpu: ["x64"], libc: ["glibc"], os: ["linux"], platform: "linux-x64" },
];
const SCRIPTS = ["build-release.sh", "pack.sh"];
const LAUNCHER_TEST = "launcher-test.sh";
const EXECUTABLE_BITS = 0o111;
const SETTING = /^([a-z]+)="?(.*?)"?$/;
const PACKAGE_VERSION = /^ *version: "([^"]+)"$/m;

const read = (path: string) => readFileSync(join(REPOSITORY_ROOT, path), "utf8");
const manifest = (path: string) => JSON.parse(read(`${path}/package.json`)) as Manifest;
const launcherOf = (unit: string) => `${unit}/npm/${unit}/bin/${unit}`;

function settingsOf(unit: string): Record<string, string> {
  return Object.fromEntries(
    read(`${unit}/release.conf`)
      .trim()
      .split("\n")
      .map((line) => {
        const [, key = "", value = ""] = SETTING.exec(line) ?? [];
        return [key, value];
      }),
  );
}

function extrasOf(settings: Record<string, string>) {
  return (settings.extras ?? "")
    .split(" ")
    .filter(Boolean)
    .map((extra) => {
      const [source = "", place = basename(source)] = extra.split(":");
      return { place, source };
    });
}

function renamed(content: string, title: string, unit: string): string {
  return content.replaceAll("Atlas", title).replaceAll(REFERENCE, unit);
}

describe.each(UNITS)("the npm packaging of %s", (unit) => {
  const settings = settingsOf(unit);
  const launcher = manifest(`${unit}/npm/${unit}`);
  const notices = settings.notices ? [basename(settings.notices)] : [];

  test("has the settings that the shared scripts read, for files that exist", () => {
    const required = Object.keys(settings).filter((key) => key !== OPTIONAL_SETTING);
    expect(required.sort()).toEqual(SETTINGS);
    expect(settings.bin).toBe(unit);
    for (const file of [settings.readme ?? "", ...extrasOf(settings).map(({ source }) => source)])
      expect(existsSync(join(REPOSITORY_ROOT, unit, file)), file).toBe(true);
  });

  test("names the licences of the C sources that it compiles in, if it has any", () => {
    expect(notices.length > 0).toBe(existsSync(join(REPOSITORY_ROOT, unit, C_SOURCES)));
    expect(existsSync(join(REPOSITORY_ROOT, unit, settings.notices ?? ""))).toBe(true);
  });

  test("runs the shared script of the same name for its own packages", () => {
    const shared = WITH_OWN_LAUNCHER.includes(unit) ? SCRIPTS : [...SCRIPTS, LAUNCHER_TEST];
    for (const script of shared) {
      expect(read(`${unit}/scripts/${script}`)).toBe(
        `#!/bin/sh\nset -eu\n\nexec sh "$(dirname -- "$0")/../../tools/blood/${script}" ${unit} "$@"\n`,
      );
    }
  });

  test("has the launcher of atlas under its own names or one of its own, executable", () => {
    const shared = renamed(read(launcherOf(REFERENCE)), settings.title ?? "", unit);
    expect(read(launcherOf(unit)) === shared).toBe(!WITH_OWN_LAUNCHER.includes(unit));
    expect(statSync(join(REPOSITORY_ROOT, launcherOf(unit))).mode & EXECUTABLE_BITS).toBe(EXECUTABLE_BITS);
  });

  test("points every command at the launcher and ships the extra files", () => {
    expect(launcher.bin).toEqual(Object.fromEntries((BINS[unit] ?? []).map((name) => [name, `bin/${unit}`])));
    expect(launcher.files).toEqual(["bin", ...extrasOf(settings).map(({ place }) => place), ...notices]);
  });

  test("pins each platform package to the version of its package.blood", () => {
    const version = PACKAGE_VERSION.exec(read(`${unit}/package.blood`))?.[1] ?? "";
    expect(launcher.version).toBe(version);
    expect(launcher.optionalDependencies).toEqual(
      Object.fromEntries(PLATFORMS.map(({ platform }) => [`@r5n/${unit}-${platform}`, version])),
    );
    for (const { cpu, libc, os, platform } of PLATFORMS) {
      const member = manifest(`${unit}/npm/${unit}-${platform}`);
      expect([member.name, member.version]).toEqual([`@r5n/${unit}-${platform}`, version]);
      expect([member.os, member.cpu, member.libc]).toEqual([os, cpu, libc]);
      expect(member.files).toEqual([`bin/${unit}`, ...notices, "BLOOD_NOTICES.md"]);
      expect(member.bin).toBeUndefined();
    }
  });
});
