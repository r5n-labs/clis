import { join } from "node:path";
import { args, Exit, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { connectHost, DEFAULT_SOCKET_DIR, HostClientError } from "../../host";
import { statusLines } from "./format";

const statusArgs = args({
  socket: {
    description: "Ask the host daemon on this socket",
    displayDefault: `${DEFAULT_SOCKET_DIR}/<fleet id>.sock`,
    type: "string",
  },
});

export const hostStatus = defineCommand({
  name: "status",
  description: "Show this fleet's leases and waiting requests, the host budget and the host's live state",
  args: statusArgs,
  json: true,
  examples: ["hydra host status", "hydra host status --json"],
  run: async (ctx) => {
    const socket = ctx.args.socket || defaultSocket(ctx.config.get("fleet")?.id);
    const status = await ask(socket).catch((error: unknown) => {
      if (!(error instanceof HostClientError)) throw error;
      throw new Exit(error.message, "Start the host daemon with hydra host serve, or pass --socket");
    });
    if (!ctx.json) log.info(statusLines(socket, status).join("\n"));
    ctx.output.result(status);
  },
});

export function defaultSocket(fleet: string | undefined): string {
  if (!fleet) throw new Exit("config.json names no fleet", "Set fleet.id, or pass --socket <path>");
  return join(DEFAULT_SOCKET_DIR, `${fleet}.sock`);
}

async function ask(socket: string) {
  const client = await connectHost(socket);
  try {
    return await client.status();
  } finally {
    client.close();
  }
}
