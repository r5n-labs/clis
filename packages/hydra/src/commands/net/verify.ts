import { args, color, Exit, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { connectHost, DEFAULT_SOCKET_DIR, HostClientError } from "../../host";
import type { NetStatus } from "../../net";
import { defaultSocket } from "../host/status";

const verifyArgs = args({
  json: { alias: "j", default: false, description: "Print the daemon's answer as JSON", type: "boolean" },
  socket: {
    description: "Ask the host daemon on this socket",
    displayDefault: `${DEFAULT_SOCKET_DIR}/<fleet id>.sock`,
    type: "string",
  },
});

type VerifyCtx = Ctx<typeof verifyArgs>;

const ANSWER_TIMEOUT_MS = 120_000;

export class NetVerifyCommand extends BaseCommand {
  name = "verify";
  description =
    "Ask the host daemon to compare the loaded pf anchor with the rendered one, and report the pf reference";
  args = verifyArgs;

  async execute(ctx: VerifyCtx) {
    validateKnownArgs(ctx.args, verifyArgs, "Run 'hydra net verify --help' for supported options");
    const socket = ctx.args.socket || defaultSocket(ctx.config.get("fleet")?.id);
    const net = await ask(socket).catch((error: unknown) => {
      if (!(error instanceof HostClientError)) throw error;
      throw new Exit(error.message, "Start the host daemon with hydra host serve, or pass --socket");
    });
    if (ctx.args.json) process.stdout.write(`${JSON.stringify(net, null, 2)}\n`);
    else log.info(netLines(socket, net).join("\n"));
    if (net.state === "ok" && net.enforced) return;
    throw new Exit(
      net.state === "off"
        ? "The host daemon loads no pf anchor"
        : `The pf anchor ${net.anchor} ${net.enforced ? "holds, with problems" : "does not hold"}`,
      net.findings[0]?.fix ?? "Read the host daemon's log",
    );
  }
}

export function netLines(socket: string, net: NetStatus): string[] {
  const holds = net.enforced ? color.green("holds") : color.red("does not hold");
  const reference = net.reference ? "enable reference held" : "no enable reference";
  const drift = net.lastDrift;
  return [
    `${color.bold("Host daemon")}  ${socket}`,
    `${color.bold("pf anchor")}  ${net.anchor} · ${holds} · ${reference} · loaded ${net.loadedAt ?? "never"} · checked ${net.checkedAt ?? "never"}`,
    `${color.bold("Guest bridges")}  ${net.bridges.length === 0 ? color.dim("none") : net.bridges.join(", ")}`,
    ...(drift ? [`${color.bold("Last change outside the daemon")}  ${drift.at}: ${drift.differences.join("; ")}`] : []),
    ...net.findings.map(
      (finding) =>
        `${finding.level === "error" ? color.red("✗") : color.yellow("!")} ${finding.detail}\n  ${color.dim(finding.fix)}`,
    ),
  ];
}

async function ask(socket: string): Promise<NetStatus> {
  const client = await connectHost(socket, ANSWER_TIMEOUT_MS);
  try {
    return await client.netStatus();
  } finally {
    client.close();
  }
}
