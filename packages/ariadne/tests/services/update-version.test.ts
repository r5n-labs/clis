import { expect, test } from "bun:test";
import { isNewer, isSemver, newestRelease } from "../../src/services/update/version";

const SELECTIONS: readonly (readonly [string, string | null, string | null, string | null])[] = [
  ["0.12.1", "0.13.0", null, "0.13.0"],
  ["0.12.1", "0.12.1", "0.14.0-beta.1", "0.12.1"],
  ["0.12.1", "0.13.0-rc.1", "0.14.0-beta.1", null],
  ["0.12.1", null, "0.14.0-beta.1", null],
  ["0.13.0-beta.1", "0.12.1", "0.13.0-beta.2", "0.13.0-beta.2"],
  ["0.13.0-beta.1", "0.13.0", "0.13.0-beta.2", "0.13.0"],
  ["0.13.0-beta.1", "0.13.0", null, "0.13.0"],
  ["0.13.0-beta.1", null, "not-a-version", null],
];

test.each(SELECTIONS.map((row) => [...row] as const))(
  "running %s with latest %p and next %p offers %p",
  (current, latest, next, expected) => {
    expect(newestRelease(current, { latest, next })).toBe(expected);
  },
);

test("only strict semver versions count, and only a strictly newer one is an update", () => {
  for (const version of ["1.2.3", "0.0.0", "1.2.3-rc.1", "1.2.3+build.5", "10.20.30-alpha.beta+exp.sha"]) {
    expect(isSemver(version), version).toBe(true);
  }
  for (const version of ["1.2", "v1.2.3", "01.2.3", "1.2.3-", "latest", "", "1.2.3 "]) {
    expect(isSemver(version), version).toBe(false);
  }
  expect(isNewer("0.13.0", "0.12.1")).toBe(true);
  expect(isNewer("0.12.1", "0.12.1")).toBe(false);
  expect(isNewer("0.12.0", "0.12.1")).toBe(false);
  expect(isNewer("0.13.0", "0.13.0-beta.1")).toBe(true);
  expect(isNewer(null, "0.12.1")).toBe(false);
});
