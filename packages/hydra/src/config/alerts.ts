export const SINK_NAMES = ["discord", "command"] as const;

export type SinkName = (typeof SINK_NAMES)[number];

export type DiscordWebhookConfig = { webhookFile: string };

export type DiscordBotConfig = { botTokenFile: string; channelId: string };

export type DiscordSinkConfig = DiscordWebhookConfig | DiscordBotConfig;

export type CommandSinkConfig = { argv: string[] };

export type AlertsConfig = { command?: CommandSinkConfig; discord?: DiscordSinkConfig };

export function isSinkName(value: string): value is SinkName {
  return (SINK_NAMES as readonly string[]).includes(value);
}

export function configuredSinks(alerts: AlertsConfig | undefined): SinkName[] {
  return SINK_NAMES.filter((name) => alerts?.[name] !== undefined);
}

export function isWebhook(config: DiscordSinkConfig): config is DiscordWebhookConfig {
  return "webhookFile" in config;
}
