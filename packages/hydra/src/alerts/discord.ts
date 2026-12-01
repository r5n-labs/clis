import { Exit } from "@r5n/cli-core";
import { number, object, optional, string } from "banditypes";
import { type DiscordSinkConfig, isWebhook } from "../config/alerts";
import { fileStamp, readSecretFile } from "./secret-file";
import { type AlertSink, type Clock, type Delivery, SYSTEM_CLOCK } from "./types";

export const DISCORD_API_URL = "https://discord.com/api/v10";
export const DISCORD_API_URL_ENV = "HYDRA_DISCORD_API_URL";

export type DiscordSinkOptions = { apiUrl: string; clock?: Clock; userAgent: string };

type Target = { authorization?: string; path: string };

const WEBHOOK_HOSTS: ReadonlySet<string> = new Set([
  "discord.com",
  "discordapp.com",
  "canary.discord.com",
  "ptb.discord.com",
]);
const WEBHOOK_PATH = /^\/api(?:\/v\d+)?\/webhooks\/(\d{16,20})\/([A-Za-z0-9_-]{1,128})$/;
const BOT_TOKEN = /^[A-Za-z0-9._-]{1,256}$/;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["127.0.0.1", "[::1]"]);
const TRAILING_SLASHES = /\/+$/;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;
const MAX_WAIT_MS = 30_000;
const DEFAULT_RETRY_SECONDS = 1;
const MS_PER_SECOND = 1_000;
const HTTP_TOO_MANY_REQUESTS = 429;
const STOP_STATUSES: ReadonlySet<number> = new Set([401, 403, 404]);
const NO_MENTIONS = { parse: [] };
const CODE_FENCE = "```";

const messageSchema = object({ id: string() });
const rateLimitSchema = object({ retry_after: number().or(optional()) });

export function resolveDiscordApiUrl(env: Record<string, string | undefined>): string {
  const value = env[DISCORD_API_URL_ENV];
  if (!value) return DISCORD_API_URL;

  const hint = "Use an https URL, or http on 127.0.0.1 or [::1], with no credentials, query or fragment";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Exit(`${DISCORD_API_URL_ENV} is not a URL`, hint);
  }
  const secure = url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname));
  if (!secure || url.username || url.password || url.search || url.hash) {
    throw new Exit(`${DISCORD_API_URL_ENV} is not an API root Hydra may send its Discord secrets to`, hint);
  }
  return url.href.replace(TRAILING_SLASHES, "");
}

export function parseWebhookUrl(value: string): { id: string; token: string } | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || !WEBHOOK_HOSTS.has(url.hostname)) return undefined;
  if (url.port || url.username || url.password || url.search || url.hash) return undefined;
  const match = url.pathname.match(WEBHOOK_PATH);
  return match ? { id: match[1] as string, token: match[2] as string } : undefined;
}

export async function readDiscordTarget(config: DiscordSinkConfig): Promise<Target> {
  if (isWebhook(config)) {
    const webhook = parseWebhookUrl(await readSecretFile(config.webhookFile, "Discord webhook file"));
    if (!webhook) {
      throw new Error(
        `The Discord webhook file ${config.webhookFile} does not hold a https://discord.com/api/webhooks/<id>/<token> URL`,
      );
    }
    return { path: `/webhooks/${webhook.id}/${webhook.token}?wait=true` };
  }
  const token = await readSecretFile(config.botTokenFile, "Discord bot token file");
  if (!BOT_TOKEN.test(token)) {
    throw new Error(`The Discord bot token file ${config.botTokenFile} does not hold a bot token`);
  }
  return { authorization: `Bot ${token}`, path: `/channels/${config.channelId}/messages` };
}

export function describeDiscord(config: DiscordSinkConfig): string {
  return isWebhook(config)
    ? `Discord webhook from ${config.webhookFile}`
    : `Discord channel ${config.channelId} as the bot in ${config.botTokenFile}`;
}

export function discordSink(config: DiscordSinkConfig, options: DiscordSinkOptions): AlertSink {
  const clock = options.clock ?? SYSTEM_CLOCK;
  let blockedUntil = 0;

  function block(seconds: number | undefined): void {
    const wait = seconds !== undefined && Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_RETRY_SECONDS;
    blockedUntil = Math.max(blockedUntil, clock.now() + wait * MS_PER_SECOND);
  }

  function noteLimits(response: Response): void {
    if (response.headers.get("x-ratelimit-remaining") !== "0") return;
    block(headerSeconds(response, "x-ratelimit-reset-after"));
  }

  async function post(target: Target, text: string): Promise<Response | Delivery> {
    try {
      return await fetch(`${options.apiUrl}${target.path}`, {
        body: JSON.stringify({ allowed_mentions: NO_MENTIONS, content: `${CODE_FENCE}\n${text}\n${CODE_FENCE}` }),
        headers: {
          ...(target.authorization ? { Authorization: target.authorization } : {}),
          "Content-Type": "application/json",
          "User-Agent": options.userAgent,
        },
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? (error as Error).name ?? "unknown error";
      return { detail: `Discord did not answer (${code})`, outcome: "failed" };
    }
  }

  return {
    describe: describeDiscord(config),
    name: "discord",
    async send(text) {
      let target: Target;
      try {
        target = await readDiscordTarget(config);
      } catch (error) {
        return { detail: (error as Error).message, outcome: "failed" };
      }

      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        const wait = blockedUntil - clock.now();
        if (wait > MAX_WAIT_MS) {
          return { detail: "Discord asked Hydra to wait", outcome: "failed", retryAfterMs: wait };
        }
        if (wait > 0) await clock.sleep(wait);

        const response = await post(target, text);
        if (!(response instanceof Response)) return response;
        noteLimits(response);
        if (response.ok) return { messageId: await messageId(response), outcome: "delivered", status: response.status };
        if (response.status === HTTP_TOO_MANY_REQUESTS) {
          block((await retryAfter(response)) ?? headerSeconds(response, "retry-after"));
          continue;
        }
        await response.body?.cancel();
        if (STOP_STATUSES.has(response.status)) {
          return {
            detail: `Discord refused the ${describeTarget(config)}`,
            outcome: "stopped",
            status: response.status,
          };
        }
        return { detail: `Discord returned ${response.status}`, outcome: "failed", status: response.status };
      }
      return {
        detail: "Discord kept answering 429",
        outcome: "failed",
        retryAfterMs: Math.max(0, blockedUntil - clock.now()),
        status: HTTP_TOO_MANY_REQUESTS,
      };
    },
    signature() {
      return JSON.stringify([config, fileStamp(isWebhook(config) ? config.webhookFile : config.botTokenFile)]);
    },
  };
}

function describeTarget(config: DiscordSinkConfig): string {
  return isWebhook(config) ? "webhook" : `bot token for channel ${config.channelId}`;
}

function headerSeconds(response: Response, name: string): number | undefined {
  const value = response.headers.get(name);
  return value === null || value.trim() === "" ? undefined : Number(value);
}

async function messageId(response: Response): Promise<string | undefined> {
  try {
    return messageSchema(await response.json()).id;
  } catch {
    return undefined;
  }
}

async function retryAfter(response: Response): Promise<number | undefined> {
  try {
    return rateLimitSchema(await response.json()).retry_after;
  } catch {
    return undefined;
  }
}
