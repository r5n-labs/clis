import fs from "node:fs";
import { dirname, join } from "node:path";
import { requireOwnHome } from "./own-home";
import { checkout, inputFile, inputLines, loadSource, outcome, plain, type Query } from "./reference-kit";

type Env = Record<string, string | undefined>;
type Cache = Record<"attemptedAt" | "checkedAt" | "failure" | "latest" | "next" | "registry" | "schema", unknown>;
type CacheStory = { cache: string | null; state: string | null; vars: Env; now: number; current: string };
type StateStory = { text: string | null; link: string | null; mode: number; value: string };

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

export const updateQueries: Record<string, Query> = {
  "text-members": async () => {
    const { updateJson } = await import(join(checkout, "packages/core/src/util/json-format.ts"));
    return inputLines(([text, key, value]: [string, string, string]) =>
      outcome(() => updateJson(text, { ...JSON.parse(text), [key]: value })),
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
