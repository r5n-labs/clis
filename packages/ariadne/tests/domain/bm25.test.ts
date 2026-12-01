import { describe, expect, test } from "bun:test";
import { rankBm25, tokenize } from "../../src/domain/bm25";

describe("tokenize", () => {
  test("lower-cases and splits on anything that is not a letter or digit", () => {
    expect(tokenize("Profile-Inheritance: `atlas run` v2, ŻÓŁW_42")).toEqual([
      "profile",
      "inheritance",
      "atlas",
      "run",
      "v2",
      "żółw",
      "42",
    ]);
  });

  test("gives composed and decomposed letters the same tokens", () => {
    expect(tokenize("Żółw ई".normalize("NFD"))).toEqual(tokenize("Żółw ई".normalize("NFC")));
    expect(tokenize("हिन्दी")).toEqual(["हिन्दी"]);
  });

  test("finds no token in emoji and their variation selectors", () => {
    expect(tokenize("\u2764\uFE0F \u26A0\uFE0F done \u2714\uFE0F")).toEqual(["done"]);
    expect(tokenize("1\uFE0F\u20E3 step")).toEqual(["1", "step"]);
  });
});

describe("rankBm25", () => {
  const documents = [
    { id: "cache", text: "Cache keys include the profile name" },
    { id: "profile", text: "Profile inheritance merges the parent profile before the child profile" },
    { id: "release", text: "Release builds run on GitHub-hosted runners" },
    { id: "sync", text: "Profile resolution must stay synchronous" },
  ];

  test("ranks documents by relevance and puts unrelated ones last by id", () => {
    const ranked = rankBm25("profile inheritance", documents);

    expect(ranked.map((entry) => entry.id)).toEqual(["profile", "sync", "cache", "release"]);
    expect(ranked.at(-1)?.score).toBe(0);
  });

  test("weights rare terms above common ones", () => {
    const ranked = rankBm25("synchronous profile", documents);

    expect(ranked[0]?.id).toBe("sync");
  });

  test("breaks ties by id and is independent of document order", () => {
    const twins = [
      { id: "b", text: "same words" },
      { id: "a", text: "same words" },
      { id: "c", text: "other" },
    ];

    expect(rankBm25("words", twins).map((entry) => entry.id)).toEqual(["a", "b", "c"]);
    expect(rankBm25("words", [...twins].reverse())).toEqual(rankBm25("words", twins));
    expect(rankBm25("", twins)).toEqual([
      { id: "a", score: 0 },
      { id: "b", score: 0 },
      { id: "c", score: 0 },
    ]);
  });

  test("handles empty documents and an empty corpus", () => {
    expect(rankBm25("anything", [])).toEqual([]);
    expect(rankBm25("anything", [{ id: "empty", text: "" }])).toEqual([{ id: "empty", score: 0 }]);
  });
});
