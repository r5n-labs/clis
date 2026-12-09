import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { DISCORD_API_URL_ENV } from "../src/alerts";
import { loadConfig } from "../src/config/load";
import { EXECUTABLE_MODE, FAILURE, hydraEnv, runHydra, SUCCESS, USAGE } from "./helpers/cli";
import {
  BOT_TOKEN,
  CHANNEL_ID,
  type DiscordReply,
  type FakeDiscord,
  fakeDiscord,
  WEBHOOK_ID,
  WEBHOOK_TOKEN,
  WEBHOOK_URL,
} from "./helpers/fake-discord";

const SECRET_MODE = 0o600;
const STOPPED_AT = Date.parse("2026-01-01T00:00:00Z");
const OPEN_MODE = 0o644;
const servers: FakeDiscord[] = [];

type Json = Record<string, unknown>;

afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop();
});
const tempRoot = tempDirectoryFactory("hydra-alerts-");

function fixture(config: Json = {}) {
  const root = tempRoot();
  const home = join(root, "home");
  const credentials = join(home, "credentials");
  mkdirSync(credentials, { recursive: true });
  writeFileSync(join(home, "config.json"), JSON.stringify({ profiles: {}, ...config }, null, 2));
  const secret = (name: string, content: string, mode = SECRET_MODE): string => {
    const path = join(credentials, name);
    writeFileSync(path, `${content}\n`, { mode });
    chmodSync(path, mode);
    return path;
  };
  const write = (next: Json): void =>
    writeFileSync(join(home, "config.json"), JSON.stringify({ profiles: {}, ...next }));
  return {
    config: () => JSON.parse(readFileSync(join(home, "config.json"), "utf-8")) as Json,
    home,
    root,
    secret,
    write,
  };
}

function queued(id: string, sink: string): Json {
  return {
    attempts: 1,
    createdAt: STOPPED_AT,
    id,
    items: [],
    kind: "alert",
    nextAttemptAt: STOPPED_AT,
    sink,
    text: id,
  };
}

function queue(f: ReturnType<typeof fixture>, state: Json): void {
  mkdirSync(join(f.home, "alerts"), { recursive: true });
  writeFileSync(
    join(f.home, "alerts/queue.json"),
    JSON.stringify({ messages: [], reasons: {}, stopped: {}, version: 2, windows: {}, ...state }),
  );
}

function discord(reply?: DiscordReply): FakeDiscord {
  const server = fakeDiscord(reply);
  servers.push(server);
  return server;
}

async function hydra(f: ReturnType<typeof fixture>, argv: readonly string[], apiUrl?: string) {
  return runHydra(argv, {
    cwd: f.root,
    env: hydraEnv(f.root, { HOME: f.root, ...(apiUrl ? { [DISCORD_API_URL_ENV]: apiUrl } : {}) }),
  });
}

function expectNoSecret(output: string): void {
  for (const value of [WEBHOOK_TOKEN, WEBHOOK_URL, BOT_TOKEN]) expect(output).not.toContain(value);
}

describe("alerts in config.json", () => {
  test("load a Discord webhook, a Discord bot with its channel, or a fixed command", () => {
    const loaded = (alerts: Json) => loadConfig(fixture({ alerts }).home).get("alerts");

    expect(loaded({ discord: { webhookFile: "/etc/hydra/webhook" } })).toEqual({
      discord: { webhookFile: "/etc/hydra/webhook" },
    });
    expect(loaded({ discord: { botTokenFile: "/etc/hydra/bot", channelId: CHANNEL_ID } })).toBeDefined();
    expect(loaded({ command: { argv: ["/usr/local/bin/notify", "--from", "hydra"] } })).toBeDefined();
  });

  test.each([
    [{}, "alerts must name at least one sink"],
    [{ discord: {} }, "alerts.discord needs webhookFile, or botTokenFile with channelId"],
    [{ discord: { webhookFile: "webhook" } }, "alerts.discord.webhookFile must be an absolute path"],
    [
      { discord: { botTokenFile: "/b", channelId: CHANNEL_ID, webhookFile: "/w" } },
      "alerts.discord.botTokenFile is not a setting of a Discord webhook sink",
    ],
    [{ discord: { botTokenFile: "/b" } }, "alerts.discord.channelId is missing"],
    [{ discord: { botTokenFile: "/b", channelId: 123 } }, "alerts.discord.channelId must be a Discord channel id"],
    [{ command: { argv: ["notify"] } }, "alerts.command.argv must be a list of 1 to 32 arguments"],
    [{ command: { argv: [] } }, "alerts.command.argv must be a list"],
    [{ command: { argv: ["/bin/notify", "a\nb"] } }, "alerts.command.argv must be a list"],
    [{ slack: {} }, "alerts.slack is not a setting of alerts"],
  ])("refuse %j", (alerts, message) => {
    const config = loadConfig(fixture({ alerts }).home);

    expect(config.failure?.message).toContain(message);
  });
});

describe("hydra alerts <sink>", () => {
  test("records a Discord webhook file without printing what it holds", async () => {
    const f = fixture({ alerts: { command: { argv: ["/bin/echo"] } } });
    const webhookFile = f.secret("webhook", WEBHOOK_URL);

    const { exitCode, output } = await hydra(f, ["alerts", "discord", "--webhook-file", webhookFile]);

    expect(exitCode).toBe(SUCCESS);
    expect(output).toContain(`Alerts go to the Discord webhook from ${webhookFile}`);
    expect(f.config().alerts).toEqual({ command: { argv: ["/bin/echo"] }, discord: { webhookFile } });
    expectNoSecret(output);
  });

  test("records a bot token file with its channel, replacing the webhook", async () => {
    const f = fixture({ alerts: { discord: { webhookFile: "/old/webhook" } } });
    const botTokenFile = f.secret("bot", BOT_TOKEN);

    const { exitCode } = await hydra(f, [
      "alerts",
      "discord",
      "--bot-token-file",
      botTokenFile,
      "--channel-id",
      CHANNEL_ID,
    ]);

    expect(exitCode).toBe(SUCCESS);
    expect(f.config().alerts).toEqual({ discord: { botTokenFile, channelId: CHANNEL_ID } });
  });

  test("refuses a secret file others can read and leaves config.json alone", async () => {
    const f = fixture();
    const webhookFile = f.secret("webhook", WEBHOOK_URL, OPEN_MODE);

    const { exitCode, output } = await hydra(f, ["alerts", "discord", "--webhook-file", webhookFile]);

    expect(exitCode).toBe(FAILURE);
    expect(output).toContain(`The Discord webhook file ${webhookFile} has mode 0644, not 0600`);
    expect(output).toContain("with mode 0600");
    expect(f.config().alerts).toBeUndefined();
    expectNoSecret(output);
  });

  test("refuses a Discord setting that cannot be used and shows how to give it", async () => {
    const f = fixture();
    const notAWebhook = f.secret("other", "https://example.com/hook");

    const relative = await hydra(f, ["alerts", "discord", "--webhook-file", "webhook.txt"]);
    const unusable = await hydra(f, ["alerts", "discord", "--webhook-file", notAWebhook]);

    for (const result of [relative, unusable]) {
      expect(result.exitCode).toBe(FAILURE);
      expect(result.output).toContain("Use --webhook-file <path>, or --bot-token-file <path> with --channel-id <id>");
    }
    expect(f.config().alerts).toBeUndefined();
  });

  test("records a command given as a JSON argv and refuses one that is not an absolute executable", async () => {
    const f = fixture();
    const program = join(f.root, "notify");
    writeFileSync(program, "#!/bin/sh\ncat >/dev/null\n", { mode: EXECUTABLE_MODE });

    const set = await hydra(f, ["alerts", "command", "--argv", JSON.stringify([program, "--from", "hydra"])]);
    const relative = await hydra(f, ["alerts", "command", "--argv", '["notify"]']);
    const missing = await hydra(f, ["alerts", "command", "--argv", '["/nonexistent/notify"]']);

    expect(set.exitCode).toBe(SUCCESS);
    expect(set.output).toContain(`Alerts go to the command ${program} with 2 arguments`);
    expect(f.config().alerts).toEqual({ command: { argv: [program, "--from", "hydra"] } });
    expect(relative.exitCode).toBe(FAILURE);
    expect(relative.output).toContain("--argv must be a JSON array");
    expect(missing.exitCode).toBe(FAILURE);
    expect(missing.output).toContain("/nonexistent/notify is not an executable file");
  });
});

describe("hydra alerts --test", () => {
  test("prints only the HTTP status and Discord's message id", async () => {
    const server = discord();
    const f = fixture();
    f.write({ alerts: { discord: { webhookFile: f.secret("webhook", WEBHOOK_URL) } } });

    const { exitCode, output } = await hydra(f, ["alerts", "--test"], server.url);

    expect(exitCode).toBe(SUCCESS);
    expect(output).toContain("discord  test alert  HTTP 200 · message 1300000000000000001");
    expect(server.posts).toHaveLength(1);
    expect(server.posts[0]?.path).toBe(`/api/v10/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}?wait=true`);
    expect(server.posts[0]?.body.content).toContain("[hydra] test: a test alert");
    expectNoSecret(output);
  });

  test("writes the deliveries as JSON", async () => {
    const server = discord();
    const f = fixture();
    f.write({ alerts: { discord: { webhookFile: f.secret("webhook", WEBHOOK_URL) } } });

    const { exitCode, stdout } = await hydra(f, ["alerts", "--test", "--json"], server.url);

    expect(exitCode).toBe(SUCCESS);
    expect(JSON.parse(stdout)).toEqual({
      deliveries: [{ messageId: "1300000000000000001", outcome: "delivered", sink: "discord", status: 200 }],
    });
  });

  test("writes the failed delivery and exits 1 when Discord refuses the webhook", async () => {
    const server = discord(() => Response.json({ message: "Unknown Webhook" }, { status: 404 }));
    const f = fixture();
    f.write({ alerts: { discord: { webhookFile: f.secret("webhook", WEBHOOK_URL) } } });

    const text = await hydra(f, ["alerts", "--test", "--sink", "discord"], server.url);
    const json = await hydra(f, ["alerts", "--test", "--sink", "discord", "--json"], server.url);

    expect(text.exitCode).toBe(FAILURE);
    expect(text.output).toContain("discord  test alert  HTTP 404 · stopped: Discord refused the webhook");
    expect(json.exitCode).toBe(FAILURE);
    expect(JSON.parse(json.stdout)).toEqual({
      deliveries: [{ detail: "Discord refused the webhook", outcome: "stopped", sink: "discord", status: 404 }],
    });
    expect(json.stderr).toContain("1 test delivery failed");
    expectNoSecret(text.output + json.output);
  });

  test("names the missing sink", async () => {
    const none = await hydra(fixture(), ["alerts", "--test"]);
    const other = await hydra(fixture({ alerts: { command: { argv: ["/bin/cat"] } } }), [
      "alerts",
      "--test",
      "--sink",
      "discord",
    ]);

    expect(none.exitCode).toBe(FAILURE);
    expect(none.output).toContain("No alert sink is configured");
    expect(other.exitCode).toBe(FAILURE);
    expect(other.output).toContain("The discord sink is not configured");
  });
});

describe("bare hydra alerts", () => {
  test("shows each sink, the stopped sinks and the queued alerts, the same way every time", async () => {
    const f = fixture();
    const webhookFile = f.secret("webhook", WEBHOOK_URL, OPEN_MODE);
    f.write({ alerts: { command: { argv: ["/bin/cat"] }, discord: { webhookFile } } });
    queue(f, {
      messages: [queued("a", "discord"), queued("b", "discord"), queued("c", "command")],
      stopped: {
        discord: { at: STOPPED_AT, detail: "Discord refused the webhook (404)", signature: "x", status: 404 },
      },
    });

    const first = await hydra(f, ["alerts", "--json"]);
    const second = await hydra(f, ["alerts", "--json"]);
    const text = await hydra(f, ["alerts"]);

    expect(first.exitCode).toBe(SUCCESS);
    expect(first.stdout).toBe(second.stdout);
    expect(JSON.parse(first.stdout)).toEqual({
      queued: [
        { count: 2, sink: "discord" },
        { count: 1, sink: "command" },
      ],
      sinks: [
        {
          description: `Discord webhook from ${webhookFile}`,
          name: "discord",
          problem: "The file has mode 0644, not 0600",
        },
        { description: "command /bin/cat", name: "command" },
      ],
      stopped: [{ at: STOPPED_AT, detail: "Discord refused the webhook (404)", sink: "discord", status: 404 }],
    });
    expect(first.stderr).not.toContain("webhook");
    expect(text.output).toContain(`discord: Discord webhook from ${webhookFile}`);
    expect(text.output).toContain("discord stopped at 2026-01-01T00:00:00Z after HTTP 404");
    expect(text.output).toContain("2 alerts queued for discord");
    expectNoSecret(first.output + text.output);
  });

  test("says when no sink is configured", async () => {
    const f = fixture();

    const json = await hydra(f, ["alerts", "--json"]);
    const text = await hydra(f, ["alerts"]);

    expect(json.exitCode).toBe(SUCCESS);
    expect(JSON.parse(json.stdout)).toEqual({ queued: [], sinks: [], stopped: [] });
    expect(text.output).toContain("No alert sink is configured");
    expect(text.output).toContain("hydra alerts discord --webhook-file <path>");
  });

  test("sets a sink with --json", async () => {
    const f = fixture();
    const webhookFile = f.secret("webhook", WEBHOOK_URL);

    const { exitCode, stdout } = await hydra(f, ["alerts", "discord", "--webhook-file", webhookFile, "--json"]);

    expect(exitCode).toBe(SUCCESS);
    expect(JSON.parse(stdout)).toEqual({ description: `Discord webhook from ${webhookFile}`, sink: "discord" });
    expect(f.config().alerts).toEqual({ discord: { webhookFile } });
  });

  test.each([
    { argv: ["alerts", "slack"], message: 'Unknown alert sink "slack"' },
    { argv: ["alerts", "discord", "--test"], message: "--test sends to the sinks already set" },
    { argv: ["alerts", "--sink", "discord"], message: "--sink needs --test" },
    { argv: ["alerts", "--test", "--sink", "slack"], message: 'Unknown alert sink "slack"' },
    { argv: ["alerts", "--webhook-file", "/w"], message: "--webhook-file needs a sink" },
    { argv: ["alerts", "--argv", '["/bin/cat"]'], message: "--argv needs a sink" },
    { argv: ["alerts", "discord"], message: "Name a webhook or a bot" },
    { argv: ["alerts", "discord", "--argv", '["/bin/cat"]'], message: "--argv applies to the command sink" },
    {
      argv: ["alerts", "discord", "--webhook-file", "/w", "--bot-token-file", "/b"],
      message: "Choose a webhook or a bot, not both",
    },
    { argv: ["alerts", "command"], message: "Name the command with --argv" },
    { argv: ["alerts", "command", "--webhook-file", "/w"], message: "apply to the discord sink" },
    { argv: ["alerts", "--test", "--burst", "20"], message: "Unknown option: --burst" },
  ])("$argv exits 2 and leaves config.json alone", async ({ argv, message }) => {
    const f = fixture({ alerts: { command: { argv: ["/bin/cat"] } } });
    const original = JSON.stringify(f.config());

    const json = await hydra(f, [...argv, "--json"]);
    const text = await hydra(f, argv);

    expect(text.exitCode).toBe(USAGE);
    expect(text.output).toContain(message);
    expect(json.exitCode).toBe(USAGE);
    expect(JSON.parse(json.stdout).error._tag).toBe("UsageError");
    expect(JSON.stringify(f.config())).toBe(original);
  });
});

describe("hydra doctor", () => {
  test("lists the sinks and flags a secret file with the wrong mode", async () => {
    const f = fixture();
    const webhookFile = f.secret("webhook", WEBHOOK_URL, OPEN_MODE);
    f.write({ alerts: { command: { argv: ["/bin/cat"] }, discord: { webhookFile } } });

    const { output } = await hydra(f, ["doctor"]);

    expect(output).toContain(`discord: Discord webhook from ${webhookFile}`);
    expect(output).toContain("The file has mode 0644, not 0600");
    expect(output).toContain("command: command /bin/cat");
    expectNoSecret(output);
  });

  test("points a home without profiles at hydra init", async () => {
    const f = fixture();

    const { exitCode, output } = await hydra(f, ["doctor"]);

    expect(exitCode).toBe(FAILURE);
    expect(output).toContain("No profiles configured");
    expect(output).toContain("Run hydra init to set up a profile");
  });

  test("names the Discord API root that replaces Discord's, or why it refuses it", async () => {
    const f = fixture();
    f.write({ alerts: { discord: { webhookFile: f.secret("webhook", WEBHOOK_URL) } } });

    const proxied = await hydra(f, ["doctor"], "https://proxy.example.com/api/v10");
    const refused = await hydra(f, ["doctor"], "http://proxy.example.com/api/v10");

    expect(proxied.output).toContain("API https://proxy.example.com/api/v10 (from HYDRA_DISCORD_API_URL");
    expect(refused.output).toContain("HYDRA_DISCORD_API_URL is not an API root Hydra may send its Discord secrets to");
    expectNoSecret(proxied.output);
  });
});
