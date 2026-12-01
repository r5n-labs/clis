import type { AlertsConfig, SinkName } from "../config/alerts";
import { commandSink } from "./command";
import { discordSink, resolveDiscordApiUrl } from "./discord";
import type { AlertSink, Clock } from "./types";

export type SinkOptions = { clock?: Clock; env: Record<string, string | undefined>; only?: SinkName; version: string };

const USER_AGENT_URL = "https://www.npmjs.com/package/@r5n/hydra";

export function createSinks(alerts: AlertsConfig | undefined, options: SinkOptions): AlertSink[] {
  const wanted = (name: SinkName): boolean => options.only === undefined || options.only === name;
  const sinks: AlertSink[] = [];
  if (alerts?.discord && wanted("discord")) {
    sinks.push(
      discordSink(alerts.discord, {
        apiUrl: resolveDiscordApiUrl(options.env),
        clock: options.clock,
        userAgent: `DiscordBot (${USER_AGENT_URL}, ${options.version})`,
      }),
    );
  }
  if (alerts?.command && wanted("command")) sinks.push(commandSink(alerts.command, { home: options.env.HOME }));
  return sinks;
}
