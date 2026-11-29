import { accessSync, constants, statSync } from "node:fs";
import { args, color, Exit, log, positionals, validateKnownArgs } from "@r5n/cli-core";
import { describeCommand, describeDiscord, readDiscordTarget, SECRET_FILE_HINT, SecretFileError } from "../../alerts";
import { BaseCommand, type Ctx } from "../../base-command";
import { ARGV_EXPECTED, parseCommandSink, parseDiscordSink } from "../../config/alert-schema";
import { type CommandSinkConfig, type DiscordSinkConfig, isSinkName, SINK_NAMES } from "../../config/alerts";

const setArgs = args({
  argv: { description: "The command sink's program and arguments, as a JSON array", type: "string" },
  botTokenFile: { description: "Absolute path of a 0600 file holding a Discord bot token", type: "string" },
  channelId: { description: "The Discord channel the bot posts to", type: "string" },
  webhookFile: { description: "Absolute path of a 0600 file holding a Discord webhook URL", type: "string" },
});

const setPositionals = positionals({ sink: { description: "Sink to set: discord or command" } });

type SetCtx = Ctx<typeof setArgs, typeof setPositionals>;

const DISCORD_USAGE = "Use --webhook-file <path>, or --bot-token-file <path> with --channel-id <id>";
const COMMAND_USAGE = `Use --argv '["/usr/local/bin/notify", "--from", "hydra"]'`;

export class AlertsSetCommand extends BaseCommand {
  name = "set";
  description = "Send alerts to Discord or to a fixed command";
  args = setArgs;
  positionals = setPositionals;

  async execute(ctx: SetCtx) {
    validateKnownArgs(ctx.args, setArgs, "Run 'hydra alerts set --help' for supported options");
    const sink = ctx.positionals.sink;
    if (sink === undefined || !isSinkName(sink)) {
      throw new Exit(`Unknown alert sink "${sink ?? ""}"`, `Choose one of: ${SINK_NAMES.join(", ")}`);
    }

    const alerts = ctx.config.get("alerts");
    if (sink === "discord") {
      const discord = await discordSettings(ctx.args);
      ctx.config.set("alerts", { ...alerts, discord });
      done(describeDiscord(discord), sink);
      return;
    }
    const command = commandSettings(ctx.args);
    ctx.config.set("alerts", { ...alerts, command });
    done(describeCommand(command), sink);
  }
}

async function discordSettings(options: SetCtx["args"]): Promise<DiscordSinkConfig> {
  if (options.argv !== undefined) throw new Exit("--argv applies to the command sink", DISCORD_USAGE);
  const { botTokenFile, channelId, webhookFile } = options;
  if (webhookFile !== undefined && (botTokenFile !== undefined || channelId !== undefined)) {
    throw new Exit("Choose a webhook or a bot, not both", DISCORD_USAGE);
  }
  if (webhookFile === undefined && botTokenFile === undefined) throw new Exit("Name a webhook or a bot", DISCORD_USAGE);

  let discord: DiscordSinkConfig;
  try {
    discord = parseDiscordSink(webhookFile !== undefined ? { webhookFile } : { botTokenFile, channelId });
  } catch (error) {
    throw new Exit((error as Error).message, DISCORD_USAGE);
  }
  try {
    await readDiscordTarget(discord);
  } catch (error) {
    throw new Exit((error as Error).message, error instanceof SecretFileError ? SECRET_FILE_HINT : DISCORD_USAGE);
  }
  return discord;
}

function commandSettings(options: SetCtx["args"]): CommandSinkConfig {
  const { argv, botTokenFile, channelId, webhookFile } = options;
  if (webhookFile !== undefined || botTokenFile !== undefined || channelId !== undefined) {
    throw new Exit("--webhook-file, --bot-token-file and --channel-id apply to the discord sink", COMMAND_USAGE);
  }
  if (argv === undefined) throw new Exit("Name the command with --argv", COMMAND_USAGE);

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

function done(description: string, sink: string): void {
  log.success(
    [`Alerts go to the ${description}`, color.dim(`Run hydra alerts test --sink ${sink} to send a test message`)].join(
      "\n",
    ),
  );
}
