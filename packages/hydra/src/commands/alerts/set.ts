import { accessSync, constants, statSync } from "node:fs";
import { Exit, UsageError } from "@r5n/cli-core";
import { describeCommand, describeDiscord, readDiscordTarget, SECRET_FILE_HINT, SecretFileError } from "../../alerts";
import { ARGV_EXPECTED, parseCommandSink, parseDiscordSink } from "../../config/alert-schema";
import type { AlertsConfig, CommandSinkConfig, DiscordSinkConfig, SinkName } from "../../config/alerts";
import { exitOn, exitOnAsync } from "../../exit-on";

export type SinkFlags = { argv?: string; botTokenFile?: string; channelId?: string; webhookFile?: string };

export type SetResult = { description: string; sink: SinkName };

export type SinkSettings = { description: string; settings: AlertsConfig };

const DISCORD_USAGE = "Use --webhook-file <path>, or --bot-token-file <path> with --channel-id <id>";
const COMMAND_USAGE = `Use --argv '["/usr/local/bin/notify", "--from", "hydra"]'`;

export async function sinkSettings(sink: SinkName, flags: SinkFlags): Promise<SinkSettings> {
  if (sink === "command") {
    const command = commandSettings(flags);
    return { description: describeCommand(command), settings: { command } };
  }
  const discord = await discordSettings(flags);
  return { description: describeDiscord(discord), settings: { discord } };
}

async function discordSettings(flags: SinkFlags): Promise<DiscordSinkConfig> {
  if (flags.argv !== undefined) throw new UsageError("--argv applies to the command sink", DISCORD_USAGE);
  const { botTokenFile, channelId, webhookFile } = flags;
  if (webhookFile !== undefined && (botTokenFile !== undefined || channelId !== undefined)) {
    throw new UsageError("Choose a webhook or a bot, not both", DISCORD_USAGE);
  }
  if (webhookFile === undefined && botTokenFile === undefined) {
    throw new UsageError("Name a webhook or a bot", DISCORD_USAGE);
  }

  const discord = exitOn(Error, DISCORD_USAGE, () =>
    parseDiscordSink(webhookFile !== undefined ? { webhookFile } : { botTokenFile, channelId }),
  );
  await exitOnAsync(
    Error,
    (error) => (error instanceof SecretFileError ? SECRET_FILE_HINT : DISCORD_USAGE),
    () => readDiscordTarget(discord),
  );
  return discord;
}

function commandSettings(flags: SinkFlags): CommandSinkConfig {
  const { argv, botTokenFile, channelId, webhookFile } = flags;
  if (webhookFile !== undefined || botTokenFile !== undefined || channelId !== undefined) {
    throw new UsageError("--webhook-file, --bot-token-file and --channel-id apply to the discord sink", COMMAND_USAGE);
  }
  if (argv === undefined) throw new UsageError("Name the command with --argv", COMMAND_USAGE);

  let command: CommandSinkConfig;
  try {
    command = parseCommandSink({ argv: JSON.parse(argv) });
  } catch {
    throw new Exit(`--argv must be a JSON array: ${ARGV_EXPECTED}`, COMMAND_USAGE);
  }
  const program = command.argv[0] as string;
  try {
    accessSync(program, constants.X_OK);
    if (!statSync(program).isFile()) throw new Error("not a file");
  } catch {
    throw new Exit(`${program} is not an executable file`, "Hydra runs the command directly, without a shell");
  }
  return command;
}
