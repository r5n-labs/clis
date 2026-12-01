import { describe, expect, test } from "bun:test";
import { stableStringify } from "../../src/domain/json";

describe("stableStringify", () => {
  test("sorts keys at every depth, keeps array order and ends with a newline", () => {
    const value = { zeta: [{ b: 1, a: 2 }, "x"], alpha: { y: null, b: true }, mid: "m" };

    expect(stableStringify(value)).toBe(`{
  "alpha": {
    "b": true,
    "y": null
  },
  "mid": "m",
  "zeta": [
    {
      "a": 2,
      "b": 1
    },
    "x"
  ]
}
`);
  });

  test("produces the same bytes for the same state built in any order", () => {
    const left = { history: [{ type: "created", at: "t" }], id: "task", lockHashes: { "b.ts": "2", "a.ts": "1" } };
    const right = { lockHashes: { "a.ts": "1", "b.ts": "2" }, id: "task", history: [{ at: "t", type: "created" }] };

    expect(stableStringify(left)).toBe(stableStringify(right));
  });
});
