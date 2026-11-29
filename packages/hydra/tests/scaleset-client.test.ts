import { afterEach, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createGitHubClient, DEFAULT_API_URL } from "../src/github";
import {
  createScaleSetClient,
  jwtExpiry,
  SCALESET_UPSTREAM,
  ScaleSetApiError,
  type ScaleSetClient,
  type ScaleSetClientOptions,
  serviceUrlProblem,
} from "../src/github/scaleset";
import { type FakeGitHub, fakeGitHub } from "./helpers/fake-github";
import {
  type FakeScaleSetOptions,
  type FakeScaleSetService,
  fakeJwt,
  fakeScaleSetService,
  INSTALLATION_TOKEN,
} from "./helpers/fake-scaleset";

const ORG_URL = "https://github.com/acme";
const LABELS = ["self-hosted", "Linux", "ARM64", "acme-linux"];
const HOUR_SECONDS = 3_600;
const MS_PER_SECOND = 1_000;
const MINUTE_MS = 60_000;
const EXCHANGE_DELAY_MS = 200;
const ABORT_AFTER_MS = 20;
const SERVICE_UNAVAILABLE = 503;
const BAD_GATEWAY = 502;
const FOUND = 302;
const CONFLICT = 409;
const PACKAGE_ROOT = join(import.meta.dir, "..");
const servers: Array<FakeScaleSetService | FakeGitHub> = [];

function setup(options: FakeScaleSetOptions = {}, overrides: Partial<ScaleSetClientOptions> = {}) {
  const fake = fakeScaleSetService(options);
  servers.push(fake);
  const github = createGitHubClient({ apiUrl: fake.url, auth: { token: async () => INSTALLATION_TOKEN } });
  const client = createScaleSetClient({
    apiUrl: fake.url,
    github,
    http: { pollTimeoutMs: 5_000, retryBaseMs: 1, retryMaxMs: 2 },
    url: ORG_URL,
    ...overrides,
  });
  return { client, fake };
}

function bystander(): FakeGitHub {
  const fake = fakeGitHub(() => Response.json({}));
  servers.push(fake);
  return fake;
}

async function failure(promise: Promise<unknown>): Promise<ScaleSetApiError> {
  const error = await promise.then(
    () => undefined,
    (cause: unknown) => cause,
  );
  if (!(error instanceof ScaleSetApiError)) throw new Error(`Expected a ScaleSetApiError, got ${String(error)}`);
  return error;
}

function serviceRequests(fake: FakeScaleSetService) {
  return fake.requests.filter((request) => request.path.startsWith("/tenant/"));
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop()));
});

describe("scale set admin connection", () => {
  test("exchanges an App installation token for a service connection before the first service call", async () => {
    const { client, fake } = setup();

    expect(await client.getRunnerGroup("Default")).toEqual({ id: 1, isDefault: true, name: "Default", size: 0 });

    const [mint, exchange, lookup] = fake.requests;
    expect(mint).toMatchObject({
      authorization: `Bearer ${INSTALLATION_TOKEN}`,
      method: "POST",
      path: "/orgs/acme/actions/runners/registration-token",
    });
    expect(exchange?.path).toBe("/actions/runner-registration");
    expect(exchange?.authorization).toStartWith("RemoteAuth AAAA");
    expect(JSON.parse(exchange?.body ?? "")).toEqual({ runner_event: "register", url: ORG_URL });
    expect(lookup?.path).toBe("/tenant/_apis/runtime/runnergroups/?groupName=Default&api-version=6.0-preview");
    expect(lookup?.authorization).toStartWith("Bearer eyJ");
  });

  test("uses the repository's registration token path for a repository URL", async () => {
    const { client, fake } = setup({}, { url: "https://github.com/acme/app/" });

    await client.getRunnerGroup("Default");

    expect(fake.requests[0]?.path).toBe("/repos/acme/app/actions/runners/registration-token");
    expect(JSON.parse(fake.requests[1]?.body ?? "")).toEqual({ runner_event: "register", url: `${ORG_URL}/app` });
  });

  test("retries the exchange while a fresh registration token is refused", async () => {
    const { client, fake } = setup({ registrationFailures: 2 });

    await client.getRunnerGroup("Default");

    expect(fake.requests.filter((request) => request.path === "/actions/runner-registration")).toHaveLength(3);
    expect(fake.exchanges()).toBe(1);
  });

  test("gives up on a refused exchange without printing the registration token", async () => {
    const { client, fake } = setup({ registrationFailures: 10 });

    const error = await failure(client.getRunnerGroup("Default"));

    const token = fake.requests[0] ? fake.requests[1]?.authorization?.replace("RemoteAuth ", "") : undefined;
    expect(error).toMatchObject({ failure: "unauthorized", method: "POST", path: "/actions/runner-registration" });
    expect(token).toStartWith("AAAA");
    expect(error.message).not.toContain(token ?? "missing");
    expect(error.message).toContain("[redacted]");
  });

  test("refuses a service host outside the allow-list and never sends it the admin token", async () => {
    const other = bystander();
    const { client, fake } = setup({ serviceUrl: () => `${other.url.replace("127.0.0.1", "localhost")}/tenant/` });

    const error = await failure(client.getRunnerGroup("Default"));

    expect(error.failure).toBe("refused-url");
    expect(error.message).toContain("is not 127.0.0.1");
    expect(error.message).not.toContain("eyJ");
    expect(other.requests).toHaveLength(0);
    expect(serviceRequests(fake)).toHaveLength(0);
  });

  test.each([
    ["https://pipelines.actions.githubusercontent.com/abc/", undefined],
    ["https://broker.actions.githubusercontent.com/message?sessionId=1", undefined],
    ["http://pipelines.actions.githubusercontent.com/abc/", "it is not https"],
    ["https://actions.githubusercontent.com.example.com/", "its host is not under *.actions.githubusercontent.com"],
    ["https://example.com/", "its host is not under *.actions.githubusercontent.com"],
    ["https://user:secret@pipelines.actions.githubusercontent.com/", "it carries credentials"],
    ["not a url", "it is not a URL"],
  ])("judges %s against github.com's service hosts", (url, problem) => {
    expect(serviceUrlProblem(url, DEFAULT_API_URL)).toBe(problem);
  });

  test.each([
    ["https://ghe.example.com/_services/pipelines/abc", undefined],
    ["http://ghe.example.com/_services/pipelines/abc", "it is not https"],
    [
      "https://pipelines.actions.githubusercontent.com/abc/",
      "its host is not ghe.example.com, the configured API host",
    ],
  ])("judges %s against a configured API host", (url, problem) => {
    expect(serviceUrlProblem(url, "https://ghe.example.com/api/v3")).toBe(problem);
  });

  test("reuses the admin token until a minute before it expires", async () => {
    let clock = Date.now();
    const { client, fake } = setup({}, { now: () => clock });

    await client.getRunnerGroup("Default");
    await client.getRunnerGroup("Default");
    expect(fake.exchanges()).toBe(1);

    clock += HOUR_SECONDS * MS_PER_SECOND - MINUTE_MS + MS_PER_SECOND;
    await client.getRunnerGroup("Default");
    expect(fake.exchanges()).toBe(2);
  });

  test("drops an admin token the service rejects so the next call exchanges again", async () => {
    const { client, fake } = setup();
    await client.getRunnerGroup("Default");
    fake.expireAdminTokens();

    expect((await failure(client.getRunnerGroup("Default"))).failure).toBe("unauthorized");
    await client.getRunnerGroup("Default");
    expect(fake.exchanges()).toBe(2);
  });

  test("lets other callers finish an exchange that one caller stopped", async () => {
    let clock = Date.now();
    let delayNext = false;
    const { client } = setup(
      {
        route: async (_, url) => {
          if (url.pathname !== "/actions/runner-registration" || !delayNext) return undefined;
          delayNext = false;
          await Bun.sleep(EXCHANGE_DELAY_MS);
          return undefined;
        },
      },
      { now: () => clock },
    );
    const { scaleSet } = await client.ensureScaleSet({ labels: LABELS, name: "acme-linux-1", runnerGroupId: 1 });
    clock += HOUR_SECONDS * MS_PER_SECOND;
    delayNext = true;

    const stopped = failure(client.openSession(scaleSet.id, "acme-fleet/host-1", AbortSignal.timeout(ABORT_AFTER_MS)));
    const other = client.getRunnerGroup("Default");

    expect((await stopped).failure).toBe("aborted");
    expect(await other).toMatchObject({ id: 1 });
  });

  test("reads the expiry of an admin token and rejects one without it", () => {
    expect(jwtExpiry(fakeJwt({ exp: 1_700_000_000 }))).toBe(1_700_000_000 * MS_PER_SECOND);
    expect(jwtExpiry(fakeJwt({ sub: "x" }))).toBeUndefined();
    expect(jwtExpiry("opaque")).toBeUndefined();
  });
});

describe("scale sets", () => {
  test("creates a scale set with every label and updates disabled, then finds it by group and name", async () => {
    const { client, fake } = setup();
    const group = await client.getRunnerGroup("Default");

    const first = await client.ensureScaleSet({ labels: LABELS, name: "acme-linux-1", runnerGroupId: group.id });
    const second = await client.ensureScaleSet({ labels: LABELS, name: "acme-linux-1", runnerGroupId: group.id });

    expect(first).toMatchObject({ created: true, labelsMatch: true });
    expect(first.scaleSet).toMatchObject({ disableUpdate: true, name: "acme-linux-1", runnerGroupId: 1 });
    expect(second).toMatchObject({ created: false, labelsMatch: true, scaleSet: { id: first.scaleSet.id } });
    const create = serviceRequests(fake).find((request) => request.method === "POST");
    expect(JSON.parse(create?.body ?? "")).toEqual({
      labels: LABELS.map((name) => ({ name, type: "System" })),
      name: "acme-linux-1",
      RunnerSetting: { disableUpdate: true },
      runnerGroupId: 1,
    });
  });

  test("reports changed labels without patching the scale set", async () => {
    const { client, fake } = setup();
    await client.ensureScaleSet({ labels: LABELS, name: "acme-linux-1", runnerGroupId: 1 });

    const changed = await client.ensureScaleSet({
      labels: ["self-hosted", "gpu"],
      name: "acme-linux-1",
      runnerGroupId: 1,
    });

    expect(changed).toMatchObject({ created: false, labelsMatch: false });
    expect(fake.requests.some((request) => request.method === "PATCH")).toBe(false);
  });

  test("labels a scale set with its name when no labels are given", async () => {
    const { client } = setup();

    const { scaleSet } = await client.ensureScaleSet({ labels: [], name: "acme-solo", runnerGroupId: 1 });

    expect(scaleSet.labels).toEqual([{ name: "acme-solo", type: "System" }]);
  });

  test("lists, reads by id and deletes scale sets, and treats a missing one as gone", async () => {
    const { client, fake } = setup();
    const group = fake.addGroup("acme-pool");
    const created = await client.createScaleSet({ labels: LABELS, name: "acme-a", runnerGroupId: group });

    expect((await client.listScaleSets(group)).map((set) => set.name)).toEqual(["acme-a"]);
    expect(await client.getScaleSetById(created.id)).toMatchObject({ id: created.id, runnerGroupName: "acme-pool" });
    expect(await client.deleteScaleSet(created.id)).toBe("deleted");
    expect(await client.deleteScaleSet(created.id)).toBe("gone");
    expect(await client.getScaleSetById(created.id)).toBeUndefined();
    expect(await client.getScaleSet(group, "acme-a")).toBeUndefined();
  });

  test("reports a runner group that does not exist", async () => {
    const { client } = setup();

    const error = await failure(client.getRunnerGroup("missing"));

    expect(error).toMatchObject({ failure: "not-found", status: 200 });
    expect(error.message).toContain("no runner group is named missing");
  });
});

describe("argument guards", () => {
  test.each([
    ["a scale set id that is not a number", (client: ScaleSetClient) => client.deleteScaleSet(Number.NaN)],
    ["a negative runner id", (client: ScaleSetClient) => client.removeRunner(-1)],
    ["a fractional runner id", (client: ScaleSetClient) => client.getRunner(1.5)],
    ["a runner group id of zero", (client: ScaleSetClient) => client.listScaleSets(0)],
    ["an empty runner name", (client: ScaleSetClient) => client.generateJitConfig(1, { name: " " })],
    ["a runner group name with a line break", (client: ScaleSetClient) => client.getRunnerGroup("acme\npool")],
    [
      "an empty scale set label",
      (client: ScaleSetClient) => client.ensureScaleSet({ labels: ["linux", ""], name: "acme-a", runnerGroupId: 1 }),
    ],
  ])("refuses %s before any request", async (_, call) => {
    const { client, fake } = setup();

    await expect(call(client)).rejects.toThrow(RangeError);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("just-in-time runners", () => {
  test("generates a configuration that never shows up in JSON, strings or inspection", async () => {
    const { client, fake } = setup();
    const { scaleSet } = await client.ensureScaleSet({ labels: LABELS, name: "acme-linux-1", runnerGroupId: 1 });

    const jit = await client.generateJitConfig(scaleSet.id, { name: "acme-linux-1-a1b2c3" });

    const stored = fake.runners.get(jit.runner.id);
    expect(jit.runner).toEqual({ id: stored?.id ?? 0, name: "acme-linux-1-a1b2c3", scaleSetId: scaleSet.id });
    expect(jit.jitConfig.reveal()).toBe(stored?.jitConfig ?? "missing");
    expect(JSON.stringify(jit)).not.toContain(stored?.jitConfig ?? "missing");
    expect(String(jit.jitConfig)).toBe("[redacted]");
    expect(Bun.inspect(jit)).not.toContain(stored?.jitConfig ?? "missing");
    const generate = serviceRequests(fake).find((request) => request.path.includes("generatejitconfig"));
    expect(JSON.parse(generate?.body ?? "")).toEqual({ name: "acme-linux-1-a1b2c3", workFolder: "_work" });
  });

  test("reports a name collision, finds the leftover runner by name and removes it", async () => {
    const { client, fake } = setup();
    const { scaleSet } = await client.ensureScaleSet({ labels: LABELS, name: "acme-linux-1", runnerGroupId: 1 });
    const first = await client.generateJitConfig(scaleSet.id, { name: "acme-linux-1-ffffff" });

    const collision = await failure(client.generateJitConfig(scaleSet.id, { name: "acme-linux-1-ffffff" }));
    const leftover = await client.findRunnerByName("acme-linux-1-ffffff");

    expect(collision).toMatchObject({ failure: "runner-exists", status: CONFLICT });
    expect(leftover).toEqual({ id: first.runner.id, name: "acme-linux-1-ffffff", scaleSetId: scaleSet.id });
    expect(serviceRequests(fake).filter((request) => request.path.includes("generatejitconfig"))).toHaveLength(2);
    expect(await client.removeRunner(first.runner.id)).toBe("removed");
    expect(await client.getRunner(first.runner.id)).toBeUndefined();
    expect(await client.removeRunner(first.runner.id)).toBe("gone");
    expect(await client.findRunnerByName("acme-linux-1-ffffff")).toBeUndefined();
  });

  test("reports a runner that is still running a job as busy", async () => {
    const { client, fake } = setup();
    const { scaleSet } = await client.ensureScaleSet({ labels: LABELS, name: "acme-linux-1", runnerGroupId: 1 });
    const { runner } = await client.generateJitConfig(scaleSet.id, { name: "acme-linux-1-000001" });
    const stored = fake.runners.get(runner.id);
    if (stored) stored.busy = true;

    expect(await client.getRunner(runner.id)).toEqual(runner);
    expect(await client.removeRunner(runner.id)).toBe("busy");
  });
});

describe("scale set transport", () => {
  test("never follows a redirect from the service", async () => {
    const other = bystander();
    const { client } = setup({
      route: (_, url) =>
        url.pathname.startsWith("/tenant/")
          ? new Response(null, { headers: { location: `${other.url}/steal` }, status: FOUND })
          : undefined,
    });

    const error = await failure(client.getRunnerGroup("Default"));

    expect(error).toMatchObject({ failure: "redirect", status: FOUND });
    expect(other.requests).toHaveLength(0);
  });

  test("retries a server error on a read but never repeats a scale set it may have created", async () => {
    let reads = 0;
    const { client, fake } = setup({
      route: (request, url) => {
        if (!url.pathname.endsWith("/runnerscalesets")) return undefined;
        if (request.method === "GET" && ++reads === 1) return new Response("busy", { status: SERVICE_UNAVAILABLE });
        if (request.method === "POST") return new Response("down", { status: BAD_GATEWAY });
        return undefined;
      },
    });

    const error = await failure(client.ensureScaleSet({ labels: LABELS, name: "acme-linux-1", runnerGroupId: 1 }));

    expect(reads).toBe(2);
    expect(error).toMatchObject({ failure: "server", method: "POST", status: BAD_GATEWAY });
    expect(serviceRequests(fake).filter((request) => request.method === "POST")).toHaveLength(1);
  });

  test("keeps the admin token and long secrets out of service errors", async () => {
    const { client } = setup({
      route: (request, url) =>
        url.pathname.startsWith("/tenant/")
          ? Response.json(
              {
                message: `rejected ${request.headers.get("authorization")} and ${"Q".repeat(90)}`,
                typeName: "GitHub.DistributedTask.WebApi.InvalidTaskAgentVersionException",
              },
              { status: 400 },
            )
          : undefined,
    });

    const error = await failure(client.getRunnerGroup("Default"));

    expect(error).toMatchObject({ failure: "bad-request", status: 400 });
    expect(error.message).toContain("rejected [redacted]");
    expect(error.message).not.toContain("eyJ");
    expect(error.message).not.toContain("Q".repeat(64));
  });

  test("reads a response that starts with a byte order mark", async () => {
    const { client } = setup({
      route: (_, url) =>
        url.pathname.endsWith("/runnergroups/")
          ? new Response(`﻿${JSON.stringify({ count: 1, value: [{ id: 4, name: "acme" }] })}`, {
              headers: { "content-type": "application/json" },
            })
          : undefined,
    });

    expect(await client.getRunnerGroup("acme")).toEqual({ id: 4, isDefault: false, name: "acme", size: 0 });
  });
});

describe("upstream notice", () => {
  test("names the pinned upstream tag and ships with the package", async () => {
    const notices = await readFile(join(PACKAGE_ROOT, "THIRD_PARTY_NOTICES.md"), "utf8");
    const manifest = JSON.parse(await readFile(join(PACKAGE_ROOT, "package.json"), "utf8")) as { files: string[] };

    expect(notices).toContain(`## ${SCALESET_UPSTREAM.repository} ${SCALESET_UPSTREAM.tag}`);
    expect(notices).toContain("Copyright GitHub, Inc.");
    expect(notices).toContain("MIT License");
    expect(manifest.files).toContain("THIRD_PARTY_NOTICES.md");
  });
});
