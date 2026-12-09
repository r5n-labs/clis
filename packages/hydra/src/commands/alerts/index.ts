import { args, color, log, positionals, UsageError } from "@r5n/cli-core";
import { describeCommand, describeDiscord, fileAlertStore, isoTime, secretFileProblem } from "../../alerts";
import {
  type AlertsConfig,
  configuredSinks,
  isSinkName,
  isWebhook,
  SINK_NAMES,
  type SinkName,
} from "../../config/alerts";
import { defineCommand, type HydraContext } from "../../define-command";
import { homeOf } from "../../home";
import { NO_SINK_HINT } from "./report";
import { type SetResult, sinkSettings } from "./set";
import { deliveryLines, sendTestAlerts, type TestResult, testFailure } from "./test";

export type SinkReport = { description: string; name: SinkName; problem?: string };

export type AlertsResult = {
  queued: { count: number; sink: SinkName }[];
  sinks: SinkReport[];
  stopped: { at: number; detail: string; sink: SinkName; status: number }[];
};

const alertArgs = args({
  argv: { description: "The command sink's program and arguments, as a JSON array", type: "string" },
  botTokenFile: { description: "Absolute path of a 0600 file holding a Discord bot token", type: "string" },
  channelId: { description: "The Discord channel the bot posts to", type: "string" },
  sink: { description: "With --test, test only this sink: discord or command", type: "string" },
  test: { default: false, description: "Send a test alert to each sink and print what it answered", type: "boolean" },
  webhookFile: { description: "Absolute path of a 0600 file holding a Discord webhook URL", type: "string" },
});

const alertPositionals = positionals({ sink: { description: "Sink to set: discord or command" } });

type AlertsContext = HydraContext<typeof alertArgs, typeof alertPositionals>;

const SINK_FLAGS = ["argv", "botTokenFile", "channelId", "webhookFile"] as const;
const SINK_FLAG_NAMES: Record<(typeof SINK_FLAGS)[number], string> = {
  argv: "--argv",
  botTokenFile: "--bot-token-file",
  channelId: "--channel-id",
  webhookFile: "--webhook-file",
};
const ALERTS_HINT = 'Run "hydra alerts --help" for usage.';

export const alerts = defineCommand({
  name: "alerts",
  description: "Show where Hydra sends alerts, set a sink, or send a test alert",
  tier: "advanced",
  args: alertArgs,
  positionals: alertPositionals,
  json: true,
  examples: [
    "hydra alerts",
    "hydra alerts discord --webhook-file ~/.hydra/credentials/discord-webhook",
    `hydra alerts command --argv '["/usr/local/bin/notify", "--from", "hydra"]'`,
    "hydra alerts --test --sink discord",
  ],
  run: async (ctx) => {
    const sink = checkMode(ctx);
    if (sink) return setSink(ctx, sink);
    if (ctx.args.test) return testSinks(ctx);
    return showSinks(ctx);
  },
});

function checkMode({ args, positionals }: AlertsContext): SinkName | undefined {
  const { sink } = positionals;
  if (sink !== undefined && !isSinkName(sink)) {
    throw new UsageError(`Unknown alert sink "${sink}"`, `Choose one of: ${SINK_NAMES.join(", ")}`);
  }
  if (args.test && sink !== undefined)
    throw new UsageError("--test sends to the sinks already set; name no sink", ALERTS_HINT);
  if (args.sink !== undefined && !args.test) throw new UsageError("--sink needs --test", ALERTS_HINT);
  const flag = SINK_FLAGS.find((name) => args[name] !== undefined);
  if (flag && sink === undefined) {
    throw new UsageError(
      `${SINK_FLAG_NAMES[flag]} needs a sink`,
      "Use hydra alerts discord ... or hydra alerts command ...",
    );
  }
  return sink;
}

async function setSink(ctx: AlertsContext, sink: SinkName): Promise<void> {
  const { description, settings } = await sinkSettings(sink, ctx.args);
  ctx.config.set("alerts", { ...ctx.config.get("alerts"), ...settings });
  const result: SetResult = { description, sink };
  if (!ctx.json) {
    log.success(
      [
        `Alerts go to the ${result.description}`,
        color.dim(`Run hydra alerts --test --sink ${sink} to send a test message`),
      ].join("\n"),
    );
  }
  ctx.output.result(result);
}

async function testSinks(ctx: AlertsContext): Promise<void> {
  const result: TestResult = await sendTestAlerts(ctx.config.get("alerts"), ctx.args.sink);
  if (!ctx.json) log.info(deliveryLines(result));
  ctx.output.result(result);
  const failure = testFailure(result);
  if (failure) throw failure;
}

function showSinks(ctx: AlertsContext): void {
  const config = ctx.config.get("alerts");
  const result = alertsReport(config, homeOf(ctx.config));
  if (!ctx.json) log.info(renderAlerts(result));
  ctx.output.result(result);
}

function alertsReport(config: AlertsConfig | undefined, home: string): AlertsResult {
  const names = configuredSinks(config);
  const state = fileAlertStore(home).load();
  return {
    queued: names.flatMap((sink) => {
      const count = state.messages.filter((message) => message.sink === sink).length;
      return count > 0 ? [{ count, sink }] : [];
    }),
    sinks: names.map((name) => sinkReport(config ?? {}, name)),
    stopped: names.flatMap((sink) => {
      const stop = state.stopped[sink];
      return stop ? [{ at: stop.at, detail: stop.detail, sink, status: stop.status }] : [];
    }),
  };
}

function sinkReport({ command, discord }: AlertsConfig, name: SinkName): SinkReport {
  if (name === "command" || !discord) return { description: command ? describeCommand(command) : "", name };
  const problem = secretFileProblem(isWebhook(discord) ? discord.webhookFile : discord.botTokenFile);
  return { description: describeDiscord(discord), name, ...(problem ? { problem: `The file ${problem}` } : {}) };
}

function renderAlerts({ queued, sinks, stopped }: AlertsResult): string {
  if (sinks.length === 0) return [color.yellow("No alert sink is configured."), color.dim(NO_SINK_HINT)].join("\n");
  return [
    ...sinks.flatMap(({ description, name, problem }) => [
      `${color.bold(name)}: ${description}`,
      ...(problem ? [color.yellow(`  ${problem}`)] : []),
    ]),
    ...stopped.map(({ at, detail, sink, status }) =>
      color.yellow(`${sink} stopped at ${isoTime(at)} after HTTP ${status}: ${detail}; change its settings to resume`),
    ),
    ...queued.map(({ count, sink }) => `${count} ${count === 1 ? "alert" : "alerts"} queued for ${sink}`),
  ].join("\n");
}
