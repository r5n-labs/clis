import { describe, expect, test } from "bun:test";
import type { CommitInfo } from "../../src/domain/Commit";
import type { StoneData, StoneJson } from "../../src/domain/Stone";
import { Stone } from "../../src/domain/Stone";

const makeCommit = (hash: string, message: string): CommitInfo => ({
  hash,
  message,
  packages: [],
  subject: `feat: ${message}`,
  type: "feat",
});

const baseData: StoneData = {
  commits: [makeCommit("abc1234", "add core feature")],
  dependency: ["@app/deps"],
  description: "Initial release",
  major: ["@app/core"],
  message: "release v1.0.0",
  minor: ["@app/utils"],
  patch: ["@app/cli"],
  snapshot: ["@app/snapshot"],
  tag: "alpha",
};

describe("Stone.create()", () => {
  test("generates sequential ID with UUID suffix", () => {
    const stone = Stone.create(baseData, 0);
    expect(stone.id).toMatch(/^0001-[a-f0-9]{8}$/);

    const stone42 = Stone.create(baseData, 42);
    expect(stone42.id).toMatch(/^0043-[a-f0-9]{8}$/);
  });

  test("stores packages correctly by bump type", () => {
    const stone = Stone.create(baseData);

    expect(stone).toMatchObject({
      dependency: ["@app/deps"],
      description: "Initial release",
      major: ["@app/core"],
      message: "release v1.0.0",
      minor: ["@app/utils"],
      patch: ["@app/cli"],
      snapshot: ["@app/snapshot"],
      tag: "alpha",
    });
  });
});

describe("Stone.fromJson() / toJson()", () => {
  test.each(["major", "minor", "patch", "dependency", "snapshot"])(
    "rejects a scalar %s field rather than treating its characters as packages",
    (bump) => {
      const json = JSON.parse(JSON.stringify({ id: "invalid-shape", message: "Invalid", [bump]: "@fixture/pkg" }));
      expect(() => Stone.fromJson(json)).toThrow(`Invalid ${bump} packages`);
    },
  );

  test.each([null, ["valid", 42], { name: "pkg" }].map((packages) => ({ packages })))(
    "rejects malformed package lists: %p",
    ({ packages }) => {
      const json = JSON.parse(JSON.stringify({ id: "invalid-shape", message: "Invalid", patch: packages }));
      expect(() => Stone.fromJson(json)).toThrow("Invalid patch packages");
    },
  );

  test.each(["0", "01", "beta.4", "with space", "", null, false, []].map((tag) => ({ tag })))(
    "rejects unsupported snapshot tags read from stone JSON: %p",
    ({ tag }) => {
      const json = JSON.parse(JSON.stringify({ id: "invalid-snapshot", message: "Snapshot", snapshot: ["pkg"], tag }));
      expect(() => Stone.fromJson(json)).toThrow("Invalid prerelease tag");
    },
  );

  test("roundtrip preserves all data", () => {
    const original = Stone.create(baseData, 5);
    const restored = Stone.fromJson(original.toJson());

    expect(restored).toMatchObject({
      commits: original.commits,
      dependency: original.dependency,
      description: original.description,
      id: original.id,
      major: original.major,
      message: original.message,
      minor: original.minor,
      patch: original.patch,
      snapshot: original.snapshot,
      tag: original.tag,
    });
  });

  test("handles missing optional fields (no snapshot, no commits)", () => {
    const stone = Stone.fromJson({ id: "0001-deadbeef", message: "minimal stone" });

    expect(stone).toMatchObject({
      commits: undefined,
      dependency: [],
      description: undefined,
      id: "0001-deadbeef",
      major: [],
      message: "minimal stone",
      minor: [],
      patch: [],
      snapshot: [],
      tag: undefined,
    });
  });
});

describe("Stone.fromJson() validation", () => {
  test("rejects a stone without a message instead of releasing 'undefined'", () => {
    const json = { id: "0001-nomsg", patch: ["pkg-a"] } as unknown as StoneJson;

    expect(() => Stone.fromJson(json)).toThrow("Invalid message in stone 0001-nomsg");
  });

  test("rejects commits that are not commit records", () => {
    const json = { commits: [{ hash: "abc1234" }], id: "0001-commits", message: "fix" } as unknown as StoneJson;

    expect(() => Stone.fromJson(json)).toThrow("Invalid commits in stone 0001-commits");
  });

  test("rejects a description that is not a string", () => {
    const json = { description: 42, id: "0001-desc", message: "fix" } as unknown as StoneJson;

    expect(() => Stone.fromJson(json)).toThrow("Invalid description in stone 0001-desc");
  });
});

describe("Stone.merge()", () => {
  test("merges two stones with non-overlapping packages", () => {
    const stoneA = Stone.create({ major: ["@app/core"], message: "stone A", minor: ["@app/utils"] });
    const stoneB = Stone.create({ dependency: ["@app/deps"], message: "stone B", patch: ["@app/cli"] });

    const { stone, conflicts } = Stone.merge([stoneA, stoneB], "merged");

    expect(conflicts).toEqual([]);
    expect(stone).toMatchObject({
      dependency: ["@app/deps"],
      major: ["@app/core"],
      message: "merged",
      minor: ["@app/utils"],
      patch: ["@app/cli"],
    });
  });

  test("detects conflicts when same package at different bump levels", () => {
    const stoneA = Stone.create({ message: "stone A", minor: ["@app/core"] });
    const stoneB = Stone.create({ message: "stone B", patch: ["@app/core"] });

    const { conflicts } = Stone.merge([stoneA, stoneB], "merged");

    expect(conflicts).toContain("@app/core");
  });

  test("resolves conflicts using higherBump (major wins over minor)", () => {
    const stoneA = Stone.create({ message: "stone A", minor: ["@app/core"] });
    const stoneB = Stone.create({ major: ["@app/core"], message: "stone B" });

    const { stone, conflicts } = Stone.merge([stoneA, stoneB], "merged");

    expect(conflicts).toContain("@app/core");
    expect(stone.major).toContain("@app/core");
    expect(stone.minor).not.toContain("@app/core");
  });

  test("keeps Snapshot packages during merge", () => {
    const stoneA = Stone.create({ message: "stone A", snapshot: ["@app/snapshot-pkg"] });
    const stoneB = Stone.create({ message: "stone B", patch: ["@app/cli"] });

    const { stone, errors } = Stone.merge([stoneA, stoneB], "merged");

    expect(stone.snapshot).toEqual(["@app/snapshot-pkg"]);
    expect(stone.allPackages).toContain("@app/snapshot-pkg");
    expect(errors).toEqual([]);
  });

  test("reports an error when one package is both a snapshot and a normal release", () => {
    const stoneA = Stone.create({ message: "stone A", snapshot: ["@app/core"] });
    const stoneB = Stone.create({ message: "stone B", patch: ["@app/core"] });

    const { errors } = Stone.merge([stoneA, stoneB], "merged");

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("@app/core");
    expect(() => Stone.mergeAll([stoneA, stoneB])).toThrow("Pending stones conflict");
  });

  test("merges descriptions from both stones", () => {
    const stoneA = Stone.create({ description: "Description A", message: "A" });
    const stoneB = Stone.create({ description: "Description B", message: "B" });

    const { stone } = Stone.merge([stoneA, stoneB], "merged");

    expect(stone.description).toBe("Description A\n\nDescription B");
  });

  test("deduplicates commits", () => {
    const commit1 = makeCommit("aaa1111", "first");
    const commit2 = makeCommit("bbb2222", "second");

    const stoneA = Stone.create({ commits: [commit1, commit2], message: "A" });
    const stoneB = Stone.create({ commits: [commit2], message: "B" });

    const { stone } = Stone.merge([stoneA, stoneB], "merged");

    const hashes = stone.commits?.map((c) => c.hash) ?? [];
    expect(hashes).toEqual(["aaa1111", "bbb2222"]);
  });

  test("unions the package attribution of a duplicated commit", () => {
    const stoneA = Stone.create({
      commits: [{ ...makeCommit("aaa1111", "shared"), packages: ["@app/core"] }],
      message: "A",
    });
    const stoneB = Stone.create({
      commits: [{ ...makeCommit("aaa1111", "shared"), packages: ["@app/cli"] }],
      message: "B",
    });

    const { stone } = Stone.merge([stoneA, stoneB], "merged");

    expect(stone.commits).toHaveLength(1);
    expect(stone.commits?.[0]?.packages).toEqual(["@app/core", "@app/cli"]);
  });

  test("reports an error when tags conflict", () => {
    const stoneA = Stone.create({ message: "A", patch: ["@app/core"], tag: "alpha" });
    const stoneB = Stone.create({ message: "B", patch: ["@app/cli"], tag: "beta" });

    const { errors } = Stone.merge([stoneA, stoneB], "merged");

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("alpha");
    expect(errors[0]).toContain("beta");
    expect(() => Stone.mergeAll([stoneA, stoneB])).toThrow("Pending stones conflict");
  });

  test("reports an error when a tagged stone is merged with an untagged one", () => {
    const stoneA = Stone.create({ message: "A", patch: ["@app/core"], tag: "beta" });
    const stoneB = Stone.create({ message: "B", patch: ["@app/cli"] });

    const { errors } = Stone.merge([stoneA, stoneB], "merged");

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("no tag");
  });

  test("a stone emptied by config.ignore does not constrain the prerelease tag", () => {
    const stoneA = Stone.create({ message: "A", patch: ["@app/core"], tag: "beta" });
    const stoneB = Stone.create({ message: "B" });

    const { errors, stone } = Stone.merge([stoneA, stoneB], "merged");

    expect(errors).toEqual([]);
    expect(stone.tag).toBe("beta");
  });

  test("accepts a homogeneous tag across every stone", () => {
    const stoneA = Stone.create({ message: "A", patch: ["@app/core"], tag: "beta" });
    const stoneB = Stone.create({ message: "B", patch: ["@app/cli"], tag: "beta" });

    const { stone, errors } = Stone.merge([stoneA, stoneB], "merged");

    expect(errors).toEqual([]);
    expect(stone.tag).toBe("beta");
  });
});

describe("Stone.mergeAll()", () => {
  test("normalises a single stone that lists one package twice", () => {
    const stone = Stone.mergeAll([Stone.create({ major: ["@app/core"], message: "A", patch: ["@app/core"] })]);

    expect(stone.major).toEqual(["@app/core"]);
    expect(stone.patch).toEqual([]);
    expect(stone.allPackages).toEqual(["@app/core"]);
  });

  test("keeps a lone snapshot stone intact", () => {
    const stone = Stone.mergeAll([Stone.create({ message: "A", snapshot: ["@app/core"] })]);

    expect(stone.snapshot).toEqual(["@app/core"]);
  });
});

describe("stone.isEmpty", () => {
  test("returns true for a stone with no packages", () => {
    const stone = Stone.create({ message: "empty" });
    expect(stone.isEmpty).toBe(true);
  });

  test("returns false for a stone with packages", () => {
    const stone = Stone.create({ message: "has stuff", patch: ["@app/cli"] });
    expect(stone.isEmpty).toBe(false);
  });
});

describe("stone.allPackages", () => {
  test("returns all packages across bump types", () => {
    const all = Stone.create(baseData).allPackages;

    expect(all).toEqual(expect.arrayContaining(["@app/core", "@app/utils", "@app/cli", "@app/deps", "@app/snapshot"]));
    expect(all).toHaveLength(5);
  });
});

describe("stone.affectsPackage()", () => {
  test.each(["@app/core", "@app/utils", "@app/cli", "@app/deps", "@app/snapshot"])(
    "reports %p listed under its bump type",
    (name) => {
      expect(Stone.create(baseData).affectsPackage(name)).toBe(true);
    },
  );

  test("ignores a package the stone does not list", () => {
    expect(Stone.create(baseData).affectsPackage("@app/other")).toBe(false);
  });
});

describe("immutable update methods", () => {
  test("withMessage() returns new stone with updated message, original unchanged", () => {
    const original = Stone.create(baseData);
    const updated = original.withMessage("new message");

    expect(updated).toMatchObject({
      id: original.id,
      major: original.major,
      message: "new message",
      tag: original.tag,
    });
    expect(original.message).toBe("release v1.0.0");
  });

  test.each(["", "   "])("withMessage() rejects the blank message %j", (message) => {
    const original = Stone.create(baseData);

    expect(() => original.withMessage(message)).toThrow(`Invalid message in stone ${original.id}`);
  });
});

describe("Stone.merge() message validation", () => {
  test.each(["", "  \n "])("rejects the blank merged message %j", (message) => {
    const stoneA = Stone.create({ message: "stone A", patch: ["@app/a"] });
    const stoneB = Stone.create({ message: "stone B", patch: ["@app/b"] });

    expect(() => Stone.merge([stoneA, stoneB], message)).toThrow("Invalid message in stone");
  });
});

describe("toJson()", () => {
  test("omits empty arrays via nonEmpty helper", () => {
    const json = Stone.create({ major: ["@app/core"], message: "only major" }).toJson();

    expect(json).toMatchObject({ major: ["@app/core"] });
    expect(json.minor).toBeUndefined();
    expect(json.patch).toBeUndefined();
    expect(json.dependency).toBeUndefined();
    expect(json.snapshot).toBeUndefined();
  });

  test("omits commits when empty or undefined", () => {
    const stone = Stone.create({ message: "no commits" });
    const json = stone.toJson();

    expect(json.commits).toBeUndefined();
  });

  test("includes commits when present", () => {
    const commit = makeCommit("abc1234", "a feature");
    const stone = Stone.create({ commits: [commit], message: "with commits" });
    const json = stone.toJson();

    expect(json.commits).toHaveLength(1);
    expect(json.commits?.[0]?.hash).toBe("abc1234");
  });
});
