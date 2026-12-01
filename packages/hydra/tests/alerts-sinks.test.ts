import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Clock, commandSink, type Delivery, discordSink, parseWebhookUrl } from "../src/alerts";
import type { DiscordSinkConfig } from "../src/config/alerts";
import {
  BOT_TOKEN,
  CHANNEL_ID,
  type FakeDiscord,
  fakeDiscord,
  WEBHOOK_ID,
  WEBHOOK_TOKEN,
  WEBHOOK_URL,
} from "./helpers/fake-discord";

const SECRET_MODE = 0o600;
const OPEN_MODE = 0o644;
const EXECUTABLE_MODE = 0o755;
const USER_AGENT = "DiscordBot (https://example.com, 1.0.0)";
const SHELL_VARIABLES: ReadonlySet<string> = new Set(["OLDPWD", "PWD", "SHLVL", "_", "__CF_USER_TEXT_ENCODING"]);
const roots: string[] = [];
const servers: FakeDiscord[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop();
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function directory(): string {
  const root = mkdtempSync(join(tmpdir(), "hydra-alert-sinks-"));
  roots.push(root);
  return root;
}

function secret(root: string, name: string, content: string, mode = SECRET_MODE): string {
  const path = join(root, name);
  writeFileSync(path, `${content}\n`, { mode });
  chmodSync(path, mode);
  return path;
}

function discord(reply?: Parameters<typeof fakeDiscord>[0]): FakeDiscord {
  const server = fakeDiscord(reply);
  servers.push(server);
  return server;
}

function fakeClock(): Clock & { slept: number[] } {
  let now = Date.parse("2026-01-01T00:00:00Z");
  const slept: number[] = [];
  return {
    now: () => now,
    async sleep(ms) {
      slept.push(ms);
      now += ms;
    },
    slept,
  };
}

function sink(config: DiscordSinkConfig, server: FakeDiscord, clock: Clock = fakeClock()) {
  return discordSink(config, { apiUrl: server.url, clock, userAgent: USER_AGENT });
}

function expectNoSecret(delivery: Delivery): void {
  const text = JSON.stringify(delivery);
  for (const value of [WEBHOOK_TOKEN, WEBHOOK_URL, BOT_TOKEN]) expect(text).not.toContain(value);
}

describe("the Discord sink", () => {
  test("posts to the webhook's execute URL with no mentions allowed and reports the message id", async () => {
    const server = discord();
    const webhookFile = secret(directory(), "webhook", WEBHOOK_URL);

    const delivery = await sink({ webhookFile }, server).send("[hydra] test: @everyone <@123>");

    expect(delivery).toEqual({ messageId: "1300000000000000001", outcome: "delivered", status: 200 });
    expect(server.posts).toHaveLength(1);
    const [post] = server.posts;
    expect(post?.path).toBe(`/api/v10/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}?wait=true`);
    expect(post?.authorization).toBeNull();
    expect(post?.userAgent).toBe(USER_AGENT);
    expect(post?.body.allowed_mentions).toEqual({ parse: [] });
    expect(post?.body.content).toBe("```\n[hydra] test: @everyone <@123>\n```");
  });

  test("posts as a bot to its channel with the token only in the Authorization header", async () => {
    const server = discord();
    const botTokenFile = secret(directory(), "bot", BOT_TOKEN);

    const delivery = await sink({ botTokenFile, channelId: CHANNEL_ID }, server).send("hello");

    expect(delivery.outcome).toBe("delivered");
    const [post] = server.posts;
    expect(post?.path).toBe(`/api/v10/channels/${CHANNEL_ID}/messages`);
    expect(post?.authorization).toBe(`Bot ${BOT_TOKEN}`);
    expect(post?.body.allowed_mentions).toEqual({ parse: [] });
  });

  test("waits out a 429 for its retry_after and then delivers", async () => {
    const server = discord((_, index) =>
      index === 0
        ? Response.json({ global: false, message: "slow down", retry_after: 2.5 }, { status: 429 })
        : undefined,
    );
    const clock = fakeClock();
    const webhookFile = secret(directory(), "webhook", WEBHOOK_URL);

    const delivery = await sink({ webhookFile }, server, clock).send("one");

    expect(delivery.outcome).toBe("delivered");
    expect(server.posts).toHaveLength(2);
    expect(clock.slept).toEqual([2500]);
  });

  test("waits for the bucket to reset before the next post once Discord reports none remaining", async () => {
    const server = discord(
      (_, index) =>
        new Response(JSON.stringify({ id: String(index + 1) }), {
          headers: {
            "Content-Type": "application/json",
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset-After": "1.5",
          },
        }),
    );
    const clock = fakeClock();
    const target = sink({ webhookFile: secret(directory(), "webhook", WEBHOOK_URL) }, server, clock);

    await target.send("one");
    expect(clock.slept).toEqual([]);
    await target.send("two");

    expect(clock.slept).toEqual([1500]);
    expect(server.posts).toHaveLength(2);
  });

  test("hands a long rate-limit wait back to the queue instead of sleeping through it", async () => {
    const server = discord(() => Response.json({ retry_after: 600 }, { status: 429 }));
    const clock = fakeClock();

    const delivery = await sink({ webhookFile: secret(directory(), "webhook", WEBHOOK_URL) }, server, clock).send("x");

    expect(delivery).toMatchObject({ outcome: "failed", retryAfterMs: 600_000 });
    expect(server.posts).toHaveLength(1);
    expect(clock.slept).toEqual([]);
  });

  test.each([401, 403, 404])("stops on %i without retrying and without naming the secret", async (status) => {
    const server = discord(() => Response.json({ code: 0, message: WEBHOOK_TOKEN }, { status }));

    const delivery = await sink({ webhookFile: secret(directory(), "webhook", WEBHOOK_URL) }, server).send("x");

    expect(delivery).toMatchObject({ outcome: "stopped", status });
    expect(server.posts).toHaveLength(1);
    expectNoSecret(delivery);
  });

  test("reports a server error or no answer as a failure to retry later, without the URL or token", async () => {
    const server = discord(() => new Response("boom", { status: 502 }));
    const webhookFile = secret(directory(), "webhook", WEBHOOK_URL);

    const failed = await sink({ webhookFile }, server).send("x");
    const unreachable = await discordSink(
      { botTokenFile: secret(directory(), "bot", BOT_TOKEN), channelId: CHANNEL_ID },
      { apiUrl: "http://127.0.0.1:1", clock: fakeClock(), userAgent: USER_AGENT },
    ).send("x");

    expect(failed).toMatchObject({ outcome: "failed", status: 502 });
    expect(unreachable.outcome).toBe("failed");
    expectNoSecret(failed);
    expectNoSecret(unreachable);
  });

  test("refuses a secret file that is not 0600, is a link or holds something else, without reading it out", async () => {
    const server = discord();
    const root = directory();
    const open = secret(root, "open", WEBHOOK_URL, OPEN_MODE);
    const link = join(root, "link");
    symlinkSync(secret(root, "target", WEBHOOK_URL), link);
    const other = secret(root, "other", `https://example.com/api/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}`);

    const results = [
      await sink({ webhookFile: open }, server).send("x"),
      await sink({ webhookFile: link }, server).send("x"),
      await sink({ webhookFile: other }, server).send("x"),
    ];

    expect(results.map((result) => result.outcome)).toEqual(["failed", "failed", "failed"]);
    expect(JSON.stringify(results[0])).toContain("has mode 0644, not 0600");
    expect(JSON.stringify(results[1])).toContain("is a symbolic link");
    expect(JSON.stringify(results[2])).toContain("does not hold a https://discord.com/api/webhooks/<id>/<token> URL");
    for (const result of results) expectNoSecret(result);
    expect(server.posts).toHaveLength(0);
  });

  test("accepts only https Discord webhook URLs", () => {
    expect(parseWebhookUrl(WEBHOOK_URL)).toEqual({ id: WEBHOOK_ID, token: WEBHOOK_TOKEN });
    expect(parseWebhookUrl(`https://discord.com/api/v10/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}`)).toBeDefined();
    for (const url of [
      `http://discord.com/api/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}`,
      `https://discord.com.example.com/api/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}`,
      `https://discord.com/api/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}?thread_id=1`,
      `https://user@discord.com/api/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}`,
      `https://discord.com/api/webhooks/not-an-id/${WEBHOOK_TOKEN}`,
    ]) {
      expect(parseWebhookUrl(url)).toBeUndefined();
    }
  });
});

describe("the command sink", () => {
  function script(root: string, body: string): string {
    const path = join(root, "notify");
    writeFileSync(path, `#!/bin/sh\n${body}\n`, { mode: EXECUTABLE_MODE });
    return path;
  }

  test("runs the argv without a shell, with the message on stdin and only PATH and HOME in its environment", async () => {
    const root = directory();
    const program = script(root, `cat > "${root}/stdin"; printf '%s\\n' "$@" > "${root}/args"; env > "${root}/env"`);

    const delivery = await commandSink({ argv: [program, "$(touch pwned)", "a b"] }, { home: root }).send(
      "alert\ntext",
    );

    expect(delivery).toEqual({ exitCode: 0, outcome: "delivered" });
    expect(readFileSync(join(root, "stdin"), "utf-8")).toBe("alert\ntext");
    expect(readFileSync(join(root, "args"), "utf-8")).toBe("$(touch pwned)\na b\n");
    const env = Object.fromEntries(
      readFileSync(join(root, "env"), "utf-8")
        .trim()
        .split("\n")
        .map((line) => line.split("=", 1).concat(line.slice(line.indexOf("=") + 1))),
    );
    expect(env.HOME).toBe(root);
    expect(env.PATH).toBe("/usr/bin:/bin:/usr/sbin:/sbin");
    expect(
      Object.keys(env)
        .filter((key) => !SHELL_VARIABLES.has(key))
        .sort(),
    ).toEqual(["HOME", "PATH"]);
  });

  test("reports a non-zero exit with its first words of stderr, and a hung command once it is stopped", async () => {
    const root = directory();
    const failing = await commandSink({ argv: [script(root, "echo 'no route\tto host' >&2; exit 3")] }).send("x");
    const hung = await commandSink({ argv: ["/bin/sleep", "5"] }, { timeoutMs: 100 }).send("x");

    expect(failing).toEqual({ detail: `${join(root, "notify")} exited with 3: no route to host`, outcome: "failed" });
    expect(hung).toMatchObject({ outcome: "failed" });
    expect(JSON.stringify(hung)).toContain("was stopped by SIGKILL");
  });
});
