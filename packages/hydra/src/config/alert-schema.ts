import { isAbsolute } from "node:path";
import { array, fail, string } from "banditypes";
import { type AlertsConfig, type CommandSinkConfig, configuredSinks, type DiscordSinkConfig } from "./alerts";
import { asFields, onlyKeys, required } from "./fields";

const ALERT_KEYS = ["command", "discord"];
const WEBHOOK_KEYS = ["webhookFile"];
const BOT_KEYS = ["botTokenFile", "channelId"];
const COMMAND_KEYS = ["argv"];
const MAX_ARGUMENTS = 32;
const MAX_ARGUMENT_LENGTH = 1024;
const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}]/u;
const SNOWFLAKE = /^[1-9]\d{15,19}$/;

const pathSchema = string().map((value) => (isAbsolute(value) && !CONTROL_CHARACTERS.test(value) ? value : fail()));
const channelSchema = string().map((value) => (SNOWFLAKE.test(value) ? value : fail()));
const argumentSchema = string().map((value) =>
  value.length <= MAX_ARGUMENT_LENGTH && !CONTROL_CHARACTERS.test(value) ? value : fail(),
);
const argvSchema = array(argumentSchema).map((argv) =>
  argv.length > 0 && argv.length <= MAX_ARGUMENTS && isAbsolute(argv[0] as string) ? argv : fail(),
);

export const ARGV_EXPECTED = `a list of 1 to ${MAX_ARGUMENTS} arguments without control characters, the first an absolute path to the program`;

export function parseAlerts(value: unknown): AlertsConfig | undefined {
  if (value === undefined) return undefined;
  const alerts = asFields(value, "alerts");
  onlyKeys(alerts, ALERT_KEYS, "alerts", "alerts");
  if (alerts.discord !== undefined) parseDiscordSink(alerts.discord);
  if (alerts.command !== undefined) parseCommandSink(alerts.command);
  const parsed = alerts as AlertsConfig;
  if (configuredSinks(parsed).length === 0) {
    throw new Error("alerts must name at least one sink: discord or command");
  }
  return parsed;
}

export function parseDiscordSink(value: unknown): DiscordSinkConfig {
  const label = "alerts.discord";
  const discord = asFields(value, label);
  if (discord.webhookFile !== undefined) {
    onlyKeys(discord, WEBHOOK_KEYS, label, "a Discord webhook sink, which takes no bot token or channel");
    required(discord.webhookFile, pathSchema, `${label}.webhookFile`, "an absolute path");
    return discord as DiscordSinkConfig;
  }
  onlyKeys(discord, BOT_KEYS, label, "a Discord sink");
  if (discord.botTokenFile === undefined) {
    throw new Error(`${label} needs webhookFile, or botTokenFile with channelId`);
  }
  required(discord.botTokenFile, pathSchema, `${label}.botTokenFile`, "an absolute path");
  required(discord.channelId, channelSchema, `${label}.channelId`, "a Discord channel id, as a string of digits");
  return discord as DiscordSinkConfig;
}

export function parseCommandSink(value: unknown): CommandSinkConfig {
  const label = "alerts.command";
  const command = asFields(value, label);
  onlyKeys(command, COMMAND_KEYS, label, "a command sink");
  required(command.argv, argvSchema, `${label}.argv`, ARGV_EXPECTED);
  return command as CommandSinkConfig;
}
