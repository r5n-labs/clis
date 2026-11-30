import { describe, expect, test } from "bun:test";
import { estimateTokens } from "../../src/domain/tokens";

describe("estimateTokens", () => {
  test.each([
    ["", 0],
    ["abcd", 1],
    ["abcde", 2],
    ["żó", 1],
    ["żółw", 2],
    ["🧵", 1],
    ["🧵a", 2],
  ])("estimates %j as %i tokens from its UTF-8 bytes", (text, tokens) => {
    expect(estimateTokens(text)).toBe(tokens);
  });
});
