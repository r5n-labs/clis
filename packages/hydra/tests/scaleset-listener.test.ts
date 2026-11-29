import { afterEach, describe, expect, test } from "bun:test";
import { createGitHubClient } from "../src/github";
import {
  createScaleSetClient,
  INITIAL_MESSAGE_ID,
  runScaleSetListener,
  type ScaleSetMessage,
  type ScaleSetSession,
} from "../src/github/scaleset";
import { type FakeScaleSetService, fakeScaleSetService, INSTALLATION_TOKEN, job } from "./helpers/fake-scaleset";

const OWNER = "acme-fleet/host-1";
const fakes: FakeScaleSetService[] = [];

async function setup(): Promise<{ fake: FakeScaleSetService; scaleSetId: number; session: ScaleSetSession }> {
  const fake = fakeScaleSetService();
  fakes.push(fake);
  const client = createScaleSetClient({
    apiUrl: fake.url,
    github: createGitHubClient({ apiUrl: fake.url, auth: { token: async () => INSTALLATION_TOKEN } }),
    http: { retryBaseMs: 1, retryMaxMs: 2 },
    url: "https://github.com/acme",
  });
  const { scaleSet } = await client.ensureScaleSet({ labels: ["linux"], name: "acme-linux-1", runnerGroupId: 1 });
  return { fake, scaleSetId: scaleSet.id, session: await client.openSession(scaleSet.id, OWNER) };
}

function describeMessage(message: ScaleSetMessage | undefined): string {
  if (!message) return "nothing";
  return message.id === INITIAL_MESSAGE_ID
    ? `initial ${message.statistics.totalAssignedJobs}`
    : `message ${message.id} assigned ${message.statistics.totalAssignedJobs}`;
}

afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
});

describe("scale set listener", () => {
  test("hands over the session statistics first, then every poll, and acknowledges after each handled message", async () => {
    const { fake, scaleSetId, session } = await setup();
    const id = fake.enqueue(scaleSetId, [job("JobAssigned", 1), job("JobAssigned", 2)]);
    const controller = new AbortController();
    const seen: string[] = [];

    await runScaleSetListener({
      capacity: () => 4,
      async handle(message) {
        seen.push(`${describeMessage(message)}; acked ${fake.acks.length}`);
        if (seen.length === 3) controller.abort();
      },
      session,
      signal: controller.signal,
    });

    expect(seen).toEqual(["initial 0; acked 0", `message ${id} assigned 2; acked 0`, "nothing; acked 1"]);
    expect(fake.acks).toEqual([id]);
    expect(fake.capacities).toEqual([4, 4]);
    expect(fake.lastMessageIds).toEqual(["", String(id)]);
  });

  test("stops without acknowledging when handling fails, so the next listener sees the message again", async () => {
    const { fake, scaleSetId, session } = await setup();
    const id = fake.enqueue(scaleSetId, [job("JobAssigned", 1)]);
    const failing = runScaleSetListener({
      capacity: () => 1,
      async handle(message) {
        if (message && message.id !== INITIAL_MESSAGE_ID) throw new Error("no lease");
      },
      session,
      signal: new AbortController().signal,
    });

    await expect(failing).rejects.toThrow("no lease");
    expect(fake.acks).toEqual([]);

    const controller = new AbortController();
    const redelivered: number[] = [];
    await runScaleSetListener({
      capacity: () => 1,
      async handle(message) {
        if (message && message.id !== INITIAL_MESSAGE_ID) redelivered.push(message.id);
        if (message === undefined) controller.abort();
      },
      session,
      signal: controller.signal,
    });

    expect(redelivered).toEqual([id]);
    expect(fake.acks).toEqual([id]);
  });

  test("advertises the capacity the pool sets while it runs", async () => {
    const { fake, session } = await setup();
    const controller = new AbortController();
    let capacity = 2;
    let polls = 0;

    await runScaleSetListener({
      capacity: () => capacity,
      async handle(message) {
        if (message?.id === INITIAL_MESSAGE_ID) return;
        polls++;
        capacity = 0;
        if (polls === 2) controller.abort();
      },
      session,
      signal: controller.signal,
    });

    expect(fake.capacities).toEqual([2, 0]);
  });

  test("returns quietly when stopped during a long poll", async () => {
    const { session } = await setup();
    const controller = new AbortController();
    const calls: string[] = [];
    setTimeout(() => controller.abort(), 10);

    await runScaleSetListener({
      capacity: () => 1,
      async handle(message) {
        calls.push(describeMessage(message));
      },
      session,
      signal: controller.signal,
    });

    expect(calls[0]).toBe("initial 0");
  });

  test("lets the handler acquire the available jobs of a message", async () => {
    const { fake, scaleSetId, session } = await setup();
    fake.enqueue(scaleSetId, [job("JobAvailable", 21), job("JobAvailable", 22)]);
    const controller = new AbortController();

    await runScaleSetListener({
      capacity: () => 2,
      async handle(message) {
        if (!message || message.id === INITIAL_MESSAGE_ID) return;
        await session.acquireJobs(message.jobsAvailable.map((available) => available.runnerRequestId));
        controller.abort();
      },
      session,
      signal: controller.signal,
    });

    expect([...fake.acquired]).toEqual([21, 22]);
    expect(fake.acks).toHaveLength(1);
  });
});
