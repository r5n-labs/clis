import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Package } from "../../src/domain/Package";
import { type ChangesetConfig, type ChangesetContent, ChangesetParser } from "../../src/services/ChangesetParser";

const roots: string[] = [];

function fixture(content: string) {
  const root = mkdtempSync(join(tmpdir(), "sisyphus-changeset-"));
  roots.push(root);
  mkdirSync(join(root, ".changeset"));
  writeFileSync(join(root, ".changeset/change.md"), content);
  return new ChangesetParser(root);
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

const changeset = (packages: Record<string, string>, summary: string): ChangesetContent => ({
  filename: "change.md",
  packages,
  summary,
});

describe("ChangesetParser", () => {
  test("preserves every YAML entry and summary horizontal rules", async () => {
    const parser = fixture(`---
"@fixture/double": patch
'@fixture/single': 'minor'
plain: major # breaking change
---
Release all packages

---
More details after the rule.
`);

    const result = await parser.parse();

    expect(result.errors).toEqual([]);
    const changeset = result.changesets[0];
    if (!changeset) throw new Error("Expected a parsed changeset");
    expect(changeset.packages).toEqual({ "@fixture/double": "patch", "@fixture/single": "minor", plain: "major" });
    expect(parser.toStoneData(changeset)).toEqual({
      description: "---\nMore details after the rule.",
      major: ["plain"],
      message: "Release all packages",
      minor: ["@fixture/single"],
      patch: ["@fixture/double"],
    });
  });

  test.each([
    ['---\n"pkg": patch\nMissing closing delimiter', "change.md: its front matter has no closing --- line"],
    ['---\n"pkg": patch\nbroken: [\n---\nSummary', "change.md: its front matter is not valid YAML ("],
    ['---\n"pkg": patch\nother: [minor]\n---\nSummary', "change.md: other has a list instead of a bump type"],
    ['---\n"pkg": 1\n---\nSummary', "change.md: pkg has a number instead of a bump type"],
    ["---\n- pkg\n---\nSummary", "change.md: its front matter must map package names to bump types, not a list"],
    ["---\npatch\n---\nSummary", "change.md: its front matter must map package names to bump types, not a string"],
    ["Summary without front matter\n", "change.md: it does not start with a --- front matter line"],
  ])("rejects malformed frontmatter %j with its reason and no partial package set", async (content, reason) => {
    const result = await fixture(content).parse();
    expect(result.changesets).toEqual([]);
    expect(result.empty).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.startsWith(reason)).toBe(true);
  });

  test.each(["---\n---\n", "---\n---\nNothing to release\n", "---\n{}\n---\n", "---\n# no packages\n---\n"])(
    "reports %j as an empty changeset rather than a broken one",
    async (content) => {
      const result = await fixture(content).parse();
      expect(result).toMatchObject({ changesets: [], empty: ["change.md"], errors: [] });
    },
  );

  test.each([
    { expected: { message: "Migrated from changeset", patch: ["@fixture/core"] }, summary: "" },
    { expected: { message: "Only one line", patch: ["@fixture/core"] }, summary: "Only one line" },
  ])("uses $expected.message as the message without a description or empty bump lists", ({ expected, summary }) => {
    expect(new ChangesetParser().toStoneData(changeset({ "@fixture/core": "patch" }, summary))).toEqual(expected);
  });

  test.each<{ error: string; packages: Record<string, string> }>([
    {
      error: 'Changeset change.md: @fixture/core uses an unsupported bump type "prepatch"',
      packages: { "@fixture/core": "prepatch" },
    },
    {
      error:
        'Changeset change.md: @fixture/core uses an unsupported bump type "prepatch"; @fixture/ui uses an unsupported bump type "none"',
      packages: { "@fixture/core": "prepatch", "@fixture/ok": "patch", "@fixture/ui": "none" },
    },
  ])("rejects every unsupported bump in one error instead of dropping packages: $error", ({ error, packages }) => {
    expect(() => new ChangesetParser().toStoneData(changeset(packages, "Summary"))).toThrow(error);
  });

  describe("config.json", () => {
    function withConfig(config: unknown) {
      const parser = fixture('---\n"@fixture/core": patch\n---\nSummary\n');
      writeFileSync(join(roots.at(-1) ?? "", ".changeset/config.json"), JSON.stringify(config));
      return parser;
    }

    test("reports a wrongly typed field with the file instead of migrating it character by character", async () => {
      const result = await withConfig({ ignore: "@acme/docs" }).parse();

      expect(result.config).toBeNull();
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain(".changeset/config.json: ignore has an unsupported value");
    });

    test("accepts a valid changesets config", async () => {
      const config: ChangesetConfig = {
        access: "public",
        changelog: ["@changesets/cli/changelog", {}],
        commit: false,
        ignore: ["@acme/docs"],
      };

      const result = await withConfig(config).parse();

      expect(result.errors).toEqual([]);
      expect(result.config).toEqual(config);
    });
  });

  describe("workspace context", () => {
    const packages = new Map([
      ["lib", new Package({ file: "packages/lib/package.json", name: "lib", version: "1.0.0" })],
      [
        "app",
        new Package({
          file: "packages/app/package.json",
          name: "app",
          version: "1.0.0",
          workspaceDependencies: [{ kind: "dependencies", name: "lib", specifier: "workspace:*" }],
        }),
      ],
    ]);
    const dependents = { kinds: ["dependencies" as const], updateInternal: "always" as const };

    test("adds the workspace dependents a migrated bump requires", () => {
      const data = new ChangesetParser().toStoneData(changeset({ lib: "patch" }, "Fix lib"), { dependents, packages });

      expect(data.patch).toEqual(["lib"]);
      expect(data.dependency).toEqual(["app"]);
    });

    test("rejects a package that is not in the workspace", () => {
      expect(() =>
        new ChangesetParser().toStoneData(changeset({ missing: "patch" }, "Fix"), { dependents, packages }),
      ).toThrow("Changeset change.md: missing is not a workspace package");
    });
  });
});
