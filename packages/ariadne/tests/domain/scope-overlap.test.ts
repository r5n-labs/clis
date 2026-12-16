import { describe, expect, test } from "bun:test";
import { contentTerms } from "../../src/domain/content-terms";
import { globsMayOverlap, MAX_BRACE_ALTERNATIVES, scopeSpecificity } from "../../src/domain/scope-overlap";

const OVERLAPPING: readonly [string, string][] = [
  ["src/feature/**", "src/**/*.ts"],
  ["src/feature/**", "src/feature/*.ts"],
  ["src/feature/**", "src/*/index.ts"],
  ["src/a.ts", "src/{a,b}.ts"],
  ["src/@(app|lib)/*.ts", "src/app/**/*.ts"],
  ["src/!(legacy)/index.ts", "src/feature/*.ts"],
  ["src/*(a|b).ts", "src/*b.ts"],
  ["src/@(a/b|c)/x.ts", "src/a/b/*.ts"],
  ["[ax]", "*x"],
  ["src/[ab].ts", "src/a.ts"],
  ["src/\\*.ts", "src/*.ts"],
  ["**", "docs/guide.md"],
  ["src/**", "src/**"],
  ["src/*.test.ts", "src/*.ts"],
  ["src/{a,b}/**", "src/b/c.ts"],
  ["packages/*/src/**", "packages/ariadne/**"],
  ["src/{a,{b,c}}.ts", "src/c.ts"],
  ["src/a?c.ts", "src/abc.ts"],
  ["src/@(a|**)/x.ts", "src/a/b/*.ts"],
  ["src/*(**)/x.ts", "src/a/b/*.ts"],
  ["src/@(**)/x.ts", "src/x.ts"],
  ["a[!x]b/c.ts", "a/b/*.ts"],
  ["a[^x]b/c.ts", "a/b/*.ts"],
  ["src/a[!b]c.ts", "src/*/c.ts"],
  ["lib/v[!0-9]x/*.ts", "lib/*/x/*.ts"],
  ["a[.-0]b", "a/*"],
  ["a@([!x])b", "a/*"],
  ["a[]/]b", "*]b"],
  ["src/!*.ts", "src/**/!a.ts"],
  ["src/!*x/y.ts", "src/!ax/*.ts"],
  ["src/!*/y.ts", "src/!a/*.ts"],
  ["src/x**/**/b", "src/xb*"],
  ["src/*x**/**/b", "src/xb*"],
];

const DISJOINT: readonly [string, string][] = [
  ["src/feature/**", "docs/**"],
  ["src/feature/**", "src/other/**"],
  ["*.md", "docs/*.md"],
  ["src/[ab].ts", "src/c.ts"],
  ["src/\\*.ts", "src/a.ts"],
  ["src/*.ts", "src/*.md"],
  ["src/a*.ts", "src/b*.ts"],
  ["src/[ab]x", "src/*y"],
  ["src/{a,b}/**", "src/c/**"],
  ["src/feature/*.ts", "src/feature/x/*.ts"],
  ["src/{a,{b,c}}.ts", "src/d.ts"],
  ["src/[!_]*.ts", "docs/**"],
  ["src/a[b-d]c.ts", "src/*/c.ts"],
  ["a[\\!x]b/c.ts", "a/b/*.ts"],
  ["src/!*.ts", "src/b.md"],
  ["src/!*.ts", "src/a.ts"],
  ["src/**.ts", "src/a/*.ts"],
  ["src/x**/a/b", "src/xb*"],
];

function braces(count: number): string {
  return `{${Array.from({ length: count }, (_, index) => `a${index}`).join(",")}}`;
}

describe("globsMayOverlap", () => {
  test.each(OVERLAPPING)("%s overlaps %s in both directions", (left, right) => {
    expect(globsMayOverlap(left, right)).toBe(true);
    expect(globsMayOverlap(right, left)).toBe(true);
  });

  test.each(DISJOINT)("%s and %s are disjoint in both directions", (left, right) => {
    expect(globsMayOverlap(left, right)).toBe(false);
    expect(globsMayOverlap(right, left)).toBe(false);
  });

  test("expands braces up to the cap and treats a glob past it as overlapping everything", () => {
    const atCap = `x/${braces(MAX_BRACE_ALTERNATIVES)}/y.ts`;
    const pastCap = `x/${braces(MAX_BRACE_ALTERNATIVES + 1)}/y.ts`;
    const product = "x/{a,b}{c,d}{e,f}{g,h}/y.ts";

    expect(globsMayOverlap(atCap, "docs/**")).toBe(false);
    expect(globsMayOverlap(atCap, "x/a3/y.ts")).toBe(true);
    expect(globsMayOverlap(pastCap, "docs/**")).toBe(true);
    expect(globsMayOverlap("docs/**", pastCap)).toBe(true);
    expect(globsMayOverlap(product, "docs/**")).toBe(false);
    expect(globsMayOverlap(`${product.slice(0, -"/y.ts".length)}{i,j}/y.ts`, "docs/**")).toBe(true);
  });

  test("treats a slash that is escaped, inside a class or inside parentheses as overlapping everything", () => {
    expect(globsMayOverlap("src\\/a.ts", "docs/**")).toBe(true);
    expect(globsMayOverlap("src/[/]x", "docs/**")).toBe(true);
    expect(globsMayOverlap("src/@(a/b|c)/x.ts", "docs/**")).toBe(true);
    expect(globsMayOverlap("src/{a.ts", "docs/**")).toBe(true);
  });

  test("reads escaped wildcards and classes literally where they are escaped", () => {
    expect(globsMayOverlap("src/\\[ab\\].ts", "src/a.ts")).toBe(false);
    expect(globsMayOverlap("src/\\[ab\\].ts", "src/*.ts")).toBe(true);
    expect(globsMayOverlap("src/a\\*b*", "src/ab*")).toBe(false);
    expect(globsMayOverlap("src/a\\*b*", "src/a*c")).toBe(true);
  });
});

describe("scopeSpecificity", () => {
  const task = ["src/**"];

  test("ranks a literal path, narrow globs, broad globs and no scope in that order", () => {
    expect(scopeSpecificity(["src/app.ts"], task)).toEqual({ prefix: 2, tier: 0 });
    expect(scopeSpecificity(["src/*.ts"], task)).toEqual({ prefix: 1, tier: 1 });
    expect(scopeSpecificity(["src/feature/**"], task)).toEqual({ prefix: 2, tier: 1 });
    expect(scopeSpecificity(["src/**"], task)).toEqual({ prefix: 1, tier: 2 });
    expect(scopeSpecificity(["src/**.ts"], task)).toEqual({ prefix: 1, tier: 1 });
    expect(scopeSpecificity([], task)).toEqual({ prefix: 0, tier: 3 });
  });

  test("puts root-wide globs in tier 2", () => {
    for (const glob of ["*", "*/*", "**", "*.ts", "**/*.ts"]) {
      expect(scopeSpecificity([glob], task)).toEqual({ prefix: 0, tier: 2 });
    }
  });

  test("works per brace alternative and takes the best alternative that overlaps the task", () => {
    expect(scopeSpecificity(["packages/{a,b}/**"], ["packages/a/x.ts"])).toEqual({ prefix: 2, tier: 1 });
    expect(scopeSpecificity(["{docs/a.md,src/**}"], task)).toEqual({ prefix: 1, tier: 2 });
    expect(scopeSpecificity(["docs/a.md", "src/**"], task)).toEqual({ prefix: 1, tier: 2 });
    expect(scopeSpecificity(["src/{app.ts,lib/**}"], task)).toEqual({ prefix: 2, tier: 0 });
  });

  test("falls back to the best glob overall when no alternative overlaps the task", () => {
    expect(scopeSpecificity(["docs/a.md", "lib/**"], task)).toEqual({ prefix: 2, tier: 0 });
    expect(scopeSpecificity(["lib/*.ts"], [])).toEqual({ prefix: 1, tier: 1 });
  });

  test("ranks a segment that can cross segments as a ** segment", () => {
    expect(scopeSpecificity(["src/a[!x]b/c.ts"], task)).toEqual({ prefix: 1, tier: 2 });
    expect(scopeSpecificity(["src/@(a|**)/c.ts"], task)).toEqual({ prefix: 1, tier: 2 });
    expect(scopeSpecificity(["src/a[b-d]c/x.ts"], task)).toEqual({ prefix: 1, tier: 1 });
  });

  test("ranks a glob that overlaps everything in tier 2 with its literal leading segments", () => {
    expect(scopeSpecificity([`x/${braces(MAX_BRACE_ALTERNATIVES + 1)}/y.ts`], task)).toEqual({ prefix: 1, tier: 2 });
  });
});

describe("contentTerms", () => {
  test("drops short tokens and stop words and sorts the rest without duplicates", () => {
    expect(contentTerms("The docs site build breaks when a heading has no text.")).toEqual([
      "breaks",
      "build",
      "docs",
      "heading",
      "site",
      "text",
    ]);
    expect(contentTerms("Zeta alpha ALPHA of the zeta")).toEqual(["alpha", "zeta"]);
    expect(contentTerms("a an is of to")).toEqual([]);
  });

  test("drops modal verbs and the stems that contractions leave", () => {
    expect(contentTerms("must may might shall don't doesn't didn't isn't aren't won't wouldn't haven't")).toEqual([]);
    expect(contentTerms("The module must export a parser; don't break it.")).toEqual([
      "break",
      "export",
      "module",
      "parser",
    ]);
  });
});
