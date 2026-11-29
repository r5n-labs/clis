import { color } from "@r5n/cli-core";
import {
  describeCommand,
  describeDiscord,
  fileAlertStore,
  isoTime,
  type QueueState,
  secretFileProblem,
  undeliveredAlerts,
} from "../../alerts";
import { type AlertsConfig, configuredSinks, isWebhook, type SinkName } from "../../config/alerts";

export const NO_SINK_HINT =
  "Run hydra alerts set discord --webhook-file <path>, or hydra alerts set command --argv <json>";

export function alertLines(alerts: AlertsConfig | undefined, pools: boolean, home: string, now: number): string[] {
  if (configuredSinks(alerts).length === 0) return pools ? [`${color.bold("Alerts")} ${color.yellow("no sink")}`] : [];
  const lines = [color.bold("Alerts")];
  if (alerts?.discord) {
    const file = isWebhook(alerts.discord) ? alerts.discord.webhookFile : alerts.discord.botTokenFile;
    const problem = secretFileProblem(file);
    lines.push(`  discord: ${describeDiscord(alerts.discord)}`);
    if (problem) lines.push(color.yellow(`    The file ${problem}`));
  }
  if (alerts?.command) lines.push(`  command: ${describeCommand(alerts.command)}`);
  return [...lines, ...queueLines(home, now, configuredSinks(alerts))];
}

function queueLines(home: string, now: number, sinks: readonly SinkName[]): string[] {
  let state: QueueState;
  try {
    state = fileAlertStore(home).load();
  } catch (error) {
    return [color.yellow(`  ${(error as Error).message}`)];
  }
  const stopped = sinks.flatMap((sink) => {
    const stop = state.stopped[sink];
    return stop
      ? [
          color.yellow(
            `  ${sink} stopped at ${isoTime(stop.at)} after HTTP ${stop.status}: ${stop.detail}; change its settings or its file to resume`,
          ),
        ]
      : [];
  });
  const waiting = undeliveredAlerts(state, now, sinks).map(({ count, error, oldest, sink }) =>
    color.yellow(
      `  ${count} ${count === 1 ? "alert" : "alerts"} for ${sink} undelivered since ${isoTime(oldest)}${error ? `: ${error}` : ""}`,
    ),
  );
  return [...stopped, ...waiting];
}
