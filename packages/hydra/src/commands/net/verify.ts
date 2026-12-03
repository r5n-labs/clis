import { color, Exit, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import type { NetStatus } from "../../net";
import { askHost, defaultSocket, socketArgs } from "../host/status";

const ANSWER_TIMEOUT_MS = 120_000;

export const netVerify = defineCommand({
  name: "verify",
  description: "Ask the host daemon to compare the loaded pf anchor with the rendered one, and report the pf reference",
  args: socketArgs,
  json: true,
  examples: ["hydra net verify", "hydra net verify --json"],
  run: async (ctx) => {
    const socket = ctx.args.socket || defaultSocket(ctx.config.get("fleet")?.id);
    const net = await askHost(socket, (client) => client.netStatus(), ANSWER_TIMEOUT_MS);
    if (!ctx.json) log.info(netLines(socket, net).join("\n"));
    ctx.output.result(net);
    if (net.state === "ok" && net.enforced) return;
    throw new Exit(
      net.state === "off"
        ? "The host daemon loads no pf anchor"
        : `The pf anchor ${net.anchor} ${net.enforced ? "holds, with problems" : "does not hold"}`,
      net.findings[0]?.fix ?? "Read the host daemon's log",
    );
  },
});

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
