import { color, Exit, errorMessage } from "@r5n/cli-core";
import {
  DISCORD_API_URL_ENV,
  describeCommand,
  describeDiscord,
  fileAlertStore,
  isoTime,
  type QueueState,
  resolveDiscordApiUrl,
  secretFileProblem,
  undeliveredAlerts,
} from "../../alerts";
import { type AlertsConfig, configuredSinks, isWebhook, type SinkName } from "../../config/alerts";

export const NO_SINK_HINT =
  "Run hydra alerts set discord --webhook-file <path>, or hydra alerts set command --argv <json>";

export type AlertReportContext = { env: Record<string, string | undefined>; home: string; now: number; pools: boolean };

export function alertLines(alerts: AlertsConfig | undefined, { env, home, now, pools }: AlertReportContext): string[] {
  if (configuredSinks(alerts).length === 0) return pools ? [`${color.bold("Alerts")} ${color.yellow("no sink")}`] : [];
  const lines = [color.bold("Alerts")];
  if (alerts?.discord) {
    const file = isWebhook(alerts.discord) ? alerts.discord.webhookFile : alerts.discord.botTokenFile;
    const problem = secretFileProblem(file);
    lines.push(`  discord: ${describeDiscord(alerts.discord)}`);
    if (problem) lines.push(color.yellow(`    The file ${problem}`));
    lines.push(...discordApiLines(env));
  }
  if (alerts?.command) lines.push(`  command: ${describeCommand(alerts.command)}`);
  return [...lines, ...queueLines(home, now, configuredSinks(alerts))];
}

function discordApiLines(env: Record<string, string | undefined>): string[] {
  if (!env[DISCORD_API_URL_ENV]) return [];
  try {
    const source = color.dim(`(from ${DISCORD_API_URL_ENV}; Hydra sends the webhook or bot token there)`);
    return [`    API ${resolveDiscordApiUrl(env)} ${source}`];
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return [color.yellow(`    ${error.message}`), ...(error.hint ? [color.dim(`    ${error.hint}`)] : [])];
  }
}

function queueLines(home: string, now: number, sinks: readonly SinkName[]): string[] {
  let state: QueueState;
  try {
    state = fileAlertStore(home).load();
  } catch (error) {
    return [color.yellow(`  ${errorMessage(error)}`)];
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
