import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const PACKAGE_ROOT = resolve(import.meta.dir, "..");
const REPOSITORY_PREFIX = "https://github.com/r5n-labs/clis/blob/develop/packages/hydra/";
const DOCUMENTS = ["README.md", ...readdirSync(join(PACKAGE_ROOT, "docs")).map((name) => `docs/${name}`)].filter(
  (name) => name.endsWith(".md"),
);
const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const INLINE_CODE = /`[^`]*`/g;
const LINK = /\[(?:[^\][]|\[[^\]]*\])*\]\(([^)\s]+)\)/g;
const LINK_TEXT = /\[([^\]]*)\]\([^)]*\)/g;
const NOT_SLUG = /[^\p{L}\p{M}\p{N}\p{Pc} -]/gu;
const EXTERNAL = /^[a-z][a-z0-9+.-]*:/i;

type Link = { line: number; target: string };

function prose(text: string): string[] {
  let fenced = false;
  return text.split("\n").map((line) => {
    if (FENCE.test(line)) {
      fenced = !fenced;
      return "";
    }
    return fenced ? "" : line;
  });
}

function slug(heading: string): string {
  return heading.replace(LINK_TEXT, "$1").toLowerCase().replace(NOT_SLUG, "").replaceAll(" ", "-");
}

function anchors(path: string): Set<string> {
  const seen = new Map<string, number>();
  const found = new Set<string>();
  for (const line of prose(readFileSync(path, "utf8"))) {
    const heading = HEADING.exec(line)?.[2];
    if (heading === undefined) continue;
    const base = slug(heading);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    found.add(count === 0 ? base : `${base}-${count}`);
  }
  return found;
}

function links(path: string): Link[] {
  return prose(readFileSync(path, "utf8")).flatMap((line, index) =>
    [...line.replace(INLINE_CODE, "").matchAll(LINK)].map((match) => ({ line: index + 1, target: match[1] ?? "" })),
  );
}

function localTarget(document: string, target: string): string | undefined {
  if (target.startsWith(REPOSITORY_PREFIX)) return join(PACKAGE_ROOT, target.slice(REPOSITORY_PREFIX.length));
  if (EXTERNAL.test(target)) return undefined;
  const path = join(PACKAGE_ROOT, document);
  return target.startsWith("#") ? `${path}${target}` : resolve(dirname(path), target);
}

function brokenLinks(document: string): string[] {
  return links(join(PACKAGE_ROOT, document)).flatMap(({ line, target }) => {
    const local = localTarget(document, target);
    if (local === undefined) return [];
    const [file = "", anchor] = local.split("#");
    const where = `${document}:${line} ${target}`;
    if (!existsSync(file)) return [`${where}: ${relative(PACKAGE_ROOT, file)} does not exist`];
    if (anchor === undefined || !file.endsWith(".md")) return [];
    return anchors(file).has(anchor) ? [] : [`${where}: no heading #${anchor} in ${relative(PACKAGE_ROOT, file)}`];
  });
}

describe("documentation links", () => {
  test.each(DOCUMENTS)("%s links only to files and headings that exist", (document) => {
    expect(links(join(PACKAGE_ROOT, document)).length).toBeGreaterThan(0);
    expect(brokenLinks(document)).toEqual([]);
  });

  test("reads anchors the way GitHub renders them", () => {
    expect(slug("Upgrading from 0.12 or earlier")).toBe("upgrading-from-012-or-earlier");
    expect(slug("start / stop")).toBe("start--stop");
    expect(slug("Tokens and config.sh")).toBe("tokens-and-configsh");
    expect(slug("The `com.apple/hydra` anchor")).toBe("the-comapplehydra-anchor");
  });
});
