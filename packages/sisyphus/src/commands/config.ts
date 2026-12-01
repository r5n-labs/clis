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
} from "banditypes";
import { DEFAULT_CONFIG_DIR, DEFAULT_CONFIG_FILE, SISYPHUS_DEFAULT_CONFIG } from "../constants";
import type { ProviderConfig, SisyphusConfig } from "../types";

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
});

export const SISYPHUS_CONFIG_PATH = `${DEFAULT_CONFIG_DIR}/${DEFAULT_CONFIG_FILE}`;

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
