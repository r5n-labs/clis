import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { DISCORD_API_URL_ENV } from "../src/alerts";
import { loadConfig } from "../src/config/load";
import { hydraEnv, runHydra } from "./helpers/cli";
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
const OPEN_MODE = 0o644;
const EXECUTABLE_MODE = 0o755;
const SUCCESS = 0;
const FAILURE = 1;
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

describe("hydra alerts set", () => {
  test("records a Discord webhook file without printing what it holds", async () => {
    const f = fixture({ alerts: { command: { argv: ["/bin/echo"] } } });
    const webhookFile = f.secret("webhook", WEBHOOK_URL);

    const { exitCode, output } = await hydra(f, ["alerts", "set", "discord", "--webhook-file", webhookFile]);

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
      "set",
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

    const { exitCode, output } = await hydra(f, ["alerts", "set", "discord", "--webhook-file", webhookFile]);

    expect(exitCode).toBe(FAILURE);
    expect(output).toContain(`The Discord webhook file ${webhookFile} has mode 0644, not 0600`);
    expect(output).toContain("with mode 0600");
    expect(f.config().alerts).toBeUndefined();
    expectNoSecret(output);
  });

  test("refuses a Discord setting that cannot be used and shows how to give it", async () => {
    const f = fixture();
    const notAWebhook = f.secret("other", "https://example.com/hook");

    const relative = await hydra(f, ["alerts", "set", "discord", "--webhook-file", "webhook.txt"]);
    const unusable = await hydra(f, ["alerts", "set", "discord", "--webhook-file", notAWebhook]);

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

    const set = await hydra(f, ["alerts", "set", "command", "--argv", JSON.stringify([program, "--from", "hydra"])]);
    const relative = await hydra(f, ["alerts", "set", "command", "--argv", '["notify"]']);
    const missing = await hydra(f, ["alerts", "set", "command", "--argv", '["/nonexistent/notify"]']);

    expect(set.exitCode).toBe(SUCCESS);
    expect(set.output).toContain(`Alerts go to the command ${program} with 2 arguments`);
    expect(f.config().alerts).toEqual({ command: { argv: [program, "--from", "hydra"] } });
    expect(relative.exitCode).toBe(FAILURE);
    expect(relative.output).toContain("--argv must be a JSON array");
    expect(missing.exitCode).toBe(FAILURE);
    expect(missing.output).toContain("/nonexistent/notify is not an executable file");
  });
});

describe("hydra alerts test", () => {
  test("prints only the HTTP status and Discord's message id", async () => {
    const server = discord();
    const f = fixture();
    f.write({ alerts: { discord: { webhookFile: f.secret("webhook", WEBHOOK_URL) } }, fleet: { id: "acme" } });

    const { exitCode, output } = await hydra(f, ["alerts", "test"], server.url);

    expect(exitCode).toBe(SUCCESS);
    expect(output).toContain("discord  test alert  HTTP 200 · message 1300000000000000001");
    expect(server.posts).toHaveLength(1);
    expect(server.posts[0]?.path).toBe(`/api/v10/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}?wait=true`);
    expect(server.posts[0]?.body.content).toContain("[hydra] test: a test alert");
    expectNoSecret(output);
  });

  test("fails when Discord refuses the webhook", async () => {
    const server = discord(() => Response.json({ message: "Unknown Webhook" }, { status: 404 }));
    const f = fixture();
    f.write({ alerts: { discord: { webhookFile: f.secret("webhook", WEBHOOK_URL) } } });

    const { exitCode, output } = await hydra(f, ["alerts", "test", "--sink", "discord"], server.url);

    expect(exitCode).toBe(FAILURE);
    expect(output).toContain("discord  test alert  HTTP 404 · stopped: Discord refused the webhook");
    expectNoSecret(output);
  });

  test("--burst 20 reaches Discord as 10 alerts and one digest", async () => {
    const server = discord();
    const f = fixture();
    f.write({ alerts: { discord: { webhookFile: f.secret("webhook", WEBHOOK_URL) } } });

    const { exitCode, output } = await hydra(f, ["alerts", "test", "--burst", "20"], server.url);

    expect(exitCode).toBe(SUCCESS);
    expect(server.posts).toHaveLength(11);
    expect(server.posts[10]?.body.content).toContain("[hydra] digest: 10 alerts held back");
    expect(output).toContain("discord took 10 of 20 test alerts and 1 digest");
  });

  test("names the missing sink", async () => {
    const none = await hydra(fixture(), ["alerts", "test"]);
    const other = await hydra(fixture({ alerts: { command: { argv: ["/bin/cat"] } } }), [
      "alerts",
      "test",
      "--sink",
      "discord",
    ]);

    expect(none.exitCode).toBe(FAILURE);
    expect(none.output).toContain("No alert sink is configured");
    expect(other.exitCode).toBe(FAILURE);
    expect(other.output).toContain("The discord sink is not configured");
  });
});

describe("hydra doctor", () => {
  const pool = {
    ceiling: "none",
    demand: "scaleset",
    driver: "apple-container",
    guestOs: "linux",
    labels: ["self-hosted", "Linux", "ARM64"],
    resources: { cpus: 2, diskGiB: 30, memoryMiB: 3072 },
    runnerGroup: "ci",
    url: "https://github.com/acme",
  };

  test("fails for pools without an alert sink", async () => {
    const f = fixture({ fleet: { id: "acme" }, pools: { linux: pool } });

    const { exitCode, output } = await hydra(f, ["doctor"]);

    expect(exitCode).toBe(FAILURE);
    expect(output).toContain("Alerts no sink");
    expect(output).toContain("Pools need an alert sink");
  });

  test("lists the sinks and flags a secret file with the wrong mode", async () => {
    const f = fixture();
    const webhookFile = f.secret("webhook", WEBHOOK_URL, OPEN_MODE);
    f.write({
      alerts: { command: { argv: ["/bin/cat"] }, discord: { webhookFile } },
      fleet: { id: "acme" },
      pools: { linux: pool },
    });

    const { output } = await hydra(f, ["doctor"]);

    expect(output).toContain(`discord: Discord webhook from ${webhookFile}`);
    expect(output).toContain("The file has mode 0644, not 0600");
    expect(output).toContain("command: command /bin/cat");
    expect(output).not.toContain("Pools need an alert sink");
    expectNoSecret(output);
  });

  test("passes a home with pools and a sink but no profiles", async () => {
    const f = fixture({ alerts: { command: { argv: ["/bin/cat"] } }, fleet: { id: "acme" }, pools: { linux: pool } });

    const { exitCode, output } = await hydra(f, ["doctor"]);

    expect(output).toContain("command: command /bin/cat");
    expect(output).not.toContain("No profiles configured");
    expect(output).not.toContain("No pools configured");
    expect(exitCode).toBe(SUCCESS);
  });

  test("points a home with neither pools nor profiles at hydra pool add", async () => {
    const f = fixture();

    const { exitCode, output } = await hydra(f, ["doctor"]);

    expect(exitCode).toBe(FAILURE);
    expect(output).toContain("No pools configured");
    expect(output).toContain("Run hydra pool add to add a pool");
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
