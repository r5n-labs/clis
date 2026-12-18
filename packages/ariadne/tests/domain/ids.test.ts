import { describe, expect, test } from "bun:test";
import { slugify, uniqueId } from "../../src/domain/ids";

describe("slugify", () => {
  test.each([
    ["Add profile inheritance", 8, "add-profile-inheritance"],
    ["  Fix: `ari done` crashes -- on CRLF!  ", 8, "fix-ari-done-crashes-on-crlf"],
    ["One two three four five", 3, "one-two-three"],
    ["Zażółć gęślą jaźń", 8, "zazolc-gesla-jazn"],
    ["Straße, Œuvre, Ørsted, İstanbul", 8, "strasse-oeuvre-orsted-istanbul"],
    ["v2 API 404s", 8, "v2-api-404s"],
    ["!!! ???", 8, ""],
    ["日本語のタイトル", 8, ""],
  ])("slugifies %j to at most %i words", (text, maxWords, slug) => {
    expect(slugify(text, maxWords)).toBe(slug);
  });

  test("caps the slug at 64 characters, ending on a whole word where one fits", () => {
    const digest = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    const words = "alpha bravo charlie delta echo foxtrot golf hotel india juliett kilo";

    expect(slugify(`Compare ${digest} with ${digest} after ${digest}`, 8)).toBe("compare");
    expect(slugify(`${digest}ff and more`, 8)).toBe(digest);
    expect(slugify(words, 20)).toBe("alpha-bravo-charlie-delta-echo-foxtrot-golf-hotel-india-juliett");
  });

  test("rejects a non-positive word limit", () => {
    expect(() => slugify("text", 0)).toThrow("slugify needs a positive maxWords, got 0");
  });
});

describe("uniqueId", () => {
  test("appends the first free numeric suffix starting at 2", () => {
    expect(uniqueId("fix-login", [])).toBe("fix-login");
    expect(uniqueId("fix-login", ["fix-login"])).toBe("fix-login-2");
    expect(uniqueId("fix-login", new Set(["fix-login", "fix-login-2", "fix-login-4"]))).toBe("fix-login-3");
  });

  test.each(["agents", "claude", "gemini"])("never names a design or knowledge file %s.md", (base) => {
    expect(uniqueId(base, [])).toBe(`${base}-2`);
  });
});
