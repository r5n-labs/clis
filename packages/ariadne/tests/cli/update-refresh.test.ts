import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { until } from "@r5n/cli-core/testing";
import { ari, expectOk } from "../helpers/cli";
import { distTags, type FakeRegistry, fakeRegistry } from "../helpers/fake-registry";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  cacheFile,
  hoursAgo,
  lockFile,
  NEWER_VERSION,
  readCache,
  refreshSettled,
  sessionStart,
  updateEnv,
  writeCache,
} from "../helpers/update";

const UNFINISHED = "the refresh did not finish";
const SETTLE_MS = 500;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }, { initialise: false }));
let registry: FakeRegistry | null = null;

afterEach(async () => {
  registry?.release();
  if (registry !== null && existsSync(lockFile(repo))) await refreshSettled(repo);
  await registry?.stop();
  registry = null;
});

async function governedWithRegistry(): Promise<FakeRegistry> {
  await expectOk(repo, ["install"]);
  await repo.commitAll("install");
  registry = fakeRegistry(distTags({ latest: NEWER_VERSION }));
  return registry;
}

describe("the detached refresh", () => {
  test("session start exits while the registry still holds its answer, and the child then fills the cache", async () => {
    const fake = await governedWithRegistry();
    fake.hold();

    const started = await sessionStart(repo, updateEnv(fake.url));

    expect(started.exitCode).toBe(0);
    expect(readCache(repo)).toMatchObject({ failure: UNFINISHED, registry: fake.url });
    expect(existsSync(lockFile(repo))).toBe(true);
    await until(() => fake.requests.length === 1, "the refresh child to ask the registry");
    expect(readCache(repo)?.failure).toBe(UNFINISHED);

    fake.release();
    await refreshSettled(repo);

    expect(readCache(repo)).toMatchObject({ failure: null, latest: NEWER_VERSION, registry: fake.url });
    expect(fake.requests).toHaveLength(1);
  });

  test("concurrent session starts with a missing cache send exactly one request", async () => {
    const fake = await governedWithRegistry();
    const env = updateEnv(fake.url);

    const results = await Promise.all(Array.from({ length: 6 }, () => sessionStart(repo, env)));

    expect(results.map((result) => result.exitCode)).toEqual(Array.from({ length: 6 }, () => 0));
    await refreshSettled(repo);
    await Bun.sleep(SETTLE_MS);
    expect(fake.requests).toHaveLength(1);
    expect(readCache(repo)).toMatchObject({ failure: null, latest: NEWER_VERSION });
  });

  const ages: readonly (readonly [string, number, string | null, boolean])[] = [
    ["a success 1 h ago", 1, null, false],
    ["a success 23 h ago", 23, null, false],
    ["a success 25 h ago", 25, null, true],
    ["a failure 5 h ago", 5, "the registry answered HTTP 503", false],
    ["a failure 7 h ago", 7, "the registry answered HTTP 503", true],
  ];

  test.each(ages.map(([name, hours, failure, refreshes]) => [name, hours, failure, refreshes] as const))(
    "a session start after %s starts a refresh only when the cache is stale",
    async (_name, hours, failure, refreshes) => {
      const fake = await governedWithRegistry();
      const attemptedAt = hoursAgo(hours);
      writeCache(repo, { attemptedAt, failure, registry: fake.url });

      expect((await sessionStart(repo, updateEnv(fake.url))).exitCode).toBe(0);

      expect(existsSync(lockFile(repo))).toBe(refreshes);
      if (refreshes) {
        await refreshSettled(repo);
        expect(fake.requests).toHaveLength(1);
        expect(readCache(repo)).toMatchObject({ failure: null, latest: NEWER_VERSION });
        return;
      }
      expect(readCache(repo)).toMatchObject({ attemptedAt, failure });
      expect(fake.requests).toEqual([]);
    },
  );

  test("a cache stamped in the future counts as stale", async () => {
    const fake = await governedWithRegistry();
    writeCache(repo, { attemptedAt: hoursAgo(-2), registry: fake.url });

    expect((await sessionStart(repo, updateEnv(fake.url))).exitCode).toBe(0);
    await refreshSettled(repo);

    expect(fake.requests).toHaveLength(1);
  });
});

describe("the switches that keep the check quiet", () => {
  const switches: readonly (readonly [string, Record<string, string>])[] = [
    ["ARI_UPDATE_CHECK=0", { ARI_UPDATE_CHECK: "0" }],
    ["NO_UPDATE_NOTIFIER", { NO_UPDATE_NOTIFIER: "1" }],
    ["CI", { CI: "true" }],
    ["ARI_RUN", { ARI_RUN: "run-1" }],
  ];

  test.each(switches.map(([name, extra]) => [name, extra] as const))(
    "%s leaves a session start without a refresh",
    async (_name, extra) => {
      const fake = await governedWithRegistry();

      const started = await sessionStart(repo, { ...updateEnv(fake.url), ...extra });

      expect(started.exitCode).toBe(0);
      expect(existsSync(cacheFile(repo))).toBe(false);
      expect(existsSync(lockFile(repo))).toBe(false);
      expect(fake.requests).toEqual([]);
    },
  );

  test("'ari update --notify off' leaves a session start without a refresh until --notify on", async () => {
    const fake = await governedWithRegistry();
    const env = updateEnv(fake.url);
    await expectOk(repo, ["update", "--notify", "off"]);

    expect((await sessionStart(repo, env)).exitCode).toBe(0);
    expect(existsSync(cacheFile(repo))).toBe(false);
    expect(existsSync(lockFile(repo))).toBe(false);
    expect(fake.requests).toEqual([]);

    await expectOk(repo, ["update", "--notify", "on"]);
    expect((await ari(repo, ["hook", "claude", "session-start"], { env, stdin: "{}" })).exitCode).toBe(0);
    await refreshSettled(repo);
    expect(fake.requests).toHaveLength(1);
  });
});
