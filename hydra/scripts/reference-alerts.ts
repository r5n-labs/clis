import fs from "node:fs";
import { join } from "node:path";
import { here, input, inputs, loadSource, plain, type Query, tagged, takeText } from "./reference-kit";

type Alert = { detail?: string; profile?: string; reason: string; runner?: string };
type Answer = { body: string; headers: Record<string, string>; status: number };
type Step = [action: string, ...given: (Alert | number | string)[]];
type Course = { answers: Answer[]; steps: Step[] };
type TextCase = { alert?: Alert; context: Record<string, unknown>; items?: unknown[] };
type Delivery = { detail?: string; exitCode?: number; messageId?: string; outcome: string; status?: number };
type Queue = { deliver(options?: { flush?: boolean }): Promise<void>; raise(alert: Alert): void };

const START_MS = 1_700_000_000_000;
const NO_ANSWER_LEFT = 599;
const HOST = "box";
const VERSION = "<version>";
const HOME_DIR = ".hydra";
const QUEUE_FILE = join(HOME_DIR, "alerts/queue.json");
const SENT = "sent";
const DATE_HEADER = /^Date: .*\r\n/m;
const LONG_RUN = /x{100,}/;
const SECRETS: [secret: string | RegExp, name: string][] = [
  [/webhooks\/\d+\//g, "webhooks/<webhook-id>/"],
  [/fixture-webhook-token(-\d+)?/g, "<webhook-token>"],
  ["fixture.bot-token", "<bot-token>"],
];

const home = () => join(here(), HOME_DIR);
const hidden = (text: string) => SECRETS.reduce((left, [secret, name]) => left.replaceAll(secret, name), plain(text));
const loadAlerts = (file: string) => loadSource(`alerts/${file}.ts`);

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value === "number") return Math.ceil(value);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, item]) => key !== "held" || item === true)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => [key, key === "id" ? "<id>" : key === "signature" ? withoutStamp(item) : sorted(item)]),
  );
}

function withoutStamp(signature: string): string {
  const parts = JSON.parse(signature);
  if (!Array.isArray(parts)) return signature;
  return JSON.stringify([parts[0], parts[1] === "missing" ? "missing" : "<stamp>"]);
}

function serveDiscord(answers: readonly Answer[]) {
  const requests: string[] = [];
  let asked = 0;
  const server = Bun.serve({
    async fetch(request) {
      const { pathname, search } = new URL(request.url);
      const header = (name: string) => request.headers.get(name) ?? "";
      const told = [header("content-type"), header("user-agent"), header("authorization"), await request.text()];
      requests.push(JSON.stringify([request.method, pathname + search, ...told]));
      const answer = answers[asked++] ?? { body: "", headers: {}, status: NO_ANSWER_LEFT };
      return new Response(answer.body === "" ? null : answer.body, { headers: answer.headers, status: answer.status });
    },
    hostname: "127.0.0.1",
    port: 0,
  });
  return { requests, stop: () => server.stop(true), url: `http://127.0.0.1:${server.port}` };
}

async function openQueue(clock: unknown, apiUrl: string, events: string[]): Promise<Queue> {
  const { createAlertQueue } = await loadAlerts("queue");
  const { createSinks } = await loadAlerts("sinks");
  const { fileAlertStore } = await loadAlerts("store");
  const { loadConfig } = await loadSource("config/load.ts");
  const env = { HOME: here(), HYDRA_DISCORD_API_URL: apiUrl };
  return createAlertQueue({
    clock,
    host: HOST,
    onDelivery({ delivery, kind, sink }: { delivery: Delivery; kind: string; sink: string }) {
      const { detail = "", exitCode = "", messageId = "", outcome, status = "" } = delivery;
      events.push(JSON.stringify([sink, kind, outcome, detail, String(status), String(exitCode), messageId]));
    },
    sinks: createSinks(loadConfig(home()).get("alerts"), { clock, env, version: VERSION }),
    store: fileAlertStore(home()),
  });
}

async function runCourse({ answers, steps }: Course): Promise<string> {
  const lines: string[] = [];
  const events: string[] = [];
  const clock = {
    at: START_MS,
    now: () => clock.at,
    sleep: async (ms: number) => {
      clock.at += ms;
    },
  };
  const server = serveDiscord(answers);
  let queue = await openQueue(clock, server.url, events);
  for (const [action, ...given] of steps) {
    switch (action) {
      case "advance":
        clock.at = Math.ceil(clock.at) + Number(given[0]);
        continue;
      case "put":
        fs.writeFileSync(join(here(), String(given[0])), String(given[1]).replaceAll("<root>", here()));
        continue;
      case "raise":
        queue.raise(given[0] as Alert);
        continue;
      case "raise-many":
        for (let n = 0; n < Number(given[0]); n++) queue.raise({ profile: `p${n}`, reason: "runner-down" });
        continue;
      case "reopen":
        queue = await openQueue(clock, server.url, events);
        continue;
    }
    await queue.deliver({ flush: action === "flush" });
    lines.push(`# ${action} at ${Math.ceil(clock.at) - START_MS}`);
    lines.push(...server.requests.splice(0), ...events.splice(0), takeText(SENT));
    lines.push(JSON.stringify(sorted(JSON.parse(fs.readFileSync(QUEUE_FILE, "utf8")))));
  }
  await server.stop();
  return hidden(lines.join("\n"));
}

async function askWithCurl(url: string): Promise<string> {
  const args = ["--disable", "--silent", "--include", "--config", "-"];
  const env = { HOME: here(), PATH: process.env.PATH ?? "" };
  const child = Bun.spawn(["curl", ...args], { env, stdin: Buffer.from(`url = "${url}"\n`), stdout: "pipe" });
  const printed = await new Response(child.stdout).text();
  await child.exited;
  return printed.replace(DATE_HEADER, "");
}

export const alertQueries: Record<string, Query> = {
  "alert-commands": async () => {
    const { commandSink } = await loadAlerts("command");
    const outcomes: string[] = [];
    for (const argv of input(0) as string[][]) {
      const command = { argv: argv.map((word) => word.replaceAll("<root>", here())) };
      const sink = commandSink(command, { home: here(), timeoutMs: Number(inputs[1]) });
      const { detail = "", exitCode = "", outcome }: Delivery = await sink.send("the text\nof two lines");
      outcomes.push(JSON.stringify([sink.describe, outcome, detail, String(exitCode), takeText(SENT)]));
    }
    return plain(outcomes.join("\n"));
  },
  "alert-course": () => runCourse(input(0) as Course),
  "alert-queue-file": async () => {
    const { fileAlertStore } = await loadAlerts("store");
    const outcomes = (input(0) as string[]).map((text) => {
      fs.mkdirSync(join(home(), "alerts"), { recursive: true });
      fs.writeFileSync(QUEUE_FILE, text);
      try {
        return JSON.stringify(sorted(fileAlertStore(home()).load()));
      } catch (error) {
        return tagged(error);
      }
    });
    return outcomes.join("\n");
  },
  "alert-queue-left": async () => {
    await runCourse(input(0) as Course);
    return hidden(takeText(QUEUE_FILE));
  },
  "alert-secret-files": async () => {
    const { readSecretFile } = await loadAlerts("secret-file");
    const outcomes: string[] = [];
    for (const name of input(0) as string[]) {
      const path = name.startsWith("/") ? name : join(here(), name);
      const read = readSecretFile(path, "fixture file");
      const shown = (text: string) => JSON.stringify(text).replace(LONG_RUN, ({ length }) => `<${length} x>`);
      outcomes.push(await read.then(shown, tagged));
    }
    return outcomes.join("\n").replaceAll(String(process.getuid?.()), "<uid>");
  },
  "alert-stamps": async () => {
    const { fileStamp } = await loadAlerts("secret-file");
    const stamps = (input(0) as number[]).map((seconds) => {
      fs.writeFileSync("stamped", "x");
      fs.utimesSync("stamped", seconds, seconds);
      const { dev, ino, mtimeNs } = fs.lstatSync("stamped", { bigint: true });
      return `${mtimeNs} ${fileStamp("stamped").replace(`${dev}:${ino}:`, "")}`;
    });
    return stamps.join("\n");
  },
  "alert-targets": async () => {
    const { describeDiscord, parseWebhookUrl, readDiscordTarget } = await loadAlerts("discord");
    const outcomes: string[] = [];
    for (const [config, text] of input(0) as [Record<string, string>, string][]) {
      const file = config.webhookFile ?? config.botTokenFile ?? "";
      fs.writeFileSync(file, text, { mode: 0o600 });
      const target = readDiscordTarget(config).then(({ authorization = "", path }: Record<string, string>) =>
        JSON.stringify([path, authorization]),
      );
      outcomes.push(hidden(`${describeDiscord(config)} ${await target.catch(tagged)}`));
      if (config.webhookFile && !parseWebhookUrl(text)) outcomes.push("no webhook");
    }
    return outcomes.join("\n");
  },
  "alert-texts": async () => {
    const { renderAlert, renderDigest } = await loadAlerts("text");
    return (input(0) as TextCase[])
      .map(({ alert, context, items }) =>
        JSON.stringify(alert ? renderAlert(alert, context) : renderDigest(items, context)),
      )
      .join("\n");
  },
  "discord-prints": async () => {
    const answers = input(0) as Answer[];
    const server = serveDiscord(answers);
    const printed: string[] = [];
    for (const _ of answers) printed.push(JSON.stringify(await askWithCurl(server.url)));
    await server.stop();
    return printed.join("\n");
  },
  "discord-roots": async () => {
    const { resolveDiscordApiUrl } = await loadAlerts("discord");
    return (input(0) as string[])
      .map((value) => {
        try {
          return JSON.stringify(resolveDiscordApiUrl({ HYDRA_DISCORD_API_URL: value }));
        } catch (error) {
          return tagged(error);
        }
      })
      .join("\n");
  },
  "discord-serve": async () => {
    const server = serveDiscord(input(0) as Answer[]);
    fs.writeFileSync("server.new", server.url);
    fs.renameSync("server.new", "server.url");
    while (!fs.existsSync("server.stop")) await Bun.sleep(20);
    await server.stop();
    fs.writeFileSync("server.new", hidden(server.requests.join("\n")));
    fs.renameSync("server.new", "server.requests");
    return "";
  },
  "discord-silence": async () => {
    const { discordSink } = await loadAlerts("discord");
    const server = serveDiscord([]);
    await server.stop();
    const sink = discordSink(input(0), { apiUrl: server.url, userAgent: "x" });
    return JSON.stringify(((await sink.send("x")) as Delivery).detail);
  },
};
