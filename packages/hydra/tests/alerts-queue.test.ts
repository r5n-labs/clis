import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Alert,
  type AlertSink,
  type AlertStore,
  alertQueuePath,
  type Clock,
  createAlertQueue,
  type Delivery,
  fileAlertStore,
  MAX_QUEUED_PER_SINK,
  MAX_TEXT_LENGTH,
  memoryAlertStore,
  renderAlert,
  undeliveredAlerts,
} from "../src/alerts";
import type { SinkName } from "../src/config/alerts";

const MINUTE = 60_000;
const START = Date.parse("2026-01-01T12:00:00Z");
const DELIVERED: Delivery = { outcome: "delivered", status: 200 };
const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;
const MODE_BITS = 0o777;
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

type FakeSink = AlertSink & { change(): void; texts: string[] };

function fakeSink(name: SinkName, answer: (text: string) => Delivery = () => DELIVERED): FakeSink {
  const texts: string[] = [];
  let version = 1;
  return {
    change() {
      version++;
    },
    describe: `fake ${name}`,
    name,
    async send(text) {
      texts.push(text);
      return answer(text);
    },
    signature: () => `v${version}`,
    texts,
  };
}

function clock(): Clock & { advance(ms: number): void } {
  let now = START;
  return {
    advance(ms) {
      now += ms;
    },
    now: () => now,
    sleep: async () => undefined,
  };
}

function queueOf(sinks: AlertSink[], time = clock(), store: AlertStore = memoryAlertStore()) {
  return { queue: createAlertQueue({ clock: time, fleet: "acme", sinks, store }), time };
}

const quarantine = (pool = "linux"): Alert => ({ pool, reason: "slot-quarantined", slot: `acme-${pool}-0001` });

describe("the alert queue", () => {
  test("sends one message per pool and reason in 15 minutes and counts the repeats into the next", async () => {
    const discord = fakeSink("discord");
    const { queue, time } = queueOf([discord]);

    queue.raise(quarantine());
    time.advance(MINUTE);
    queue.raise(quarantine());
    queue.raise(quarantine());
    queue.raise(quarantine("macos"));
    await queue.deliver();
    time.advance(13 * MINUTE);
    await queue.deliver();

    expect(discord.texts).toHaveLength(2);
    expect(discord.texts[0]).toContain("slot-quarantined: a slot was quarantined");
    expect(discord.texts[0]).toContain("fleet acme · pool linux · slot acme-linux-0001");
    expect(discord.texts[0]).not.toContain("count");

    time.advance(MINUTE);
    await queue.deliver();

    expect(discord.texts).toHaveLength(3);
    expect(discord.texts[2]).toContain("pool linux");
    expect(discord.texts[2]).toContain("count 2 since 2026-01-01T12:01:00Z");
  });

  test("sends at most 10 messages per sink in 10 minutes and the held ones as one digest when the window ends", async () => {
    const discord = fakeSink("discord");
    const { queue, time } = queueOf([discord]);

    for (let index = 1; index <= 14; index++) queue.raise(quarantine(`pool-${index}`));
    await queue.deliver();
    time.advance(9 * MINUTE);
    await queue.deliver();

    expect(discord.texts).toHaveLength(10);

    time.advance(MINUTE);
    await queue.deliver();

    expect(discord.texts).toHaveLength(11);
    const digest = discord.texts[10] as string;
    expect(digest).toContain("[hydra] digest: 4 alerts held back from 2026-01-01T12:00:00Z to 2026-01-01T12:10:00Z");
    for (const pool of ["pool-11", "pool-12", "pool-13", "pool-14"]) {
      expect(digest).toContain(`1 × slot-quarantined · pool ${pool}`);
    }
    expect(queue.snapshot().messages).toEqual([]);
  });

  test("stops a sink that Discord refuses until its settings change, and tells the other sink", async () => {
    let refuse = true;
    const discord = fakeSink("discord", () =>
      refuse ? { detail: "Discord refused the webhook", outcome: "stopped", status: 404 } : DELIVERED,
    );
    const command = fakeSink("command");
    const { queue, time } = queueOf([discord, command]);

    queue.raise(quarantine());
    await queue.deliver();
    queue.raise({ pool: "linux", reason: "pool-degraded" });
    time.advance(MINUTE);
    await queue.deliver();

    expect(discord.texts).toHaveLength(1);
    expect(command.texts).toHaveLength(3);
    expect(command.texts[1]).toContain("sink-stopped");
    expect(command.texts[1]).toContain("fake discord: Discord refused the webhook (HTTP 404)");
    expect(queue.snapshot().stopped.discord).toMatchObject({ signature: "v1", status: 404 });

    refuse = false;
    discord.change();
    await queue.deliver();

    expect(discord.texts).toHaveLength(3);
    expect(queue.snapshot().stopped).toEqual({});
    expect(queue.snapshot().messages).toEqual([]);
  });

  test("retries a failed sink with backoff, never drops its alerts and reports them through the other sink after an hour", async () => {
    const command = fakeSink("command", () => ({ detail: "notify exited with 1", outcome: "failed" }));
    const discord = fakeSink("discord");
    const { queue, time } = queueOf([command, discord]);

    queue.raise(quarantine());
    await queue.deliver();
    time.advance(20_000);
    await queue.deliver();

    expect(command.texts).toHaveLength(1);

    time.advance(11_000);
    await queue.deliver();

    expect(command.texts).toHaveLength(2);
    expect(undeliveredAlerts(queue.snapshot(), time.now(), ["command", "discord"])).toEqual([]);

    time.advance(60 * MINUTE);
    await queue.deliver();

    expect(undeliveredAlerts(queue.snapshot(), time.now(), ["command", "discord"])).toEqual([
      { count: 1, error: "notify exited with 1", oldest: START, sink: "command" },
    ]);
    await queue.deliver();
    expect(discord.texts.at(-1)).toContain("alert-undelivered");
    expect(discord.texts.at(-1)).toContain("1 alert for the command sink, the oldest from 2026-01-01T12:00:00Z");
  });

  test("holds every alert of a failing sink until its backoff ends, not just the one that failed", async () => {
    let down = true;
    const command = fakeSink("command", () => (down ? { detail: "down", outcome: "failed" } : DELIVERED));
    const { queue, time } = queueOf([command]);

    for (const pool of ["a", "b", "c"]) queue.raise(quarantine(pool));
    for (let round = 0; round < 5; round++) {
      await queue.deliver();
      time.advance(5_000);
    }

    expect(command.texts).toHaveLength(1);

    down = false;
    time.advance(10_000);
    await queue.deliver();

    expect(command.texts).toHaveLength(4);
    expect(queue.snapshot().messages).toEqual([]);
  });

  test("sends each alert once when deliveries overlap", async () => {
    const discord = fakeSink("discord");
    const slow: AlertSink = {
      ...discord,
      async send(text) {
        await Bun.sleep(5);
        return discord.send(text);
      },
    };
    const { queue } = queueOf([slow]);

    queue.raise(quarantine());
    await Promise.all([queue.deliver(), queue.deliver()]);

    expect(discord.texts).toHaveLength(1);
  });

  test("raises nothing about alerts left for a sink that is no longer configured", async () => {
    const store = memoryAlertStore();
    const time = clock();
    const failing = fakeSink("command", () => ({ detail: "down", outcome: "failed" }));
    const first = queueOf([failing, fakeSink("discord")], time, store);
    first.queue.raise(quarantine());
    await first.queue.deliver();

    const discord = fakeSink("discord");
    const second = queueOf([discord], time, store);
    time.advance(2 * 60 * MINUTE);
    await second.queue.deliver();
    await second.queue.deliver();

    expect(discord.texts).toEqual([]);
    expect(undeliveredAlerts(second.queue.snapshot(), time.now(), ["discord"])).toEqual([]);
  });

  test("keeps each sink's backlog bounded by folding it into a digest", async () => {
    const command = fakeSink("command", () => ({ detail: "down", outcome: "failed" }));
    const { queue } = queueOf([command]);

    for (let index = 0; index <= MAX_QUEUED_PER_SINK; index++) queue.raise(quarantine(`pool-${index}`));

    const messages = queue.snapshot().messages;
    expect(messages.map((message) => message.kind)).toEqual(["digest", "alert"]);
    expect(messages[0]?.items.reduce((sum, item) => sum + item.count, 0)).toBe(MAX_QUEUED_PER_SINK);
  });

  test("keeps its queue in a private file that a restarted queue picks up", async () => {
    const home = mkdtempSync(join(tmpdir(), "hydra-alert-queue-"));
    roots.push(home);
    const failing = fakeSink("discord", () => ({ detail: "Discord returned 502", outcome: "failed", status: 502 }));
    const first = queueOf([failing], clock(), fileAlertStore(home));
    first.queue.raise(quarantine());
    await first.queue.deliver();

    const discord = fakeSink("discord");
    const time = clock();
    time.advance(MINUTE);
    const second = queueOf([discord], time, fileAlertStore(home));
    await second.queue.deliver();

    expect(discord.texts).toHaveLength(1);
    expect(discord.texts[0]).toContain("slot-quarantined");
    expect(statSync(join(home, "alerts")).mode & MODE_BITS).toBe(PRIVATE_DIR);
    expect(statSync(alertQueuePath(home)).mode & MODE_BITS).toBe(PRIVATE_FILE);
  });
});

describe("alert text", () => {
  test("is a fixed format that keeps names, repositories and details to safe characters and 1500 characters", () => {
    const text = renderAlert(
      {
        detail: `\`\`\`\n@everyone ${"x".repeat(2000)}`,
        pool: "linux\n@here",
        reason: "foreign-runner",
        repository: "acme/widgets](https://example.com)",
        slot: "acme-linux-0001",
      },
      { at: START, count: 1, fleet: "acme" },
    );

    expect(text.length).toBeLessThanOrEqual(MAX_TEXT_LENGTH);
    expect(text).not.toContain("`");
    expect(text).toContain("pool linux__here");
    expect(text).toContain("repository (not a repository name)");
    expect(text.split("\n")).toHaveLength(5);
    expect(text.endsWith("time 2026-01-01T12:00:00Z")).toBe(true);
  });
});
