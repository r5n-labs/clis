import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

type Link = { line: number; target: string };

const REPOSITORY_ROOT = resolve(import.meta.dir, "../..");
const REPOSITORY_PREFIX = "https://github.com/r5n-labs/clis/blob/develop/";
const CLIS = ["argus", "atlas", "hydra", "sisyphus"];
const ARIADNE_DOCUMENTS = [
  "ariadne/AGENTS.md",
  "ariadne/docs/changes-from-ts.md",
  "ariadne/src/services/install/AGENTS.md",
  "ariadne/src/services/knowledge/AGENTS.md",
];
const DOCUMENTS = CLIS.flatMap((cli) => [
  `${cli}/README.md`,
  `${cli}/AGENTS.md`,
  ...readdirSync(join(REPOSITORY_ROOT, cli, "docs"))
    .filter((name) => name.endsWith(".md"))
    .map((name) => `${cli}/docs/${name}`),
]).concat(ARIADNE_DOCUMENTS);
const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const INLINE_CODE = /`[^`]*`/g;
const LINK = /\[(?:[^\][]|\[[^\]]*\])*\]\(([^)\s]+)\)/g;
const LINK_TEXT = /\[([^\]]*)\]\([^)]*\)/g;
const NOT_SLUG = /[^\p{L}\p{M}\p{N}\p{Pc} -]/gu;
const EXTERNAL = /^[a-z][a-z0-9+.-]*:/i;
const RETIRED_HYDRA_COMMANDS: Record<string, string> = {
  "alerts set": "hydra alerts <discord|command>",
  "alerts test": "hydra alerts --test",
  create: "hydra start --create",
  "profile default": "hydra profile <name> --default",
  "profile list": "hydra profile",
  "profile remove": "hydra profile <name> --remove",
  reconcile: "hydra cleanup --registrations",
  "service print": "hydra service install --dry-run",
  "service status": "hydra service",
};
const read = (path: string) => readFileSync(join(REPOSITORY_ROOT, path), "utf8");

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

function links(document: string): Link[] {
  return prose(read(document)).flatMap((line, index) =>
    [...line.replace(INLINE_CODE, "").matchAll(LINK)].map((match) => ({ line: index + 1, target: match[1] ?? "" })),
  );
}

function localTarget(document: string, target: string): string | undefined {
  if (target.startsWith(REPOSITORY_PREFIX)) return join(REPOSITORY_ROOT, target.slice(REPOSITORY_PREFIX.length));
  if (EXTERNAL.test(target)) return undefined;
  const path = join(REPOSITORY_ROOT, document);
  return target.startsWith("#") ? `${path}${target}` : resolve(dirname(path), target);
}

function brokenLinks(document: string): string[] {
  return links(document).flatMap(({ line, target }) => {
    const local = localTarget(document, target);
    if (local === undefined) return [];
    const [file = "", anchor] = local.split("#");
    const where = `${document}:${line} ${target}`;
    if (!existsSync(file)) return [`${where}: ${relative(REPOSITORY_ROOT, file)} does not exist`];
    if (anchor === undefined || !file.endsWith(".md")) return [];
    return anchors(file).has(anchor) ? [] : [`${where}: no heading #${anchor} in ${relative(REPOSITORY_ROOT, file)}`];
  });
}

describe("links in the documents of the Blood CLIs", () => {
  test.each(DOCUMENTS)("%s links only to files and headings that exist", (document) => {
    expect(brokenLinks(document)).toEqual([]);
  });

  test("are read, and their anchors are named as GitHub names them", () => {
    for (const cli of CLIS) expect(links(`${cli}/README.md`).length).toBeGreaterThan(0);
    expect(slug("Upgrading from 0.12 or earlier")).toBe("upgrading-from-012-or-earlier");
    expect(slug("start / stop")).toBe("start--stop");
    expect(slug("Tokens and config.sh")).toBe("tokens-and-configsh");
    expect(slug("The `com.apple/hydra` anchor")).toBe("the-comapplehydra-anchor");
  });

  test.each(CLIS)("the README of %s, which npm shows without the repository, has no relative link", (cli) => {
    const isRelative = ({ target }: Link) => !(EXTERNAL.test(target) || target.startsWith("#"));
    expect(links(`${cli}/README.md`).filter(isRelative)).toEqual([]);
  });
});

describe("the commands that hydra retired", () => {
  const retired = Object.entries(RETIRED_HYDRA_COMMANDS);

  test.each(["README.md", "docs/reference.md", "schema.json"])("are not named in hydra/%s", (path) => {
    const text = read(`hydra/${path}`);
    for (const [command] of retired) expect(text).not.toMatch(new RegExp(`hydra ${command}\\b`));
  });

  test.each(retired)("hydra %s stands in hydra/docs/upgrading.md with what replaces it", (command, replacement) => {
    const row = read("hydra/docs/upgrading.md")
      .split("\n")
      .find((line) => line.startsWith(`| \`hydra ${command}`));
    expect(row).toContain(replacement.replace("|", "\\|"));
  });
});
