import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import {
  array,
  banditype,
  boolean,
  type Cast,
  enums,
  fail,
  nullable,
  objectLoose,
  optional,
  record,
  string,
  unknown,
} from "banditypes";
import { BumpType, nonEmpty, type Package, type StoneData } from "../domain";
import { collectDependents, type DependentsOptions } from "./dependency-graph";

const CHANGESET_DIR = ".changeset";
const CONFIG_FILE = "config.json";
const FRONTMATTER_DELIMITER = "---";
const FRONTMATTER_START = 0;
const FRONTMATTER_CONTENT = 1;
const emptyFrontmatterSchema = nullable().or(optional());
const packageMapSchema = banditype((raw) => (Array.isArray(raw) ? fail() : record(unknown())(raw)));
const bumpSchema = string();

function field<T>(name: string, cast: Cast<T>): Cast<T | undefined> {
  return (value) => {
    if (value === undefined) return undefined;
    try {
      return cast(value);
    } catch {
      throw new ChangesetConfigError(`${name} has an unsupported value`);
    }
  };
}

class ChangesetConfigError extends Error {}

const packageGroups = array(array(string()));
const changesetConfigSchema = objectLoose<ChangesetConfig>({
  access: field("access", enums(["restricted", "public"] as const)),
  baseBranch: field("baseBranch", string()),
  changelog: field(
    "changelog",
    string()
      .or(array(unknown()))
      .or(enums([false] as const)),
  ),
  commit: field("commit", boolean().or(string()).or(array(unknown()))),
  fixed: field("fixed", packageGroups),
  ignore: field("ignore", array(string())),
  linked: field("linked", packageGroups),
  updateInternalDependencies: field("updateInternalDependencies", enums(["patch", "minor"] as const)),
});

export type StoneDataContext = { packages: ReadonlyMap<string, Package>; dependents: DependentsOptions };

export type ChangesetContent = { packages: Record<string, string>; summary: string; filename: string };

export type ChangesetConfig = {
  changelog?: string | unknown[] | false;
  commit?: boolean | string | unknown[];
  fixed?: string[][];
  linked?: string[][];
  access?: "restricted" | "public";
  baseBranch?: string;
  ignore?: string[];
  updateInternalDependencies?: "patch" | "minor";
};

export type ChangesetFile =
  | { _tag: "Parsed"; changeset: ChangesetContent }
  | { _tag: "Empty"; filename: string }
  | { _tag: "Invalid"; filename: string; reason: string };

export type ParseResult = {
  changesets: ChangesetContent[];
  config: ChangesetConfig | null;
  empty: string[];
  errors: string[];
};

class ChangesetFileError extends Error {}

function describeValue(value: unknown): string {
  if (value === null) return "null";
  return Array.isArray(value) ? "a list" : `a ${typeof value}`;
}

function readFrontmatter(content: string): { frontmatter: unknown; summary: string } {
  const lines = content.split("\n");
  if (lines[FRONTMATTER_START]?.trim() !== FRONTMATTER_DELIMITER) {
    throw new ChangesetFileError(`it does not start with a ${FRONTMATTER_DELIMITER} front matter line`);
  }
  const closing = lines.findIndex((line, index) => index > FRONTMATTER_START && line.trim() === FRONTMATTER_DELIMITER);
  if (closing < FRONTMATTER_CONTENT) {
    throw new ChangesetFileError(`its front matter has no closing ${FRONTMATTER_DELIMITER} line`);
  }

  let frontmatter: unknown;
  try {
    frontmatter = Bun.YAML.parse(lines.slice(FRONTMATTER_CONTENT, closing).join("\n"));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ChangesetFileError(`its front matter is not valid YAML (${detail})`);
  }
  return {
    frontmatter,
    summary: lines
      .slice(closing + FRONTMATTER_CONTENT)
      .join("\n")
      .trim(),
  };
}

function accepts(cast: Cast<unknown>, value: unknown): boolean {
  try {
    cast(value);
    return true;
  } catch {
    return false;
  }
}

function readPackages(frontmatter: unknown): Record<string, string> | null {
  if (accepts(emptyFrontmatterSchema, frontmatter)) return null;
  if (!accepts(packageMapSchema, frontmatter)) {
    throw new ChangesetFileError(
      `its front matter must map package names to bump types, not ${describeValue(frontmatter)}`,
    );
  }

  const entries = Object.entries(frontmatter as Record<string, unknown>);
  if (entries.length === 0) return null;
  const invalid = entries.filter(([, bump]) => !accepts(bumpSchema, bump));
  if (invalid.length > 0) {
    const details = invalid.map(([name, bump]) => `${name} has ${describeValue(bump)} instead of a bump type`);
    throw new ChangesetFileError(details.join("; "));
  }
  return Object.fromEntries(entries) as Record<string, string>;
}

export class ChangesetParser {
  constructor(private root: string = process.cwd()) {}

  private get changesetDir(): string {
    return join(this.root, CHANGESET_DIR);
  }

  async exists(): Promise<boolean> {
    try {
      await readdir(this.changesetDir);
      return true;
    } catch {
      return false;
    }
  }

  async parse(): Promise<ParseResult> {
    const errors: string[] = [];
    const changesets: ChangesetContent[] = [];
    const empty: string[] = [];

    for (const file of await this.findChangesetFiles()) {
      const result = await this.parseFile(file);
      switch (result._tag) {
        case "Parsed":
          changesets.push(result.changeset);
          break;
        case "Empty":
          empty.push(result.filename);
          break;
        case "Invalid":
          errors.push(`${result.filename}: ${result.reason}`);
          break;
      }
    }

    const config = await this.parseConfig(errors);

    return { changesets, config, empty, errors };
  }

  private async findChangesetFiles(): Promise<string[]> {
    try {
      const entries = await readdir(this.changesetDir);
      return entries
        .filter((f) => f.endsWith(".md") && f !== "README.md")
        .sort()
        .map((f) => join(this.changesetDir, f));
    } catch {
      return [];
    }
  }

  async parseFile(filePath: string): Promise<ChangesetFile> {
    const filename = basename(filePath);
    try {
      const { frontmatter, summary } = readFrontmatter(await readFile(filePath, "utf-8"));
      const packages = readPackages(frontmatter);
      return packages ? { _tag: "Parsed", changeset: { filename, packages, summary } } : { _tag: "Empty", filename };
    } catch (error) {
      if (error instanceof ChangesetFileError) return { _tag: "Invalid", filename, reason: error.message };
      const reason = error instanceof Error ? error.message : String(error);
      return { _tag: "Invalid", filename, reason: `it cannot be read (${reason})` };
    }
  }

  private async parseConfig(errors: string[]): Promise<ChangesetConfig | null> {
    const configPath = join(this.changesetDir, CONFIG_FILE);
    let content: string;
    try {
      content = await readFile(configPath, "utf-8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      errors.push(`Failed to read ${configPath}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }

    try {
      return changesetConfigSchema(JSON.parse(content));
    } catch (error) {
      const reason = error instanceof ChangesetConfigError ? error.message : "it must be a JSON object";
      errors.push(`Invalid ${configPath}: ${reason}`);
      return null;
    }
  }

  toStoneData(changeset: ChangesetContent, context?: StoneDataContext): StoneData {
    const major: string[] = [];
    const minor: string[] = [];
    const patch: string[] = [];
    const unsupported: string[] = [];

    for (const [pkg, bump] of Object.entries(changeset.packages)) {
      switch (bump) {
        case "major":
          major.push(pkg);
          break;
        case "minor":
          minor.push(pkg);
          break;
        case "patch":
          patch.push(pkg);
          break;
        default:
          unsupported.push(`${pkg} uses an unsupported bump type "${bump}"`);
      }
    }

    if (unsupported.length > 0) {
      throw new Exit(
        `Changeset ${changeset.filename}: ${unsupported.join("; ")}`,
        "Rewrite them as major, minor, or patch before migrating",
      );
    }

    const unknownPackages = context
      ? Object.keys(changeset.packages).filter((name) => !context.packages.has(name))
      : [];
    if (unknownPackages.length > 0) {
      throw new Exit(
        `Changeset ${changeset.filename}: ${unknownPackages.join(", ")} ${unknownPackages.length === 1 ? "is" : "are"} not a workspace package`,
        "Fix the package names in the changeset before migrating",
      );
    }
    const seeds = [
      ...major.map((name) => ({ bump: BumpType.Major, name })),
      ...minor.map((name) => ({ bump: BumpType.Minor, name })),
      ...patch.map((name) => ({ bump: BumpType.Patch, name })),
    ];
    const dependency = context ? nonEmpty(collectDependents(seeds, context.packages, context.dependents)) : undefined;

    const lines = changeset.summary.split("\n");
    const firstLine = lines[0]?.trim() || "Migrated from changeset";
    const restOfSummary = lines.slice(1).join("\n").trim();

    return {
      dependency,
      description: restOfSummary || undefined,
      major: nonEmpty(major),
      message: firstLine,
      minor: nonEmpty(minor),
      patch: nonEmpty(patch),
    };
  }
}
