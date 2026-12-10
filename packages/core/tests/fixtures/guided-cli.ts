import { appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigManager, confirm, defineCli, type SuggestContext, type SuggestHook, type Suggestion } from "../../index";
import { type GuidedConfig, guidedCommands, guidedRetired } from "./guided-commands";

const SLOW_MS = 300;
const HANG_TICK_MS = 1_000;
const MANY = 5;
const SUGGESTIONS: readonly Suggestion[] = [
  { command: "guided start --create", reason: "No runner is configured here" },
  { command: "guided status", reason: "Two runners are registered" },
];
const CONTROL: readonly Suggestion[] = [
  { command: "guided \x1b[31mstatus\x1b[0m", reason: "bell\x07 tab\t return\r line\nCommands:\n  fake  row" },
  { command: "guided doctor", reason: "\x1b[2Kerased" },
];
const MALFORMED: readonly Suggestion[] = JSON.parse('[{ "command": "guided status", "reason": 7 }]');
const EMPTY_COMMAND: readonly Suggestion[] = [{ command: "", reason: "nothing to run" }];

type Mode = (ctx: SuggestContext<GuidedConfig>) => readonly Suggestion[] | Promise<readonly Suggestion[]>;

const modes: Record<string, Mode> = {
  async: async () => SUGGESTIONS,
  chatter: () => {
    console.log("hook chatter log");
    process.stdout.write("hook chatter write\n");
    return SUGGESTIONS;
  },
  context: (ctx) => [{ command: `${ctx.cli.bin} status`, reason: `${ctx.cwd} ${ctx.config.path}` }],
  control: () => CONTROL,
  empty: () => EMPTY_COMMAND,
  hang: () =>
    new Promise(() => {
      setInterval(() => {}, HANG_TICK_MS);
    }),
  leak: () => {
    setInterval(() => {}, HANG_TICK_MS);
    return SUGGESTIONS;
  },
  malformed: () => MALFORMED,
  many: () =>
    Array.from({ length: MANY }, (_, index) => ({ command: `guided start ${index}`, reason: `entry ${index}` })),
  ok: () => SUGGESTIONS,
  prompt: async () => {
    await confirm({ message: "Hook question?" });
    return SUGGESTIONS;
  },
  reject: async () => {
    throw new Error("hook rejected");
  },
  slow: async () => {
    await Bun.sleep(SLOW_MS);
    return SUGGESTIONS;
  },
  throw: () => {
    throw new Error("hook failed");
  },
};

const mode = process.env.GUIDED_SUGGEST;
const callLog = process.env.GUIDED_SUGGEST_LOG;

function record(ctx: SuggestContext<GuidedConfig>): void {
  if (!callLog) return;
  appendFileSync(callLog, `${JSON.stringify({ bin: ctx.cli.bin, config: ctx.config.path, cwd: ctx.cwd })}\n`);
}

const suggest: SuggestHook<GuidedConfig> = (ctx) => {
  record(ctx);
  return modes[mode ?? ""]?.(ctx) ?? [];
};

const cli = defineCli({
  bin: "guided",
  commands: guidedCommands,
  config: new ConfigManager<GuidedConfig>(
    process.env.GUIDED_CONFIG ?? join(tmpdir(), "r5n-core-guided-missing", "config.json"),
    { runners: 0 },
  ),
  description: "A guided demo CLI",
  interactive: { clearOnStart: false, goodbyeMessage: "Bye from guided" },
  name: "Guided",
  retired: guidedRetired,
  ...(mode === undefined ? {} : { suggest }),
  version: "2.0.0",
});

void cli.main();
