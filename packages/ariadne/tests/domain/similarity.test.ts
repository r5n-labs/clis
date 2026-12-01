import { describe, expect, test } from "bun:test";
import { similarity } from "../../src/domain/similarity";

describe("similarity", () => {
  test.each([
    ["same text", "same text", 1],
    ["", "", 1],
    ["abc", "xyz", 0],
    ["kitten", "sitting", 1 - 3 / 7],
    ["use the cache", "use the caches", 1 - 1 / 14],
  ])("compares %j with %j symmetrically", (left, right, expected) => {
    expect(similarity(left, right)).toBeCloseTo(expected, 10);
    expect(similarity(right, left)).toBeCloseTo(expected, 10);
  });
});
