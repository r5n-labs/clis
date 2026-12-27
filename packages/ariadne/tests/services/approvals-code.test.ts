import { describe, expect, test } from "bun:test";
import { CODE_ALPHABET, CODE_LENGTH, itemCode } from "../../src/services/approvals/digest";

const VIEW = { kind: "answer", task: "add-the-thing", v: 1 };

function crockford(hex: string): string {
  const bits = [...hex].map((digit) => Number.parseInt(digit, 16).toString(2).padStart(4, "0")).join("");
  return Array.from({ length: CODE_LENGTH }, (_, index) =>
    CODE_ALPHABET.charAt(Number.parseInt(bits.slice(index * 5, index * 5 + 5), 2)),
  ).join("");
}

describe("itemCode", () => {
  test("is the first 40 bits of the SHA-256 of the canonical view in Crockford base32", () => {
    const digest = new Bun.CryptoHasher("sha256").update(`${JSON.stringify(VIEW, null, 2)}\n`).digest("hex");

    expect(CODE_ALPHABET).toBe("0123456789ABCDEFGHJKMNPQRSTVWXYZ");
    expect(itemCode(VIEW)).toBe(crockford(digest));
    expect(itemCode(VIEW)).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  });

  test("does not depend on the order of the keys and changes with any value", () => {
    expect(itemCode({ v: 1, task: "add-the-thing", kind: "answer" })).toBe(itemCode(VIEW));
    expect(itemCode({ ...VIEW, task: "add-the-other-thing" })).not.toBe(itemCode(VIEW));
    expect(itemCode({ ...VIEW, frozen: { contract: "a" } })).not.toBe(itemCode({ ...VIEW, frozen: { contract: "b" } }));
  });
});
