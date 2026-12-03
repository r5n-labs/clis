import { describe, expect, test } from "bun:test";
import { Exit } from "@r5n/cli-core";
import { Package } from "../../src/domain/Package";
import { getNpmTag, readPublishedPackage, resolveReleaseNpmTag } from "../../src/services/release/npm-registry";

function makePackage(name: string, newVersion: string, isPrivate = false): Package {
  return new Package({ file: `packages/${name}/package.json`, isPrivate, name, newVersion, version: "1.0.0" });
}

describe("getNpmTag", () => {
  test.each(["latest", "next", "beta-1", "release_2026"])("accepts the named dist-tag %s", (tag) => {
    expect(getNpmTag(tag)).toBe(tag);
  });

  test.each(["1.2.3", "v1", "v1.2", "v1.2.x", "x", "bad tag", "@beta"])("rejects %s as a dist-tag", (tag) => {
    expect(() => getNpmTag(tag)).toThrow("Invalid npm dist-tag");
  });
});

describe("resolveReleaseNpmTag", () => {
  test("uses the configured tag for a stable release", () => {
    expect(resolveReleaseNpmTag([makePackage("a", "1.1.0")], "latest")).toBe("latest");
  });

  test("derives the dist-tag from a prerelease version", () => {
    expect(resolveReleaseNpmTag([makePackage("a", "1.1.0-beta.0")], "latest")).toBe("beta");
  });

  test("derives the dist-tag from a snapshot version", () => {
    expect(resolveReleaseNpmTag([makePackage("a", "0.0.0-nightly-20260805120000")], "latest")).toBe("nightly");
  });

  test("keeps one tag when every package shares the channel", () => {
    const packages = [makePackage("a", "1.1.0-rc.0"), makePackage("b", "2.0.0-rc.3")];

    expect(resolveReleaseNpmTag(packages, "latest")).toBe("rc");
  });

  test("rejects a release that mixes stable and prerelease packages", () => {
    const packages = [makePackage("a", "1.1.0"), makePackage("b", "2.0.0-beta.0")];

    expect(() => resolveReleaseNpmTag(packages, "latest")).toThrow("Release mixes npm dist-tags");
  });

  test("ignores private packages when deriving the tag", () => {
    const packages = [makePackage("a", "1.1.0"), makePackage("b", "2.0.0-beta.0", true)];

    expect(resolveReleaseNpmTag(packages, "latest")).toBe("latest");
  });

  test("falls back to the configured tag when nothing is publishable", () => {
    expect(resolveReleaseNpmTag([makePackage("a", "1.1.0-beta.0", true)], "next")).toBe("next");
  });
});

describe("resolveReleaseNpmTag channel extraction", () => {
  test("keeps a hyphenated prerelease tag intact", () => {
    expect(resolveReleaseNpmTag([makePackage("a", "1.0.0-next-major.0")], "latest")).toBe("next-major");
  });

  test("does not collapse two hyphenated channels into one", () => {
    const packages = [makePackage("a", "1.0.0-next-major.0"), makePackage("b", "1.0.0-next-minor.0")];

    expect(() => resolveReleaseNpmTag(packages, "latest")).toThrow("Release mixes npm dist-tags");
  });

  test("rejects a prerelease identifier that is not a valid dist-tag", () => {
    expect(() => resolveReleaseNpmTag([makePackage("a", "2.0.0-v2.0")], "latest")).toThrow(
      "Cannot derive an npm dist-tag",
    );
  });

  test("hints at a valid prerelease identifier instead of release.tag", () => {
    let caught: unknown;
    try {
      resolveReleaseNpmTag([makePackage("a", "2.0.0-v2.0")], "latest");
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Exit);
    expect((caught as Exit).hint).toBe("Use a prerelease identifier that is a valid npm dist-tag (e.g. beta, rc)");
  });

  test("keeps a snapshot suffix on a canonical tag.N prerelease", () => {
    expect(resolveReleaseNpmTag([makePackage("a", "1.0.0-nightly-20260805120000.1")], "latest")).toBe(
      "nightly-20260805120000",
    );
  });

  test.each(["1.0.0-0", "1.0.0-0.beta", "1.0.0--20260805120000"])("rejects %s as a source of a dist-tag", (version) => {
    expect(() => resolveReleaseNpmTag([makePackage("a", version)], "latest")).toThrow("Cannot derive an npm dist-tag");
  });

  test("rejects a version that is not valid SemVer", () => {
    expect(() => resolveReleaseNpmTag([makePackage("a", "not-a-version")], "latest")).toThrow(
      "Cannot derive an npm dist-tag",
    );
  });
});

describe("readPublishedPackage", () => {
  const published = { dist: { integrity: "sha512-abc" }, name: "@fixture/public", version: "1.0.1" };

  test("reads the object document emitted by npm 11 for an exact spec", () => {
    expect(readPublishedPackage(published)).toEqual({
      integrity: "sha512-abc",
      name: "@fixture/public",
      version: "1.0.1",
    });
  });

  test("reads the single-element array emitted by npm 12 for an exact spec", () => {
    expect(readPublishedPackage([published])).toEqual({
      integrity: "sha512-abc",
      name: "@fixture/public",
      version: "1.0.1",
    });
  });

  test("rejects ambiguous, empty or incomplete documents", () => {
    expect(readPublishedPackage([published, published])).toBeUndefined();
    expect(readPublishedPackage([])).toBeUndefined();
    expect(readPublishedPackage(null)).toBeUndefined();
    expect(readPublishedPackage({ name: "@fixture/public", version: "1.0.1" })).toBeUndefined();
    expect(readPublishedPackage({ ...published, dist: { integrity: 1 } })).toBeUndefined();
  });
});
