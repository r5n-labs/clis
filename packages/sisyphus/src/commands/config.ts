import { ConfigManager, Exit } from "@r5n/cli-core";
import {
  array,
  type Banditype,
  banditype,
  boolean,
  type Cast,
  enums,
  fail,
  number,
  objectLoose,
  record,
  string,
  unknown,
} from "banditypes";
import {
  DEFAULT_CONFIG_DIR,
  DEFAULT_CONFIG_FILE,
  SISYPHUS_DEFAULT_CONFIG,
  VERSION_FILE_PATTERN_FLAGS,
} from "../constants";
import type {
  ProviderConfig,
  ReleaseUnitConfig,
  ReleaseUnitPrebuiltConfig,
  ReleaseUnitVersionFile,
  SisyphusConfig,
} from "../types";

const CONFIG_HINT = "Fix the file so it matches the schema.json shipped with @r5n/sisyphus, then run the command again";
const INVALID_CONFIG_TAG = "InvalidConfig";

function field<T>(path: string, expected: string, cast: Cast<T>): Banditype<T> {
  return banditype((raw) => {
    try {
      return cast(raw);
    } catch (error) {
      if (error instanceof Exit) throw error;
      throw new Exit(`${path} must be ${expected}`, CONFIG_HINT, 1, { tag: INVALID_CONFIG_TAG });
    }
  });
}

const text = (path: string) => field(path, "a string", string());
const flag = (path: string) => field(path, "a boolean", boolean());
const texts = (path: string) => field(path, "an array of strings", array(string()));
const maybe = <T>(cast: Cast<T>) => banditype((raw) => (raw === undefined ? undefined : cast(raw)));
const optionalText = (path: string) => maybe(text(path));
const section = <T extends Record<string, unknown>>(path: string, schema: { [K in keyof T]-?: Cast<T[K]> }) =>
  field(path, "an object", objectLoose<T>(schema));

const HOST_PATTERN = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/;
const WEB_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:"]);
const TRAILING_SLASHES = /\/+$/;

const hostName = string().map((raw) => {
  const host = raw.trim().toLowerCase();
  return HOST_PATTERN.test(host) ? host : fail();
});

const webUrl = string().map((raw) => {
  const url = URL.parse(raw);
  if (!url || !WEB_PROTOCOLS.has(url.protocol) || url.username || url.password || url.search || url.hash) {
    return fail();
  }
  return url.href.replace(TRAILING_SLASHES, "");
});

const providerSchema = section<ProviderConfig>("provider", {
  apiUrl: maybe(field("provider.apiUrl", "an http(s) URL without credentials, query or fragment", webUrl)),
  host: maybe(field("provider.host", "a host name such as git.example.com, optionally with a port", hostName)),
  type: field("provider.type", '"github" or "gitlab"', enums(["github", "gitlab"] as const)),
}).map((provider) => {
  if (provider.type !== "github" || provider.apiUrl === undefined) return provider;
  throw new Exit(
    "provider.apiUrl is only used with GitLab",
    "Remove it; gh derives the GitHub API from provider.host",
    1,
    { tag: INVALID_CONFIG_TAG },
  );
});

const UNIT_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PATH_SEPARATOR = "/";
const WINDOWS_SEPARATOR = "\\";
const MANIFEST_SUFFIX = "/package.json";
const FORBIDDEN_SEGMENTS: ReadonlySet<string> = new Set(["", ".", ".."]);
const SINGLE_CAPTURE_GROUP = 1;
const NO_CAPTURE_GROUPS = -1;

type RawUnit = { members: unknown; prebuilt: unknown; root: unknown; versionFiles: unknown };
type RawVersionFile = { path: unknown; pattern: unknown };
type RawPrebuilt = { command: unknown; outputs: unknown; tarballs: unknown };

function isRepositoryPath(path: string): boolean {
  if (path.startsWith(PATH_SEPARATOR) || path.includes(WINDOWS_SEPARATOR)) return false;
  return path.split(PATH_SEPARATOR).every((segment) => !FORBIDDEN_SEGMENTS.has(segment));
}

const repositoryPath = (root?: string) =>
  string().map((raw) =>
    isRepositoryPath(raw) && (root === undefined || raw.startsWith(`${root}${PATH_SEPARATOR}`)) ? raw : fail(),
  );

function countCaptureGroups(pattern: string): number {
  try {
    return (new RegExp(`${pattern}|`, VERSION_FILE_PATTERN_FLAGS).exec("")?.length ?? 0) - 1;
  } catch {
    return NO_CAPTURE_GROUPS;
  }
}

const nonEmptyText = string().map((raw) => (raw.length > 0 ? raw : fail()));

function parseVersionFile(path: string, root: string, raw: unknown): ReleaseUnitVersionFile {
  const entry = section<RawVersionFile>(path, { path: unknown(), pattern: unknown() })(raw);
  return {
    path: field(`${path}.path`, `a file under ${root}`, repositoryPath(root))(entry.path),
    pattern: field(
      `${path}.pattern`,
      "a regular expression with exactly one capture group",
      string().map((pattern) => (countCaptureGroups(pattern) === SINGLE_CAPTURE_GROUP ? pattern : fail())),
    )(entry.pattern),
  };
}

function parsePrebuilt(path: string, root: string, raw: unknown): ReleaseUnitPrebuiltConfig {
  const entry = section<RawPrebuilt>(path, { command: unknown(), outputs: unknown(), tarballs: unknown() })(raw);
  const command = field(
    `${path}.command`,
    "a non-empty array of non-empty strings",
    array(nonEmptyText).map((argv) => (argv.length > 0 ? argv : fail())),
  )(entry.command);
  const tarballs = field(`${path}.tarballs`, `a directory under ${root}`, repositoryPath(root))(entry.tarballs);
  if (entry.outputs === undefined) return { command, tarballs };
  const outputs = field(
    `${path}.outputs`,
    `an array of globs under ${root}`,
    array(repositoryPath(root)),
  )(entry.outputs);
  return { command, outputs, tarballs };
}

function parseUnit(id: string, raw: unknown): ReleaseUnitConfig {
  const path = `units.${id}`;
  if (!UNIT_ID_PATTERN.test(id)) {
    throw new Exit(`${path} must be named with lowercase letters, digits and inner hyphens`, CONFIG_HINT, 1, {
      tag: INVALID_CONFIG_TAG,
    });
  }
  const unit = section<RawUnit>(path, {
    members: unknown(),
    prebuilt: unknown(),
    root: unknown(),
    versionFiles: unknown(),
  })(raw);
  const root = field(`${path}.root`, "a repository-relative directory such as atlas", repositoryPath())(unit.root);
  const members = field(
    `${path}.members`,
    `a non-empty array of distinct package.json paths under ${root}, the launcher last`,
    array(repositoryPath(root).map((member) => (member.endsWith(MANIFEST_SUFFIX) ? member : fail()))).map((list) =>
      list.length > 0 && new Set(list).size === list.length ? list : fail(),
    ),
  )(unit.members);
  const versionFiles = field(
    `${path}.versionFiles`,
    "an array of { path, pattern } objects",
    array(unknown()),
  )(unit.versionFiles).map((entry, index) => parseVersionFile(`${path}.versionFiles[${index}]`, root, entry));
  return { members, prebuilt: parsePrebuilt(`${path}.prebuilt`, root, unit.prebuilt), root, versionFiles };
}

const unitsSchema = field(
  "units",
  "an object of release units",
  unknown().map((units) => (Array.isArray(units) ? fail() : record(unknown())(units))),
).map((units) => Object.fromEntries(Object.entries(units).map(([id, unit]) => [id, parseUnit(id, unit)])));

const packageRelease = section("currentRelease.packages.*", {
  newVersion: text("currentRelease.packages.*.newVersion"),
  oldVersion: text("currentRelease.packages.*.oldVersion"),
});

const configSchema = section("config", {
  $schema: text("$schema"),
  changelog: section("changelog", {
    append: flag("changelog.append"),
    filename: text("changelog.filename"),
    generate: flag("changelog.generate"),
    packageHeader: text("changelog.packageHeader"),
    root: flag("changelog.root"),
    rootHeader: text("changelog.rootHeader"),
    sections: field("changelog.sections", "an object of strings", record(string())),
    template: optionalText("changelog.template"),
  }),
  commit: section("commit", {
    author: text("commit.author"),
    email: optionalText("commit.email"),
    message: text("commit.message"),
  }),
  commits: section("commits", {
    skip: section("commits.skip", {
      authors: texts("commits.skip.authors"),
      messagePatterns: texts("commits.skip.messagePatterns"),
    }),
  }),
  currentRelease: maybe(
    section("currentRelease", {
      packages: field("currentRelease.packages", "an object", record(packageRelease)),
      planHash: text("currentRelease.planHash"),
      sourceHash: text("currentRelease.sourceHash"),
      stoneIds: texts("currentRelease.stoneIds"),
      timestamp: text("currentRelease.timestamp"),
    }),
  ),
  dependents: section("dependents", {
    kinds: field(
      "dependents.kinds",
      "an array of dependency sections",
      array(enums(["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const)),
    ),
    updateInternal: field("dependents.updateInternal", '"always" or "outOfRange"', enums(["always", "outOfRange"])),
  }),
  ignore: texts("ignore"),
  lastStone: section("lastStone", { commit: text("lastStone.commit"), date: text("lastStone.date") }),
  plugins: texts("plugins"),
  pr: section("pr", {
    labelMapping: field(
      "pr.labelMapping",
      'an object of "major", "minor" or "patch"',
      record(enums(["major", "minor", "patch"] as const)),
    ),
    skip: section("pr.skip", {
      authors: texts("pr.skip.authors"),
      labels: texts("pr.skip.labels"),
      titlePatterns: texts("pr.skip.titlePatterns"),
    }),
  }),
  provider: maybe(providerSchema),
  release: section("release", {
    build: section("release.build", {
      command: texts("release.build.command"),
      outputs: texts("release.build.outputs"),
      root: field("release.build.root", "an array of string arrays", array(array(string()))),
    }),
    createRelease: flag("release.createRelease"),
    npm: flag("release.npm"),
    npmVisibilityTimeout: field("release.npmVisibilityTimeout", "a number", number()),
    push: flag("release.push"),
    tags: flag("release.tags"),
  }),
  scripts: section("scripts", {
    post: field("scripts.post", "an object of strings", record(string())),
    pre: field("scripts.pre", "an object of strings", record(string())),
  }),
  single: flag("single"),
  sisyphusDir: text("sisyphusDir"),
  stones: texts("stones"),
  stonesPath: optionalText("stonesPath"),
  tag: text("tag"),
  units: maybe(unitsSchema),
});

const SISYPHUS_CONFIG_PATH = `${DEFAULT_CONFIG_DIR}/${DEFAULT_CONFIG_FILE}`;

export function parseSisyphusConfig(config: SisyphusConfig): SisyphusConfig {
  return configSchema(config) as SisyphusConfig;
}

export function createSisyphusConfig(path: string = SISYPHUS_CONFIG_PATH): ConfigManager<SisyphusConfig> {
  return new ConfigManager<SisyphusConfig>(path, SISYPHUS_DEFAULT_CONFIG, { parse: parseSisyphusConfig, strict: true });
}

export function requireInitialised(config: ConfigManager<SisyphusConfig>, bin: string): void {
  if (config.exists()) return;
  throw new Exit(`No Sisyphus config found at ${config.path}`, `Run '${bin} init' in the project root first`, 1, {
    tag: "NotInitialised",
  });
}
