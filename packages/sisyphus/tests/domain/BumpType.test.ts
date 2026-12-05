import { describe, expect, test } from "bun:test";

import { BUMP_ORDER, BumpType, higherBump } from "../../src/domain/BumpType";

describe("higherBump", () => {
  test.each([
    [BumpType.Major, BumpType.Minor],
    [BumpType.Minor, BumpType.Patch],
    [BumpType.Patch, BumpType.Dependency],
    [BumpType.Dependency, BumpType.Snapshot],
  ])("%s outranks %s in either argument order", (higher, lower) => {
    expect(higherBump(higher, lower)).toBe(higher);
    expect(higherBump(lower, higher)).toBe(higher);
  });

  test("a tie keeps the tied bump", () => {
    expect(BUMP_ORDER.map((bump) => higherBump(bump, bump))).toEqual([...BUMP_ORDER]);
  });
});
