import { describe, expect, test } from "bun:test";
import { Exit } from "@r5n/cli-core";
import { parseSisyphusConfig } from "../../src/commands/config";
import { SISYPHUS_DEFAULT_CONFIG } from "../../src/constants";
import type { ReleaseUnitConfig, SisyphusConfig } from "../../src/types";

const VERSION_PATTERN = '^\\s*version:\\s*"([^"]+)"';

const ATLAS_UNIT: ReleaseUnitConfig = {
  members: [
    "atlas/npm/atlas-darwin-arm64/package.json",
    "atlas/npm/atlas-linux-x64/package.json",
    "atlas/npm/atlas/package.json",
  ],
  prebuilt: {
    command: ["sh", "atlas/scripts/pack.sh"],
    outputs: ["atlas/.build/**"],
    tarballs: "atlas/.build/npm/tarballs",
  },
  root: "atlas",
  versionFiles: [{ path: "atlas/package.blood", pattern: VERSION_PATTERN }],
};

function parseUnits(units: unknown): SisyphusConfig["units"] {
  return parseSisyphusConfig({ ...structuredClone(SISYPHUS_DEFAULT_CONFIG), units } as SisyphusConfig).units;
}

function refusal(units: unknown): Exit {
  try {
    parseUnits(units);
  } catch (error) {
    if (error instanceof Exit) return error;
    throw error;
  }
  throw new Error("Expected the units to be refused");
}

function withUnit(patch: Record<string, unknown>): Record<string, unknown> {
  return { atlas: { ...ATLAS_UNIT, ...patch } };
}

function withPrebuilt(patch: Record<string, unknown>): Record<string, unknown> {
  return withUnit({ prebuilt: { ...ATLAS_UNIT.prebuilt, ...patch } });
}

describe("release unit config", () => {
  test("is optional, so a config without units keeps them undefined", () => {
    expect(parseSisyphusConfig(structuredClone(SISYPHUS_DEFAULT_CONFIG)).units).toBeUndefined();
  });

  test("accepts a unit with members, version files and prebuilt settings", () => {
    expect(parseUnits({ atlas: ATLAS_UNIT, "blood-cli2": { ...ATLAS_UNIT, root: "atlas" } })).toEqual({
      atlas: ATLAS_UNIT,
      "blood-cli2": ATLAS_UNIT,
    });
  });

  test("accepts a prebuilt section without outputs and keeps them undefined", () => {
    const { outputs: _, ...prebuilt } = ATLAS_UNIT.prebuilt;
    expect(parseUnits(withUnit({ prebuilt }))?.atlas?.prebuilt).toEqual(prebuilt);
  });

  test.each<[string, unknown, string]>([
    ["a non-object units", [ATLAS_UNIT], "units must be an object of release units"],
    [
      "an upper-case id",
      { Atlas: ATLAS_UNIT },
      "units.Atlas must be named with lowercase letters, digits and inner hyphens",
    ],
    ["an id with a trailing hyphen", { "atlas-": ATLAS_UNIT }, "units.atlas- must be named"],
    ["a unit that is not an object", { atlas: "atlas" }, "units.atlas must be an object"],
    ["an absolute root", withUnit({ root: "/atlas" }), "units.atlas.root must be a repository-relative directory"],
    ["a root that escapes", withUnit({ root: "atlas/../.." }), "units.atlas.root must be a repository-relative"],
    ["a root with a backslash", withUnit({ root: "atlas\\npm" }), "units.atlas.root must be a repository-relative"],
    ["a root with a trailing slash", withUnit({ root: "atlas/" }), "units.atlas.root must be a repository-relative"],
    ["no members", withUnit({ members: [] }), "units.atlas.members must be a non-empty array of distinct package.json"],
    [
      "a member outside the root",
      withUnit({ members: ["packages/atlas/package.json"] }),
      "units.atlas.members must be a non-empty array of distinct package.json paths under atlas, the launcher last",
    ],
    ["a member that is no manifest", withUnit({ members: ["atlas/npm/atlas/bin/atlas"] }), "units.atlas.members"],
    [
      "a repeated member",
      withUnit({ members: ["atlas/npm/atlas/package.json", "atlas/npm/atlas/package.json"] }),
      "units.atlas.members",
    ],
    ["non-array version files", withUnit({ versionFiles: {} }), "units.atlas.versionFiles must be an array of"],
    [
      "a version file outside the root",
      withUnit({ versionFiles: [{ path: "package.blood", pattern: VERSION_PATTERN }] }),
      "units.atlas.versionFiles[0].path must be a file under atlas",
    ],
    [
      "a pattern without a capture group",
      withUnit({ versionFiles: [{ path: "atlas/package.blood", pattern: "version" }] }),
      "units.atlas.versionFiles[0].pattern must be a regular expression with exactly one capture group",
    ],
    [
      "a pattern with two capture groups",
      withUnit({ versionFiles: [{ path: "atlas/package.blood", pattern: "(version): (.*)" }] }),
      "units.atlas.versionFiles[0].pattern must be a regular expression with exactly one capture group",
    ],
    [
      "a pattern that does not compile",
      withUnit({ versionFiles: [{ path: "atlas/package.blood", pattern: "version: ((" }] }),
      "units.atlas.versionFiles[0].pattern must be a regular expression with exactly one capture group",
    ],
    ["a missing prebuilt section", withUnit({ prebuilt: undefined }), "units.atlas.prebuilt must be an object"],
    ["an empty command", withPrebuilt({ command: [] }), "units.atlas.prebuilt.command must be a non-empty array"],
    ["an empty argument", withPrebuilt({ command: ["sh", ""] }), "units.atlas.prebuilt.command must be a non-empty"],
    [
      "tarballs outside the root",
      withPrebuilt({ tarballs: "dist" }),
      "units.atlas.prebuilt.tarballs must be a directory",
    ],
    [
      "outputs outside the root",
      withPrebuilt({ outputs: ["dist/**"] }),
      "units.atlas.prebuilt.outputs must be an array",
    ],
  ])("refuses %s", (_name, units, message) => {
    const error = refusal(units);
    expect(error.message).toStartWith(message);
    expect(error._tag).toBe("InvalidConfig");
  });
});
