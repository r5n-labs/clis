import { errorCode } from "@r5n/cli-core";
import type { CommandSinkConfig } from "../config/alerts";
import type { AlertSink, Delivery } from "./types";

export const COMMAND_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

export type CommandSinkOptions = { home?: string; timeoutMs?: number };

const DEFAULT_TIMEOUT_MS = 30_000;
const DRAIN_GRACE_MS = 1_000;
const MS_PER_SECOND = 1_000;
const MAX_STDERR_LENGTH = 200;
const UNSAFE = /[\p{Cc}\p{Cf}]+/gu;
const WHITESPACE = /\s+/g;

export function describeCommand(config: CommandSinkConfig): string {
  const rest = config.argv.length - 1;
  return `command ${config.argv[0]}${rest > 0 ? ` with ${rest} ${rest === 1 ? "argument" : "arguments"}` : ""}`;
}

export function commandSink(config: CommandSinkConfig, options: CommandSinkOptions = {}): AlertSink {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const program = config.argv[0] as string;
  const env = { HOME: options.home ?? process.env.HOME ?? "/", PATH: COMMAND_PATH };

  return {
    describe: describeCommand(config),
    name: "command",
    async send(text): Promise<Delivery> {
      let proc: Bun.Subprocess<Blob, "ignore", "pipe">;
      try {
        proc = Bun.spawn({
          cmd: config.argv,
          env,
          killSignal: "SIGKILL",
          stderr: "pipe",
          stdin: new Blob([text]),
          stdout: "ignore",
          timeout: timeoutMs,
        });
      } catch (error) {
        const code = errorCode(error) ?? "unknown error";
        return { detail: `Cannot start ${program} (${code})`, outcome: "failed" };
      }

      const reader = proc.stderr.getReader();
      const stderr = readAll(reader);
      const exitCode = await proc.exited;
      const said = await Promise.race([stderr, Bun.sleep(DRAIN_GRACE_MS).then(() => undefined)]);
      if (said === undefined) await reader.cancel().catch(() => undefined);

      if (proc.signalCode !== null) {
        return {
          detail: `${program} was stopped by ${proc.signalCode} after at most ${timeoutMs / MS_PER_SECOND} s`,
          outcome: "failed",
        };
      }
      if (exitCode === 0) return { exitCode, outcome: "delivered" };
      const message = (said ?? "").replace(UNSAFE, " ").replace(WHITESPACE, " ").trim().slice(0, MAX_STDERR_LENGTH);
      return { detail: `${program} exited with ${exitCode}${message ? `: ${message}` : ""}`, outcome: "failed" };
    },
    signature() {
      return JSON.stringify(config);
    },
  };
}

async function readAll(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      text += decoder.decode(chunk.value, { stream: true });
    }
  } catch {
    return text;
  }
  return text + decoder.decode();
}
