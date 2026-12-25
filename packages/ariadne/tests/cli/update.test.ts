import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ari, expectOk } from "../helpers/cli";
import { closedPort, distTags, type FakeRegistry, fakeRegistry, type RegistryReply } from "../helpers/fake-registry";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  cacheFile,
  homeOf,
  hoursAgo,
  lockFile,
  NEWER_VERSION,
  RUNNING_VERSION,
  readCache,
  sessionStart,
  updateEnv,
  writeCache,
} from "../helpers/update";

type UpdateDocument = {
  current: string;
  latest: string | null;
  updateAvailable: boolean;
  checkedAt: string | null;
  method: string | null;
  command: string | null;
  reason: string | null;
  notify: string;
  applied: boolean;
  userInstall: string | null;
};
type Suggestion = { command: string; reason: string };
type DoctorCheck = { name: string; status: string; detail: string; hint: string | null };

const DIST_TAGS_PATH = "/-/package/@r5n%2fariadne/dist-tags";
const USER_AGENT = "ari-update-check";
const APPLY = "ari update --apply";
const UPDATE_CHECK = "ari update";
const OVER_CAP_BYTES = 65 * 1024;
const SERVER_ERROR = 503;
const NOTICE = `Setup: Ariadne ${NEWER_VERSION} is available (this is ${RUNNING_VERSION}); ask the person to run '${APPLY}'`;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }, { initialise: false }));
let registry: FakeRegistry | null = null;

afterEach(async () => {
  await registry?.stop();
  registry = null;
});

function serve(reply: RegistryReply): FakeRegistry {
  registry = fakeRegistry(reply);
  return registry;
}

async function update(env: Record<string, string>, args: readonly string[] = []): Promise<UpdateDocument> {
  const result = await ari(repo, ["update", ...args, "--json"], { env });
  expect(result.exitCode, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as UpdateDocument;
}

async function suggestions(env: Record<string, string>): Promise<Suggestion[]> {
  const result = await ari(repo, ["--help", "--json"], { env });
  expect(result.exitCode).toBe(0);
  return (JSON.parse(result.stdout) as { suggestions: Suggestion[] }).suggestions;
}

async function doctorChecks(env: Record<string, string>): Promise<DoctorCheck[]> {
  const result = await ari(repo, ["doctor", "--json"], { env });
  return (JSON.parse(result.stdout) as { checks: DoctorCheck[] }).checks;
}

async function governed(): Promise<void> {
  await expectOk(repo, ["install"]);
  await repo.commitAll("install");
}

describe("ari update", () => {
  test("reports the registry's latest release, sends one dist-tags request and caches the answer", async () => {
    const fake = serve(distTags({ latest: NEWER_VERSION, next: "100.0.0-beta.1" }));

    const document = await update(updateEnv(fake.url));

    expect(document).toMatchObject({
      applied: false,
      command: null,
      current: RUNNING_VERSION,
      latest: NEWER_VERSION,
      method: null,
      notify: "on",
      reason: null,
      updateAvailable: true,
      userInstall: null,
    });
    expect(Date.parse(document.checkedAt ?? "")).not.toBeNaN();
    expect(fake.requests).toEqual([{ method: "GET", path: DIST_TAGS_PATH, userAgent: USER_AGENT }]);
    expect(readCache(repo)).toMatchObject({
      checkedAt: document.checkedAt,
      failure: null,
      latest: NEWER_VERSION,
      next: "100.0.0-beta.1",
      registry: fake.url,
      schema: 1,
    });
  });

  test("a stable running version ignores a pre-release latest tag", async () => {
    const fake = serve(distTags({ latest: "100.0.0-rc.1", next: "101.0.0-beta.1" }));

    const document = await update(updateEnv(fake.url));

    expect(document).toMatchObject({ latest: null, reason: null, updateAvailable: false });
  });

  test("the running version as latest is up to date", async () => {
    const fake = serve(distTags({ latest: RUNNING_VERSION }));

    expect(await update(updateEnv(fake.url))).toMatchObject({ latest: RUNNING_VERSION, updateAvailable: false });
  });

  test("credentials, a query and a fragment in the registry URL are never sent, stored or printed", async () => {
    const fake = serve(distTags({ latest: NEWER_VERSION }));
    const secret = fake.url.replace("http://", "http://someone:hunter2@");

    const result = await ari(repo, ["update", "--json"], { env: { ...updateEnv(`${secret}?token=x#frag`) } });

    expect(result.exitCode).toBe(0);
    expect(fake.requests.map((request) => request.path)).toEqual([DIST_TAGS_PATH]);
    expect(readCache(repo)?.registry).toBe(fake.url);
    expect(`${result.stdout}${result.stderr}${readFileSync(cacheFile(repo), "utf8")}`).not.toContain("hunter2");
  });

  test("ARI_UPDATE_CHECK=0 sends no request and says why", async () => {
    const fake = serve(distTags({ latest: NEWER_VERSION }));

    const document = await update({ ...updateEnv(fake.url), ARI_UPDATE_CHECK: "0" });

    expect(document).toMatchObject({ latest: null, updateAvailable: false });
    expect(document.reason).toContain("ARI_UPDATE_CHECK=0");
    expect(fake.requests).toEqual([]);
    expect(existsSync(cacheFile(repo))).toBe(false);
  });

  test("--notify off and on store the updates key in ~/.ari/cli-state.json", async () => {
    const state = join(homeOf(repo), ".ari", "cli-state.json");

    for (const value of ["off", "on"]) {
      const result = await ari(repo, ["update", "--notify", value, "--json"]);
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({ notify: value });
      expect(JSON.parse(readFileSync(state, "utf8"))).toMatchObject({ updates: value });
    }

    const wrong = await ari(repo, ["update", "--notify", "maybe", "--json"]);
    expect(wrong.exitCode).toBe(2);
    const combined = await ari(repo, ["update", "--notify", "off", "--apply", "--json"]);
    expect(combined.exitCode).toBe(2);
  });
});

describe("a registry without a usable answer", () => {
  const unusable: readonly (readonly [string, () => Promise<string>])[] = [
    ["a closed port", () => closedPort()],
    ["an HTTP error status", async () => serve({ body: "{}", status: SERVER_ERROR }).url],
    ["a body over 64 KiB", async () => serve(distTags({ latest: NEWER_VERSION, pad: "x".repeat(OVER_CAP_BYTES) })).url],
    ["a body that is not JSON", async () => serve({ body: "<html>not json</html>" }).url],
    ["a latest tag that is not semver", async () => serve(distTags({ latest: "not-a-version" })).url],
  ];

  test.each(unusable.map(([name, url]) => [name, url] as const))(
    "%s gives latest null and a reason, records the failure and keeps every notice quiet",
    async (_name, url) => {
      await governed();
      const env = updateEnv(await url());

      const document = await update(env);

      expect(document).toMatchObject({ latest: null, updateAvailable: false });
      expect(document.reason?.length ?? 0).toBeGreaterThan(0);
      expect(readCache(repo)).toMatchObject({ failure: document.reason, latest: null });

      const started = await sessionStart(repo, env);
      expect(started.exitCode).toBe(0);
      expect(started.stdout).not.toContain("Setup: Ariadne");
      expect(existsSync(lockFile(repo))).toBe(false);
      expect((await suggestions(env)).map((row) => row.command)).not.toContain(APPLY);
      expect((await doctorChecks(env)).map((check) => check.name)).not.toContain(UPDATE_CHECK);
    },
  );
});

describe("the cached notices", () => {
  test("a cached newer release reaches session start, bare ari and doctor without a request", async () => {
    await governed();
    const fake = serve(distTags({ latest: NEWER_VERSION }));
    writeCache(repo, { attemptedAt: hoursAgo(1), latest: NEWER_VERSION, registry: fake.url });
    const before = readFileSync(cacheFile(repo), "utf8");
    const env = updateEnv(fake.url);

    const started = await sessionStart(repo, env);
    const rows = await suggestions(env);
    const checks = await doctorChecks(env);

    expect(started.exitCode).toBe(0);
    expect(started.stdout).toContain(NOTICE);
    expect(rows).toContainEqual({
      command: APPLY,
      reason: `Ariadne ${NEWER_VERSION} is available (this is ${RUNNING_VERSION})`,
    });
    expect(checks.find((check) => check.name === UPDATE_CHECK)).toMatchObject({ hint: APPLY, status: "warn" });
    expect(fake.requests).toEqual([]);
    expect(readFileSync(cacheFile(repo), "utf8")).toBe(before);
  });

  test("the running version cached passes doctor and adds no line or suggestion", async () => {
    await governed();
    const fake = serve(distTags({ latest: RUNNING_VERSION }));
    writeCache(repo, { attemptedAt: hoursAgo(1), latest: RUNNING_VERSION, registry: fake.url });
    const env = updateEnv(fake.url);

    expect((await sessionStart(repo, env)).stdout).not.toContain("Setup: Ariadne");
    expect((await suggestions(env)).map((row) => row.command)).not.toContain(APPLY);
    expect((await doctorChecks(env)).find((check) => check.name === UPDATE_CHECK)).toMatchObject({
      hint: null,
      status: "ok",
    });
    expect(fake.requests).toEqual([]);
  });

  test("a cache from another registry gives no notice", async () => {
    await governed();
    const fake = serve(distTags({ latest: NEWER_VERSION }));
    writeCache(repo, { attemptedAt: hoursAgo(1), latest: NEWER_VERSION, registry: "http://127.0.0.1:9/" });
    const env = updateEnv(fake.url);

    expect((await suggestions(env)).map((row) => row.command)).not.toContain(APPLY);
    expect((await doctorChecks(env)).map((check) => check.name)).not.toContain(UPDATE_CHECK);
  });

  test("a stale cache starts no refresh from bare ari or doctor", async () => {
    await governed();
    const fake = serve(distTags({ latest: NEWER_VERSION }));
    writeCache(repo, { attemptedAt: hoursAgo(48), latest: NEWER_VERSION, registry: fake.url });
    const before = readFileSync(cacheFile(repo), "utf8");
    const env = updateEnv(fake.url);

    await suggestions(env);
    await doctorChecks(env);

    expect(fake.requests).toEqual([]);
    expect(readFileSync(cacheFile(repo), "utf8")).toBe(before);
    expect(existsSync(lockFile(repo))).toBe(false);
  });

  test("a repository without .ari gets no session line", async () => {
    const fake = serve(distTags({ latest: NEWER_VERSION }));
    writeCache(repo, { attemptedAt: hoursAgo(1), latest: NEWER_VERSION, registry: fake.url });

    const started = await sessionStart(repo, updateEnv(fake.url));

    expect(started.exitCode).toBe(0);
    expect(started.stdout).not.toContain("Setup: Ariadne");
    expect(fake.requests).toEqual([]);
  });
});
