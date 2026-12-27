import { readFileSync } from "node:fs";
import { join } from "node:path";

const [checkout = "", query = "", ...inputs] = process.argv.slice(2);
const NOW = Date.parse("2026-08-05T12:34:56.789Z");
const SISYPHUS_SOURCE = "packages/sisyphus/src";
const PACKAGE = "@fixture/public";
const PACKAGE_FILE = "packages/public/package.json";
const UNIT = "@fixture/atlas";
const UNIT_VERSIONS = { newVersion: "0.9.1", version: "0.9.0" };
const RELEASE_COMMIT = "a".repeat(40);
const RELEASE_TREE = "b".repeat(40);
const LEDGER_OPTIONS = {
  changelog: true,
  createRelease: true,
  dryRun: false,
  npm: true,
  npmTag: "latest",
  publishOnly: false,
  push: true,
  tags: true,
};

const SystemDate = Date;
globalThis.Date = class extends SystemDate {
  constructor(value: number | string = NOW) {
    super(value);
  }

  static override now() {
    return NOW;
  }
} as DateConstructor;

const load = (path: string) => import(join(checkout, path));
const loadSource = (path: string) => load(join(SISYPHUS_SOURCE, path));
const input = (index: number) => JSON.parse(inputs[index] ?? "null");
const inputFile = (index: number) => JSON.parse(readFileSync(inputs[index] ?? "", "utf8"));
const bits = (answers: boolean[]) => answers.map(Number).join("");

function outcome(run: () => string): string {
  try {
    return run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

async function activeLedger() {
  const { ReleaseLedger } = await loadSource("services/release-ledger/index.ts");
  const ledger = await ReleaseLedger.loadActive();
  if (!ledger) throw new Error("No active release ledger");
  return ledger;
}

async function createLedger(ledgerInput: object): Promise<string> {
  const { ReleaseLedger } = await loadSource("services/release-ledger/index.ts");
  return readFileSync((await ReleaseLedger.create(ledgerInput)).activePath, "utf8");
}

const ledgerSteps: Record<string, () => Promise<string>> = {
  created: () =>
    createLedger({
      options: LEDGER_OPTIONS,
      packages: [{ file: PACKAGE_FILE, isPrivate: false, name: PACKAGE, newVersion: "1.0.1", version: "1.0.0" }],
      stones: [{ id: "0001-release", message: "ship it", patch: [PACKAGE] }],
    }),
  configured: async () => {
    const ledger = await activeLedger();
    await ledger.setArtifact(PACKAGE, join(process.cwd(), "public.tgz"));
    await ledger.setNpmRegistry(PACKAGE, "https://Registry.NPMJS.org:443");
    await ledger.configurePush(
      "origin",
      { canonicalUrl: "https://github.com/fixture/repo.git", owner: "fixture", provider: "github", repo: "repo" },
      [{ destination: "refs/heads/main", oid: RELEASE_COMMIT, source: "refs/heads/main" }],
    );
    await ledger.configureProviderRelease(PACKAGE, {
      notes: "Release notes",
      tag: `${PACKAGE}@1.0.1`,
      title: `${PACKAGE} v1.0.1`,
    });
    return readFileSync(ledger.activePath, "utf8");
  },
  "local-ready": async () => {
    const ledger = await activeLedger();
    await ledger.setExpectedReleaseTree(RELEASE_TREE);
    await ledger.setReleaseCommit(RELEASE_COMMIT);
    await ledger.markTagsReady();
    await ledger.setPhase("local-ready");
    return readFileSync(ledger.activePath, "utf8");
  },
  external: async () => {
    const ledger = await activeLedger();
    await ledger.setPhase("external");
    await ledger.markNpm(PACKAGE, "started");
    await ledger.markNpm(PACKAGE, "completed");
    await ledger.markPush("started");
    return readFileSync(ledger.activePath, "utf8");
  },
  completed: async () => {
    const ledger = await activeLedger();
    await ledger.markPush("completed");
    await ledger.markProviderRelease(PACKAGE, "started");
    await ledger.markProviderRelease(PACKAGE, "completed");
    return readFileSync(await ledger.complete(), "utf8");
  },
  unit: () => {
    const member = (platform: string, isPrivate: boolean) => ({
      ...UNIT_VERSIONS,
      file: `atlas/npm/atlas-${platform}/package.json`,
      isPrivate,
      name: `${UNIT}-${platform}`,
      releasedBy: UNIT,
    });
    return createLedger({
      options: { ...LEDGER_OPTIONS, changelog: false, createRelease: false, push: false },
      packages: [
        member("darwin-arm64", false),
        member("linux-x64", true),
        { ...UNIT_VERSIONS, file: "atlas/npm/atlas/package.json", isPrivate: false, name: UNIT },
        { file: PACKAGE_FILE, isPrivate: false, name: PACKAGE, newVersion: "1.0.1", version: "1.0.0" },
      ],
      stones: [{ id: "0001-release", message: "ship it", patch: [PACKAGE, UNIT] }],
    });
  },
};

async function summary(part: "buildReleaseCommitMessage" | "buildReleasePrBody"): Promise<string> {
  const { Package, Stone } = await loadSource("domain/index.ts");
  const { SISYPHUS_DEFAULT_CONFIG } = await loadSource("constants.ts");
  const build = (await loadSource("commands/roll-pr-body.ts"))[part];
  const { carried, packages, release, source, stones } = input(0);
  return build(
    packages.map(
      ({ deps, ...pkg }: { deps: unknown; name: string }) =>
        new Package({ ...pkg, file: `packages/${pkg.name}/package.json`, workspaceDependencies: deps }),
    ),
    stones.map((stone: unknown) => Stone.fromJson(stone)),
    { carried, release, sections: SISYPHUS_DEFAULT_CONFIG.changelog.sections, source },
  );
}

const queries: Record<string, () => Promise<string>> = {
  "build-outputs": async () => {
    const { createBuildOutputMatcher } = await loadSource("services/release/build-output-matcher.ts");
    return input(0)
      .map((pattern: string) => bits(input(1).map(createBuildOutputMatcher([pattern]).isOutput)))
      .join("\n");
  },
  "canonical-urls": async () => {
    const { resolveRemoteDestination } = await loadSource("services/release/remote-url.ts");
    const lines = input(0).map(async (raw: string) =>
      resolveRemoteDestination(raw, async () => inputs[1]).then(
        ({ canonicalUrl }: { canonicalUrl: string }) => `${raw} -> ${canonicalUrl}`,
        (error: Error) => `${raw} -> ERR:${error.message}`,
      ),
    );
    return (await Promise.all(lines)).join("\n");
  },
  "glob-matches": async () => {
    const { pairs, paths, patterns } = inputFile(0);
    const table = patterns.map((pattern: string) =>
      bits(paths.map((path: string) => new Bun.Glob(pattern).match(path))),
    );
    return [...table, bits(pairs.map(([pattern, path]: [string, string]) => new Bun.Glob(pattern).match(path)))].join(
      "\n",
    );
  },
  "hold-ledger-lock": async () => {
    const { resolveLedgerPaths } = await loadSource("services/release-ledger/storage.ts");
    const { acquireLedgerWriteLock } = await loadSource("services/release-ledger/write-lock.ts");
    const { lockPath } = await acquireLedgerWriteLock((await resolveLedgerPaths(process.cwd())).releaseDirectory);
    return readFileSync(lockPath, "utf8");
  },
  "hold-run-lock": async () => {
    const { resolveReleaseRunLockPath, withReleaseRunLock } = await loadSource("services/release/run-lock.ts");
    const lockPath = await resolveReleaseRunLockPath();
    return new Promise((resolve, reject) => {
      withReleaseRunLock(async () => {
        resolve(readFileSync(lockPath, "utf8"));
        await new Promise(() => {});
      }).catch(reject);
    });
  },
  "ignored-packages": async () => {
    const { isIgnoredPackage } = await loadSource("services/dependency-graph.ts");
    return input(0)
      .map((pattern: string) => bits(input(1).map((name: string) => isIgnoredPackage(name, [pattern]))))
      .join("\n");
  },
  ledger: () => {
    const step = ledgerSteps[inputs[0] ?? ""];
    if (!step) throw new Error(`Unknown ledger step ${inputs[0]}`);
    return step();
  },
  "plan-hash": async () => {
    const { Stone } = await loadSource("domain/index.ts");
    const { hashReleasePlan } = await loadSource("services/ReleaseSource.ts");
    const stones = input(1).map((stone: unknown) => Stone.fromJson(stone).toJson());
    return hashReleasePlan(input(0), stones);
  },
  "prepared-release": async () => {
    const { createSisyphusConfig } = await loadSource("commands/config.ts");
    const { loadPreparedRelease } = await loadSource("services/prepared-release.ts");
    const { packages, stones } = await loadPreparedRelease(createSisyphusConfig());
    const versions = packages.map(
      (pkg: { name: string; newVersion: string; version: string }) => `${pkg.name}@${pkg.version}->${pkg.newVersion}`,
    );
    return `${versions.join(",")} ${stones.map((stone: { id: string }) => stone.id).join(",")}`;
  },
  "publish-manifest": async () => {
    const { extractCatalogs, renderPublishManifest } = await load("tools/scripts/publish-manifest.ts");
    try {
      return renderPublishManifest(inputs[0], extractCatalogs(input(1)), input(2));
    } catch (error) {
      const { hint, message } = error as { hint: string; message: string };
      return `error: ${message}|${hint}`;
    }
  },
  "push-destinations": async () => {
    const { parsePushConfiguration } = await loadSource("services/release-ledger/validate.ts");
    const refs = [{ destination: "refs/heads/main", oid: RELEASE_COMMIT, source: "refs/heads/main" }];
    const accept = (canonicalUrl: string) => {
      parsePushConfiguration({ destination: { canonicalUrl }, refs, remote: "origin" }, "p");
      return "ok";
    };
    return input(0)
      .map((url: string) => `${url} -> ${outcome(() => accept(url))}`)
      .join("\n");
  },
  registries: async () => {
    const { normalizeRegistryUrl } = await loadSource("services/release-ledger/validate.ts");
    return input(0)
      .map((url: string) => `${url} -> ${outcome(() => normalizeRegistryUrl(url, "r"))}`)
      .join("\n");
  },
  "release-pr": async () => {
    const { createRollCommand } = await loadSource("commands/roll.ts");
    const { createSisyphusConfig } = await loadSource("commands/config.ts");
    const pr = { headBranch: "sisyphus/release", number: 42, url: "https://example.invalid/pull/42" };
    const provider = {
      createPr: async () => pr,
      ensureLabelExists: async () => {},
      findPr: async () => null,
      getDefaultBranch: async () => "main",
      updatePr: async () => {},
    };
    const results: { status: string }[] = [];
    await createRollCommand(async () => provider).run({
      args: { abort: false, dryRun: false, pr: true, publishOnly: false, resume: false, yes: false },
      cli: { bin: "sis", name: "SISYPHUS", version: "0.0.0" },
      config: createSisyphusConfig(),
      interactive: false,
      json: false,
      output: { json: false, result: (data: { status: string }) => results.push(data) },
      positionals: {},
    });
    return results.map(({ status }) => status).join("\n");
  },
  "source-hash": async () => {
    const { hashReleaseSource } = await loadSource("services/ReleaseSource.ts");
    return hashReleaseSource(".sisyphus", ".sisyphus/stones", ".sisyphus/config.json");
  },
  "summary-body": () => summary("buildReleasePrBody"),
  "summary-message": () => summary("buildReleaseCommitMessage"),
  templates: async () => {
    const files = ["github/sis-create-stone", "github/sis-release", "gitlab/sis-create-stone", "gitlab/sis-release"];
    const digest = (file: string) =>
      new Bun.CryptoHasher("sha256")
        .update(readFileSync(join(checkout, SISYPHUS_SOURCE, "ci/templates", `${file}.yml`)))
        .digest("hex");
    return files.map((file) => `${digest(file)}  ${file}.yml`).join("\n");
  },
  "try-run-lock": async () => {
    const { withReleaseRunLock } = await loadSource("services/release/run-lock.ts");
    return withReleaseRunLock(async () => "ran").catch(
      (error: Error & { _tag: string }) => `${error._tag}|${error.message}`,
    );
  },
  "update-json": async () => {
    const { updateJson } = await load("packages/core/src/util/json-format.ts");
    return input(1)
      .map((value: string) => JSON.stringify(updateJson(inputs[0], JSON.parse(value))))
      .join("\n");
  },
  "workspace-files": async () => {
    const { WorkspaceScanner } = await loadSource("services/WorkspaceScanner.ts");
    const { lists, names } = inputFile(0);
    const found = (patterns: string[]): string[] => WorkspaceScanner.expandWorkspaces(patterns).sort();
    return lists
      .map((patterns: string[]) =>
        found(patterns)
          .map((file) => names[file] ?? file)
          .join(" "),
      )
      .join("\n");
  },
};

const answer = queries[query];
if (!answer) throw new Error(`Unknown query ${query}, expected one of ${Object.keys(queries).join(", ")}`);
process.stdout.write(await answer(), () => process.exit(0));
