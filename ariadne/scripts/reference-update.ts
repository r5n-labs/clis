import fs from "node:fs";
import { dirname, join } from "node:path";
import { requireOwnHome } from "./own-home";
import {
  checkout,
  inputFile,
  inputLines,
  inputs,
  loadSource,
  outcome,
  plain,
  type Query,
  sourceRoot,
} from "./reference-kit";
import { allowLoopback } from "./reference-network";

type Env = Record<string, string | undefined>;
type Cache = Record<"attemptedAt" | "checkedAt" | "failure" | "latest" | "next" | "registry" | "schema", unknown>;
type CacheStory = { cache: string | null; state: string | null; vars: Env; now: number; current: string };
type StateStory = { text: string | null; link: string | null; mode: number; value: string };

type CheckStory = {
  registry: string;
  vars: Env;
  cache: string | null;
  current: string;
  blocked: boolean;
  unheard: boolean;
};

type CommandStory = { root: string; entry: string; seat: string; args: string[]; vars: Env };

const NO_WAY_OUT = join(import.meta.dir, "reference-loopback.ts");
const TERMINAL = ["stdin", "stdout"].map((name) => `Object.defineProperty(process.${name}, "isTTY", { value: true });`);
const PARSER_WORDS = /JSON Parse error: .*/g;
const OWN_WORDS = "The file is not valid JSON";
const VERSION_MARK = "<version>";
const PATIENT = "patient";
const REFERENCE = join(import.meta.dir, "reference.ts");
const REGISTRY_MARK = "<registry>";
const TIME = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g;
const WHY = /(could not be reached|could not write [^ ]+) \(.*?\)(?=\\?")/g;
const STATE_NAME = "cli-state.json";
const PERMISSIONS = 0o777;
const OCTAL = 8;

const service = (name: string) => loadSource(`services/update/${name}.ts`);

const values = ([registry, npm]: (string | null)[]): Env => ({
  ARI_UPDATE_REGISTRY: registry ?? undefined,
  npm_config_registry: npm ?? undefined,
});

const cacheLine = (cache: Cache | null) =>
  cache === null
    ? null
    : [cache.attemptedAt, cache.checkedAt, cache.failure, cache.latest, cache.next, cache.registry, cache.schema];

function emptyState(home: string): string {
  const state = join(home, ".ari");
  requireOwnHome(process.cwd(), { ...process.env, HOME: home });
  fs.rmSync(state, { force: true, recursive: true });
  fs.mkdirSync(state, { recursive: true });
  return state;
}

const readOr = (path: string, missing: string) => (fs.existsSync(path) ? fs.readFileSync(path, "utf8") : missing);

function asked(control: string): string[] {
  const path = join(control, "requests");
  const lines = readOr(path, "").split("\n").slice(0, -1);
  fs.rmSync(path, { force: true });
  return lines;
}

function inEnvironment(argv: string[], env: Env, cwd?: string): { exitCode: number; stdout: string; stderr: string } {
  const { exitCode, stderr, stdout } = Bun.spawnSync([process.execPath, "--no-env-file", ...argv], { cwd, env });
  return { exitCode, stderr: stderr.toString(), stdout: stdout.toString() };
}

function checkLine(story: CheckStory, control: string, url: string, patience: string): string {
  const { blocked, cache, current, registry, unheard, vars } = story;
  const home = join(process.cwd(), "home");
  const state = emptyState(home);
  const own = (text: string) => text.replaceAll(REGISTRY_MARK, url);
  if (cache !== null) fs.writeFileSync(join(state, "update.json"), own(cache));
  if (blocked) {
    fs.rmSync(state, { recursive: true });
    fs.writeFileSync(state, "");
  }
  const named = Object.entries({ ARI_UPDATE_REGISTRY: registry, ...vars });
  const env = { ...Object.fromEntries(named.map(([name, value]) => [name, own(value ?? "")])), HOME: home };
  requireOwnHome(process.cwd(), { ...process.env, ...env });
  const ran = inEnvironment([REFERENCE, checkout, "update-check", current, patience], {
    PATH: process.env.PATH,
    ...env,
  });
  if (ran.exitCode !== 0) throw new Error(`The check of ${registry} ended with ${ran.exitCode}: ${ran.stderr}`);
  const heard = asked(control);
  const kept = blocked ? null : readOr(join(state, "update.json"), "");
  const line = JSON.stringify([JSON.parse(ran.stdout), kept, unheard ? null : heard]);
  return plain(line).replaceAll(url, REGISTRY_MARK).replaceAll(TIME, "<time>").replaceAll(WHY, "$1 (<why>)");
}

const unframed = (text: string) =>
  text
    .replace(/^│\n/gm, "")
    .replace(/^[▲●] {2}/gm, "")
    .replace(PARSER_WORDS, OWN_WORDS);
const WARNING = /^│\n▲ {2}.*\n/gm;
const withoutWarnings = (text: string) => text.replace(WARNING, "");
const warningsIn = (text: string) => (text.match(WARNING) ?? []).join("");
const logOf = (root: string, name: string) => readOr(join(root, "logs", name), "").replaceAll(root, "<root>");

function commandLine(story: CommandStory, version: string, control: string, url: string): string {
  const { args, entry, root, seat, vars } = story;
  const file = join(root, entry);
  fs.mkdirSync(dirname(file), { recursive: true });
  const cli = `await import(${JSON.stringify(join(sourceRoot, "cli.ts"))});`;
  fs.writeFileSync(file, [...(seat === "terminal" ? TERMINAL : []), cli, ""].join("\n"));
  const env = Object.fromEntries(Object.entries(vars).map(([name, value]) => [name, value ?? ""]));
  requireOwnHome(join(root, "home"), env);
  const ran = inEnvironment(["--preload", NO_WAY_OUT, file, "update", ...args], env, root);
  const errors = unframed(`${warningsIn(ran.stdout)}${ran.stderr}`);
  const said = [ran.exitCode, withoutWarnings(ran.stdout), errors, logOf(root, "manager.log"), logOf(root, "ari.log")];
  const line = JSON.stringify([...said, asked(control)]);
  const shown = line.replaceAll(root, "<root>").replaceAll(url, REGISTRY_MARK).replaceAll(version, VERSION_MARK);
  return shown.replaceAll(TIME, "<time>").replaceAll(WHY, "$1 (<why>)");
}

export const updateQueries: Record<string, Query> = {
  "update-commands": async () => {
    const [stories = "", control = "", url = ""] = inputs;
    const { version } = await import(join(sourceRoot, "../package.json"));
    const reply = `HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{"latest":"${version}"}`;
    fs.writeFileSync(join(control, "replies", "running"), reply);
    const told = JSON.parse(fs.readFileSync(stories, "utf8")) as CommandStory[];
    return told.map((story) => commandLine(story, version, control, url)).join("\n");
  },
  "update-check": async () => {
    const { checkNow } = await service("check");
    allowLoopback();
    if (inputs[1] === PATIENT) AbortSignal.timeout = () => new AbortController().signal;
    const { checkedAt, latest, reason, tags, warning } = await checkNow(inputs[0] ?? "", process.env);
    return JSON.stringify([latest, checkedAt, reason, tags.latest, tags.next, warning]);
  },
  "update-checks": () => {
    const [stories = "", control = "", url = "", patience = ""] = inputs;
    const lines = (JSON.parse(fs.readFileSync(stories, "utf8")) as CheckStory[]).map((story) =>
      checkLine(story, control, url, patience),
    );
    return lines.join("\n");
  },
  "text-members": async () => {
    const { updateJson } = await import(join(checkout, "packages/core/src/util/json-format.ts"));
    return inputLines(([text, key, value]: [string, string, string]) =>
      outcome(() => updateJson(text, { ...JSON.parse(text), [key]: value })),
    );
  },
  "dropped-members": async () => {
    const { updateJson } = await import(join(checkout, "packages/core/src/util/json-format.ts"));
    return inputLines(([text, key]: [string, string]) =>
      outcome(() => {
        const stored = JSON.parse(text);
        delete stored[key];
        return updateJson(text, stored);
      }),
    );
  },
  "cli-state": async () => {
    const { ConfigManager } = await import(join(checkout, "packages/core/src/config-manager.ts"));
    const home = join(process.cwd(), "home");
    const lines: string[] = [];
    for (const story of JSON.parse(inputFile(0)) as StateStory[]) {
      const state = emptyState(home);
      const path = join(state, STATE_NAME);
      if (story.link !== null) fs.symlinkSync(story.link, path);
      if (story.text !== null) {
        const file = story.link === null ? path : join(state, story.link);
        fs.mkdirSync(dirname(file), { recursive: true });
        fs.writeFileSync(file, story.text);
        fs.chmodSync(file, story.mode);
      }
      const said = outcome(() => new ConfigManager(path, {}).set("updates", story.value) ?? null);
      const kept = fs.existsSync(path)
        ? [fs.readFileSync(path, "utf8"), (fs.statSync(path).mode & PERMISSIONS).toString(OCTAL)]
        : null;
      lines.push(`${said} ${JSON.stringify([kept, fs.readdirSync(state).sort()])}`);
    }
    return plain(lines.join("\n"));
  },
  "update-answers": async () => {
    const { fetchDistTags } = await service("registry");
    const lines: string[] = [];
    for (const [status, body] of JSON.parse(inputFile(0)) as [number, string][]) {
      globalThis.fetch = Object.assign(async () => new Response(body, { status }), { preconnect: () => undefined });
      const answer = await fetchDistTags("http://registry.invalid/");
      lines.push(JSON.stringify(answer.kind === "ok" ? [answer.tags.latest, answer.tags.next] : answer.reason));
    }
    return lines.join("\n");
  },
  "update-caches": async () => {
    const caches = await service("cache");
    const { checkOff, networkOff, notifySetting } = await service("enabled");
    const { availableText, cachedRelease, updateNotice } = await service("notice");
    const { registryLocation } = await service("location");
    const home = join(process.cwd(), "home");
    return inputLines(({ cache, current, now, state, vars }: CacheStory) => {
      const directory = emptyState(home);
      if (cache !== null) fs.writeFileSync(join(directory, "update.json"), cache);
      if (state !== null) fs.writeFileSync(join(directory, STATE_NAME), state);
      const env: Env = { ...vars, HOME: home };
      const read = caches.readCache(env);
      const { url = "none" } = registryLocation(env);
      const notice = updateNotice(current, env);
      const release = cachedRelease(current, env);
      return JSON.stringify([
        cacheLine(read),
        caches.isStale(read, url, now),
        cacheLine(caches.failedCache(read, url, now, "why")),
        cacheLine(caches.attemptStamp(read, url, now)),
        networkOff(env),
        checkOff(env),
        notifySetting(env),
        release === null ? null : [release.current, release.latest, release.newer, release.checkedAt],
        notice === null ? null : [notice.command, availableText(notice)],
      ]);
    });
  },
  "update-methods": async () => {
    const { globalInstallCommand, installMethod, updateArgv } = await service("installer");
    return inputLines((entry: string) => {
      const method = installMethod(entry);
      const command = method === null ? null : updateArgv(method, "1.2.3").join(" ");
      return JSON.stringify([method, command, globalInstallCommand(method)]);
    });
  },
  "update-registries": async () => {
    const { registryLocation } = await service("location");
    return inputLines((given: (string | null)[]) => {
      const location = registryLocation(values(given));
      return JSON.stringify(location.kind === "ok" ? location.url : [location.reason]);
    });
  },
  "update-versions": async () => {
    const { isNewer, isPrerelease, isSemver, newestRelease } = await service("version");
    return inputLines(([current, latest, next]: [string, string | null, string | null]) => {
      const offered = outcome(() => newestRelease(current, { latest, next }));
      const newer = [latest, next].map((one) =>
        one === null || isSemver(one) ? outcome(() => isNewer(one, current)) : "none",
      );
      return [isSemver(current), isPrerelease(current), offered, ...newer].join(" ");
    });
  },
};
