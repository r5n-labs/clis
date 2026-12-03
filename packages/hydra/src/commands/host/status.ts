import { join } from "node:path";
import { args, Exit, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { exitOnAsync } from "../../exit-on";
import { connectHost, DEFAULT_SOCKET_DIR, type HostClient, HostClientError } from "../../host";
import { statusLines } from "./format";

export const socketArgs = args({
  socket: {
    description: "Ask the host daemon on this socket",
    displayDefault: `${DEFAULT_SOCKET_DIR}/<fleet id>.sock`,
    type: "string",
  },
});

export const hostStatus = defineCommand({
  name: "status",
  description: "Show this fleet's leases and waiting requests, the host budget and the host's live state",
  args: socketArgs,
  json: true,
  examples: ["hydra host status", "hydra host status --json"],
  run: async (ctx) => {
    const socket = ctx.args.socket || defaultSocket(ctx.config.get("fleet")?.id);
    const status = await askHost(socket, (client) => client.status());
    if (!ctx.json) log.info(statusLines(socket, status).join("\n"));
    ctx.output.result(status);
  },
});

export function defaultSocket(fleet: string | undefined): string {
  if (!fleet) throw new Exit("config.json names no fleet", "Set fleet.id, or pass --socket <path>");
  return join(DEFAULT_SOCKET_DIR, `${fleet}.sock`);
}

export function askHost<T>(socket: string, query: (client: HostClient) => Promise<T>, timeoutMs?: number): Promise<T> {
  return exitOnAsync(HostClientError, "Start the host daemon with hydra host serve, or pass --socket", async () => {
    const client = await connectHost(socket, timeoutMs);
    try {
      return await query(client);
    } finally {
      client.close();
    }
  });
}
