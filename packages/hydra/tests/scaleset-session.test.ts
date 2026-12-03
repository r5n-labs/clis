import { afterEach, describe, expect, test } from "bun:test";
import { createGitHubClient } from "../src/github";
import {
  createScaleSetClient,
  MAX_CAPACITY,
  ScaleSetApiError,
  type ScaleSetClient,
  type ServiceHttpOptions,
} from "../src/github/scaleset";
import {
  type FakeScaleSetOptions,
  type FakeScaleSetService,
  fakeScaleSetService,
  INSTALLATION_TOKEN,
  job,
  MAX_BODY_JOBS,
} from "./helpers/fake-scaleset";

const OWNER = "acme-fleet/host-1";
const LABELS = ["self-hosted", "linux"];
const CONFLICT = 409;
const TRUNCATED_JOBS = 60;
const LONG_HOLD_MS = 5_000;
const ABORT_AFTER_MS = 20;
const QUICK_MS = 1_000;
const fakes: FakeScaleSetService[] = [];

async function setup(options: FakeScaleSetOptions = {}, http: ServiceHttpOptions = {}) {
  const fake = fakeScaleSetService(options);
  fakes.push(fake);
  const github = createGitHubClient({ apiUrl: fake.url, auth: { token: async () => INSTALLATION_TOKEN } });
  const client: ScaleSetClient = createScaleSetClient({
    apiUrl: fake.url,
    github,
    http: { pollTimeoutMs: LONG_HOLD_MS, retryBaseMs: 1, retryMaxMs: 2, ...http },
    url: "https://github.com/acme",
  });
  const { scaleSet } = await client.ensureScaleSet({ labels: LABELS, name: "acme-linux-1", runnerGroupId: 1 });
  return { client, fake, scaleSetId: scaleSet.id };
}

async function failure(promise: Promise<unknown>): Promise<ScaleSetApiError> {
  const error = await promise.then(
    () => undefined,
    (cause: unknown) => cause,
  );
  if (!(error instanceof ScaleSetApiError)) throw new Error(`Expected a ScaleSetApiError, got ${String(error)}`);
  return error;
}

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
});

describe("message sessions", () => {
  test("opens one session per scale set, refuses a second with a conflict and closes it", async () => {
    const { client, fake, scaleSetId } = await setup();

    const session = await client.openSession(scaleSetId, OWNER);
    const conflict = await failure(client.openSession(scaleSetId, OWNER));

    expect(session.info()).toMatchObject({ ownerName: OWNER, scaleSetId });
    expect(session.statistics().totalAssignedJobs).toBe(0);
    expect(conflict).toMatchObject({ failure: "conflict", status: CONFLICT });
    expect(conflict.message).toContain("already has a session");
    await session.close();
    expect(fake.sessions.size).toBe(0);
    await session.close();
    expect((await client.openSession(scaleSetId, OWNER)).info().id).not.toBe(session.info().id);
  });

  test("refuses a message queue URL outside the allow-list and closes the session it opened", async () => {
    const { client, fake, scaleSetId } = await setup({
      queueUrl: (url, id) => `${url.replace("127.0.0.1", "localhost")}/queue/${id}`,
    });

    const error = await failure(client.openSession(scaleSetId, OWNER));

    expect(error.failure).toBe("refused-url");
    expect(error.message).toContain("refused the message queue URL");
    expect(error.message).not.toContain("eyJ");
    expect(fake.sessions.size).toBe(0);
    expect(fake.requests.some((request) => request.path.startsWith("/queue/"))).toBe(false);
  });

  test("long-polls with the advertised capacity and returns nothing when the poll ends with 202", async () => {
    const { client, fake, scaleSetId } = await setup();
    const session = await client.openSession(scaleSetId, OWNER);

    expect(await session.getMessage(0, 3)).toBeUndefined();
    expect(await session.getMessage(0, 0)).toBeUndefined();

    expect(fake.capacities).toEqual([3, 0]);
    const poll = fake.requests.find((request) => request.path.startsWith("/queue/"));
    expect(poll?.authorization).toBe(`Bearer ${fake.sessions.get(session.info().id)?.queueToken}`);
    expect(poll?.path).not.toContain("lastMessageId");
  });

  test("redelivers a message until it is acknowledged and passes the last message id", async () => {
    const { client, fake, scaleSetId } = await setup();
    const session = await client.openSession(scaleSetId, OWNER);
    const id = fake.enqueue(scaleSetId, [job("JobAssigned", 7)]);

    expect((await session.getMessage(0, 2))?.id).toBe(id);
    expect((await session.getMessage(0, 2))?.id).toBe(id);
    await session.deleteMessage(id);
    expect(await session.getMessage(id, 2)).toBeUndefined();

    expect(fake.acks).toEqual([id]);
    expect(fake.lastMessageIds).toEqual(["", "", String(id)]);
  });

  test("keeps the authoritative statistics when the body is truncated at 50 jobs", async () => {
    const { client, fake, scaleSetId } = await setup();
    const session = await client.openSession(scaleSetId, OWNER);
    const jobs = Array.from({ length: TRUNCATED_JOBS }, (_, index) => job("JobAssigned", index + 1));
    fake.enqueue(scaleSetId, jobs, { totalAssignedJobs: TRUNCATED_JOBS });

    const message = await session.getMessage(0, TRUNCATED_JOBS);

    expect(message?.jobsAssigned).toHaveLength(MAX_BODY_JOBS);
    expect(message?.statistics.totalAssignedJobs).toBe(TRUNCATED_JOBS);
  });

  test("decodes each job message type and ignores types it does not know", async () => {
    const { client, fake, scaleSetId } = await setup();
    const session = await client.openSession(scaleSetId, OWNER);
    fake.enqueue(scaleSetId, [
      job("JobAvailable", 1, { acquireJobUrl: "https://example.com/acquire/1" }),
      job("JobAssigned", 2),
      job("JobStarted", 3, { runnerId: 101, runnerName: "acme-linux-1-aaaaaa" }),
      job("JobCompleted", 4, { result: "succeeded", runnerId: 101, runnerName: "acme-linux-1-aaaaaa" }),
      job("JobFromTheFuture", 5),
      { messageType: "JobAssigned", runnerRequestId: 0 },
    ]);

    const message = await session.getMessage(0, 1);

    expect(message?.jobsAvailable).toEqual([
      expect.objectContaining({ acquireJobUrl: "https://example.com/acquire/1", runnerRequestId: 1 }),
    ]);
    expect(message?.jobsAssigned.map((assigned) => assigned.runnerRequestId)).toEqual([2, 0]);
    expect(message?.jobsAssigned[0]).not.toHaveProperty("messageType");
    expect(message?.jobsAssigned[1]).toMatchObject({ jobId: "", repositoryName: "", requestLabels: [] });
    expect(message?.jobsStarted).toEqual([
      expect.objectContaining({ runnerId: 101, runnerName: "acme-linux-1-aaaaaa", runnerRequestId: 3 }),
    ]);
    expect(message?.jobsCompleted).toEqual([
      expect.objectContaining({ repositoryName: "app", result: "succeeded", runnerRequestId: 4 }),
    ]);
  });

  test("shows a job that no runner took in time as assigned, then completed as canceled, then assigned again", async () => {
    const { client, fake, scaleSetId } = await setup();
    const session = await client.openSession(scaleSetId, OWNER);
    fake.enqueue(scaleSetId, [job("JobAssigned", 7)]);
    fake.enqueue(scaleSetId, [job("JobCompleted", 7, { result: "canceled" })], { totalAssignedJobs: 0 });
    fake.enqueue(scaleSetId, [job("JobAssigned", 7)]);

    const seen: string[] = [];
    let last = 0;
    for (let index = 0; index < 3; index++) {
      const message = await session.getMessage(last, 1);
      if (!message) throw new Error("expected a message");
      seen.push(
        ...message.jobsAssigned.map((entry) => `assigned ${entry.runnerRequestId}`),
        ...message.jobsCompleted.map((entry) => `${entry.result} ${entry.runnerRequestId}`),
        `assigned total ${message.statistics.totalAssignedJobs}`,
      );
      await session.deleteMessage(message.id);
      last = message.id;
    }

    expect(seen).toEqual([
      "assigned 7",
      "assigned total 1",
      "canceled 7",
      "assigned total 0",
      "assigned 7",
      "assigned total 1",
    ]);
  });

  test("refreshes an expired queue token once and retries the poll, the acknowledgement and the acquisition", async () => {
    const { client, fake, scaleSetId } = await setup();
    const session = await client.openSession(scaleSetId, OWNER);
    const id = fake.enqueue(scaleSetId, [job("JobAvailable", 11)]);

    fake.expireQueueTokens();
    expect((await session.getMessage(0, 1))?.id).toBe(id);
    fake.expireQueueTokens();
    await session.deleteMessage(id);
    fake.expireQueueTokens();
    expect(await session.acquireJobs([11])).toEqual([11]);

    expect(fake.requests.filter((request) => request.method === "PATCH")).toHaveLength(3);
    expect(fake.acks).toEqual([id]);
  });

  test("keeps the last statistics when a refreshed session leaves them out, and refuses a new one without them", async () => {
    const { client, fake, scaleSetId } = await setup();
    fake.enqueue(scaleSetId, [job("JobAssigned", 1)]);
    const session = await client.openSession(scaleSetId, OWNER);

    fake.omitSessionStatistics();
    fake.expireQueueTokens();
    expect((await session.getMessage(0, 1))?.statistics.totalAssignedJobs).toBe(1);
    expect(session.statistics().totalAssignedJobs).toBe(1);
    await session.close();

    const error = await failure(client.openSession(scaleSetId, OWNER));
    expect(error).toMatchObject({ failure: "response" });
    expect(error.message).toContain("the session carries no statistics");
    expect(fake.sessions.size).toBe(0);
  });

  test("acquires jobs, and acquiring the same jobs again changes nothing", async () => {
    const { client, fake, scaleSetId } = await setup();
    const session = await client.openSession(scaleSetId, OWNER);

    expect(await session.acquireJobs([1, 2])).toEqual([1, 2]);
    expect(await session.acquireJobs([1, 2])).toEqual([1, 2]);
    expect(await session.acquireJobs([])).toEqual([]);

    expect([...fake.acquired]).toEqual([1, 2]);
    expect(fake.acquireCalls).toHaveLength(2);
    const acquire = fake.requests.find((request) => request.path.includes("acquirejobs"));
    expect(acquire?.authorization).toBe(`Bearer ${fake.sessions.get(session.info().id)?.queueToken}`);
  });

  test("stops on a message type it does not know", async () => {
    const { client, scaleSetId } = await setup({
      route: (request, url) =>
        url.pathname.startsWith("/queue/") && request.method === "GET"
          ? Response.json({ body: "", messageId: 5, messageType: "RunnerScaleSetLegacyMessages", statistics: {} })
          : undefined,
    });
    const session = await client.openSession(scaleSetId, OWNER);

    const error = await failure(session.getMessage(0, 1));

    expect(error.failure).toBe("unsupported-message");
    expect(error.message).toContain('unsupported message type "RunnerScaleSetLegacyMessages"');
  });

  test.each([-1, 1.5, MAX_CAPACITY + 1])("refuses to advertise a capacity of %d", async (capacity) => {
    const { client, scaleSetId } = await setup();
    const session = await client.openSession(scaleSetId, OWNER);

    await expect(session.getMessage(0, capacity)).rejects.toThrow(RangeError);
  });

  test("refuses message and job ids that are not whole numbers before any request", async () => {
    const { client, fake, scaleSetId } = await setup();
    const session = await client.openSession(scaleSetId, OWNER);
    const before = fake.requests.length;

    await expect(session.deleteMessage(-1)).rejects.toThrow(RangeError);
    await expect(session.getMessage(Number.NaN, 1)).rejects.toThrow(RangeError);
    await expect(session.acquireJobs([1, 2.5])).rejects.toThrow(RangeError);
    await expect(client.openSession(scaleSetId, "")).rejects.toThrow(RangeError);
    expect(fake.requests).toHaveLength(before);
  });

  test("stops a long poll as soon as the caller aborts it", async () => {
    const { client, scaleSetId } = await setup({ holdMs: LONG_HOLD_MS });
    const session = await client.openSession(scaleSetId, OWNER);
    const started = Date.now();

    const error = await failure(session.getMessage(0, 1, AbortSignal.timeout(ABORT_AFTER_MS)));

    expect(error.failure).toBe("aborted");
    expect(Date.now() - started).toBeLessThan(QUICK_MS);
  });

  test("bounds each poll attempt and retries it before giving up", async () => {
    const { client, fake, scaleSetId } = await setup({ holdMs: LONG_HOLD_MS }, { maxRetries: 2, pollTimeoutMs: 30 });
    const session = await client.openSession(scaleSetId, OWNER);

    const error = await failure(session.getMessage(0, 1));

    expect(error).toMatchObject({ failure: "timeout", status: undefined });
    expect(fake.requests.filter((request) => request.path.startsWith("/queue/"))).toHaveLength(3);
  });
});
