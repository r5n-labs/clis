import { describe, expect, test } from "bun:test";
import { SISYPHUS_DEFAULT_CONFIG } from "../../src/constants";
import { BumpType, type CommitInfo, Package, Stone } from "../../src/domain";
import {
  buildReleaseDigest,
  expandSubjectTemplate,
  formatReleaseCommitBody,
  formatVersionList,
} from "../../src/services/release-summary";

const SECTIONS = SISYPHUS_DEFAULT_CONFIG.changelog.sections;

function released(
  name: string,
  version: string,
  newVersion: string,
  options: Partial<ConstructorParameters<typeof Package>[0]> = {},
) {
  return new Package({ file: `packages/${name}/package.json`, name, newVersion, version, ...options });
}

function commit(overrides: Partial<CommitInfo> & Pick<CommitInfo, "hash" | "packages" | "type">): CommitInfo {
  const message = overrides.message ?? `change ${overrides.hash}`;
  return { message, subject: `${overrides.type}: ${message}`, ...overrides };
}

describe("formatVersionList", () => {
  test("lists public packages first, keeps release order inside a tier and counts the rest", () => {
    const packages = [
      released("@app/tools", "0.3.0", "0.4.0", { bump: BumpType.Patch, isPrivate: true }),
      released("@app/cli", "1.0.0", "1.0.1", { bump: BumpType.Patch }),
      released("@app/core", "1.0.0", "2.0.0", { bump: BumpType.Major }),
      released("@app/web", "1.0.0", "1.1.0", { bump: BumpType.Minor }),
      released("@app/docs", "1.0.0", "1.0.1", { bump: BumpType.Patch }),
    ];

    expect(formatVersionList(packages)).toBe("@app/core@2.0.0, @app/web@1.1.0, @app/cli@1.0.1 +2 more");
  });

  test("has no overflow suffix at the limit", () => {
    const packages = [released("@app/a", "1.0.0", "1.1.0"), released("@app/b", "1.0.0", "1.1.0")];

    expect(formatVersionList(packages, 2)).toBe("@app/a@1.1.0, @app/b@1.1.0");
  });
});

describe("expandSubjectTemplate", () => {
  const packages = [released("@app/core", "1.0.0", "1.1.0"), released("@app/cli", "2.0.0", "2.0.1")];

  test.each([
    ["chore(release): {message}", "chore(release): Features; Bug fixes"],
    ["release {packages}", "release @app/core, @app/cli"],
    ["chore(release): {versions}", "chore(release): @app/core@1.1.0, @app/cli@2.0.1"],
  ])("expands %s", (template, expected) => {
    expect(expandSubjectTemplate(template, "Features; Bug fixes", packages)).toBe(expected);
  });

  test("keeps dollar sequences in a stone message literal", () => {
    expect(expandSubjectTemplate("{message}", "fix $& handling", packages)).toBe("fix $& handling");
  });
});

describe("buildReleaseDigest", () => {
  const core = released("@app/core", "1.0.0", "2.0.0", { bump: BumpType.Major });
  const cli = released("@app/cli", "1.0.0", "1.0.1", {
    bump: BumpType.Patch,
    workspaceDependencies: [{ kind: "dependencies", name: "@app/core", specifier: "^1.0.0" }],
  });
  const breaking = commit({
    body: "BREAKING CHANGE: the config file moved\nto a new folder.\n\nMore context.",
    hash: "aaaaaaa",
    message: "move the config",
    packages: ["@app/core", "@app/missing"],
    scope: "core",
    subject: "feat(core)!: move the config",
    type: "feat",
  });
  const feature = commit({
    hash: "bbbbbbb",
    message: "add retries",
    packages: ["@app/core", "@app/cli"],
    type: "feat",
  });
  const fix = commit({
    hash: "ccccccc",
    message: "close the socket",
    packages: ["@app/core"],
    scope: "core",
    type: "fix",
  });
  const stones = [
    Stone.create({ commits: [breaking, feature], major: ["@app/core"], message: "Breaking changes" }),
    Stone.create({ commits: [feature, fix], message: "Bug fixes", patch: ["@app/core"] }),
    Stone.create({ message: "Tidy the readme", patch: ["@app/cli"] }),
  ];

  test("orders groups with breaking changes first and merges a repeated commit once", () => {
    const { groups } = buildReleaseDigest(stones, [core, cli], SECTIONS);

    expect(groups.map((group) => group.heading)).toEqual([
      "Breaking changes",
      "Features",
      "Bug fixes",
      "Other changes",
    ]);
    expect(groups[1]?.changes).toHaveLength(1);
    expect(groups[1]?.changes[0]?.packages).toEqual(["@app/core", "@app/cli"]);
  });

  test("keeps breaking notes as one line and drops packages that are not released", () => {
    const [group] = buildReleaseDigest(stones, [core, cli], SECTIONS).groups;

    expect(group?.changes[0]?.notes).toEqual(["the config file moved to a new folder."]);
    expect(group?.changes[0]?.packages).toEqual(["@app/core"]);
  });

  test("explains why each package is released", () => {
    const { packages } = buildReleaseDigest(stones, [core, cli], SECTIONS);

    expect(packages.map(({ name, reason }) => [name, reason])).toEqual([
      ["@app/core", "3 changes, 1 breaking"],
      ["@app/cli", "2 changes"],
    ]);
  });

  test("names the bumped dependencies of a package that has no change of its own", () => {
    const onlyCore = [Stone.create({ commits: [fix], message: "Bug fixes", patch: ["@app/core"] })];

    const { packages } = buildReleaseDigest(onlyCore, [core, cli], SECTIONS);

    expect(packages.find((pkg) => pkg.name === "@app/cli")?.reason).toBe("updated @app/core");
  });

  test("leaves stones that touch no released package out", () => {
    const stray = Stone.create({ message: "Unrelated", patch: ["@app/other"] });

    expect(buildReleaseDigest([stray], [core], SECTIONS).groups).toEqual([]);
  });
});

describe("formatReleaseCommitBody", () => {
  test("starts with the package list and follows it with the changes under their headings", () => {
    const core = released("@app/core", "1.0.0", "1.1.0", { bump: BumpType.Minor });
    const feature = commit({ hash: "bbbbbbb", message: "add retries", packages: ["@app/core"], type: "feat" });
    const stones = [Stone.create({ commits: [feature], message: "Features", minor: ["@app/core"] })];

    expect(formatReleaseCommitBody(buildReleaseDigest(stones, [core], SECTIONS))).toBe(
      "- @app/core@1.1.0\n\nFeatures\n- add retries [core]",
    );
  });

  test("lists only the packages when nothing changed directly", () => {
    const core = released("@app/core", "1.0.0", "1.0.1");

    expect(formatReleaseCommitBody(buildReleaseDigest([], [core], SECTIONS))).toBe("- @app/core@1.0.1");
  });
});
