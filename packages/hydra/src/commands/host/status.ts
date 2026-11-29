import { join } from "node:path";
import { args, Exit, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { connectHost, DEFAULT_SOCKET_DIR, HostClientError } from "../../host";
import { statusLines } from "./format";

const statusArgs = args({
  json: { alias: "j", default: false, description: "Print the daemon's answer as JSON", type: "boolean" },
  socket: {
    description: "Ask the host daemon on this socket",
    displayDefault: `${DEFAULT_SOCKET_DIR}/<fleet id>.sock`,
    type: "string",
  },
});

type StatusCtx = Ctx<typeof statusArgs>;

export class HostStatusCommand extends BaseCommand {
  name = "status";
  description = "Show this fleet's leases and waiting requests, the host budget and the host's live state";
  args = statusArgs;

  async execute(ctx: StatusCtx) {
    validateKnownArgs(ctx.args, statusArgs, "Run 'hydra host status --help' for supported options");
    const socket = ctx.args.socket || defaultSocket(ctx.config.get("fleet")?.id);
    const status = await ask(socket).catch((error: unknown) => {
      if (!(error instanceof HostClientError)) throw error;
      throw new Exit(error.message, "Start the host daemon with hydra host serve, or pass --socket");
    });
    if (ctx.args.json) {
      process.stdout.write(`${JSON.stringify(status, null, 2)}\n`);
      return;
    }
    log.info(statusLines(socket, status).join("\n"));
  }
}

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
