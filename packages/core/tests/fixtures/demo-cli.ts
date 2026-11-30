import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  args,
  Cancel,
  ConfigManager,
  canPrompt,
  confirm,
  createCommandFactory,
  defineCli,
  Exit,
  log,
  positionals,
  spinner,
} from "../../index";

type DemoConfig = { greeting: string };

const BIG_RESULT_ITEMS = 50_000;
const SPINNER_RUN_MS = 200;
const FLUSH_PAUSE_MS = 100;

const defineCommand = createCommandFactory<DemoConfig>();

const greet = defineCommand({
  args: args({
    loud: { alias: "l", default: false, description: "Shout", type: "boolean" },
    salutation: { description: "Greeting to use", type: "string" },
  }),
  description: "Greet someone",
  examples: ["demo greet Ada", "demo greet Ada --json"],
  json: true,
  name: "greet",
  positionals: positionals({ name: { description: "Who to greet", required: true } }),
  run: async (ctx) => {
    console.log("stray log");
    console.table([{ stray: "table" }]);
    console.count("stray count");
    console.group("stray group");
    console.groupEnd();
    console.dirxml("stray dirxml");
    console.trace("stray trace");
    console.write("stray console write\n");
    log.info("framework log");
    process.stdout.write("stray write\n");
    const message = `${ctx.args.salutation ?? ctx.config.get("greeting")}, ${ctx.positionals.name}`;
    ctx.output.result({ message }, (data) => (ctx.args.loud ? data.message.toUpperCase() : data.message));
  },
});

const fail = defineCommand({
  args: args({
    code: { default: 1, description: "Exit code", type: "number" },
    message: { default: "command failed", description: "Failure message", type: "string" },
    tag: { description: "Error tag", type: "string" },
  }),
  description: "Fail with Exit",
  json: true,
  name: "fail",
  run: async (ctx) => {
    throw new Exit(ctx.args.message, "try again", ctx.args.code, { cause: new Error("root cause"), tag: ctx.args.tag });
  },
});

const crash = defineCommand({
  description: "Throw an unexpected error",
  json: true,
  name: "crash",
  run: async () => {
    throw new AggregateError([new Exit("first", "first hint")], "crashed");
  },
});

const twice = defineCommand({
  description: "Emit two results",
  json: true,
  name: "twice",
  run: async (ctx) => {
    ctx.output.result({ first: true });
    ctx.output.result({ second: true });
  },
});

const big = defineCommand({
  description: "Emit a large result, then fail",
  json: true,
  name: "big",
  run: async (ctx) => {
    ctx.output.result(Array.from({ length: BIG_RESULT_ITEMS }, (_, index) => ({ index })));
    throw new Exit("failed after the result");
  },
});

const bigint = defineCommand({
  description: "Emit a result JSON cannot represent",
  json: true,
  name: "bigint",
  run: async (ctx) => {
    ctx.output.result({ count: 1n });
  },
});

const spin = defineCommand({
  description: "Fail while a spinner is running",
  json: true,
  name: "spin",
  run: async () => {
    spinner().start("working");
    await Bun.sleep(SPINNER_RUN_MS);
    throw new Error("network down");
  },
});

const silent = defineCommand({ description: "Emit nothing", json: true, name: "silent", run: async () => {} });

const code = defineCommand({ description: "Return an exit code", name: "code", run: async () => 3 });

const flush = defineCommand({
  description: "Wait for stdout writes, then return an exit code",
  name: "flush",
  run: async () => {
    process.stdout.write("first\n");
    await Bun.sleep(FLUSH_PAUSE_MS);
    await new Promise<void>((resolve) => process.stdout.write("flushed\n", () => resolve()));
    return 3;
  },
});

const cancel = defineCommand({
  description: "Throw Cancel",
  name: "cancel",
  run: async () => {
    throw new Cancel();
  },
});

const ask = defineCommand({
  description: "Ask a question",
  json: true,
  name: "ask",
  prompts: true,
  run: async (ctx) => {
    const answer = await confirm({ message: "Proceed?" });
    ctx.output.result({ answer, interactive: ctx.interactive }, (data) => `interactive=${data.interactive}`);
  },
});

const wizard = defineCommand({
  description: "Prompt only when interactive",
  name: "wizard",
  prompts: true,
  run: async (ctx) => {
    const proceed = ctx.interactive ? await confirm({ message: "Continue?" }) : false;
    const prompt = canPrompt(ctx);
    ctx.output.result(proceed, (value) => `interactive=${ctx.interactive} proceed=${value} canPrompt=${prompt}`);
  },
});

const plain = defineCommand({
  description: "Print text only",
  name: "plain",
  run: async (ctx) => {
    ctx.output.result("plain output", (text) => text);
  },
});

const exec = defineCommand({
  args: args({ cwd: { alias: "C", description: "Directory to run in", type: "string" } }),
  description: "Run a child command",
  json: true,
  name: "exec",
  passthrough: true,
  positionals: positionals({ command: { description: "Command to run", required: true, variadic: true } }),
  run: async (ctx) => {
    const result = { command: ctx.positionals.command, cwd: ctx.args.cwd, json: ctx.json };
    ctx.output.result(result, (data) => data.command.join(" "));
  },
});

const echo = defineCommand({
  args: args({
    count: { default: 1, description: "Times to repeat", type: "number" },
    dryRun: { description: "Preview only", type: "boolean" },
    item: { alias: "i", description: "Item to use", type: "string" },
    verbose: { alias: "v", description: "Explain each step", type: "boolean" },
  }),
  description: "Echo the parsed options",
  json: true,
  name: "echo",
  run: async (ctx) => {
    ctx.output.result(ctx.args);
  },
});

const loose = defineCommand({
  description: "Accept anything",
  name: "loose",
  run: async (ctx) => {
    ctx.output.result("loose", (text) => text);
  },
  strict: false,
});

const list = defineCommand({
  description: "List stones",
  json: true,
  name: "list",
  run: async (ctx) => {
    ctx.output.result(["0001"], (ids) => ids.join("\n"));
  },
});

const remove = defineCommand({
  description: "Delete a stone",
  name: "delete",
  positionals: positionals({ id: { description: "Stone ID", required: true } }),
  run: async (ctx) => {
    ctx.output.result(ctx.positionals.id, (id) => `deleted ${id}`);
  },
});

const clearNotes = defineCommand({
  description: "Clear the notes",
  name: "clear",
  run: async (ctx) => {
    ctx.output.result("notes cleared", (text) => text);
  },
});

const notes = defineCommand({
  description: "Open the notes editor",
  name: "notes",
  run: async (ctx) => {
    ctx.output.result("notes editor opened", (text) => text);
  },
  subcommands: [clearNotes],
});

const stone = defineCommand({ description: "Manage stones", name: "stone", subcommands: [list, remove] });

const cli = defineCli({
  bin: "demo",
  commands: [
    greet,
    fail,
    crash,
    twice,
    big,
    bigint,
    spin,
    silent,
    code,
    flush,
    cancel,
    ask,
    wizard,
    plain,
    exec,
    echo,
    loose,
    notes,
    stone,
  ],
  config: new ConfigManager<DemoConfig>(
    process.env.R5N_CORE_DEMO_CONFIG ?? join(tmpdir(), "r5n-core-demo-missing", "config.json"),
    { greeting: "Hello" },
  ),
  description: "A demo CLI",
  interactive: { clearOnStart: false, goodbyeMessage: "Bye from demo" },
  name: "Demo",
  version: "1.0.0",
});

await cli.main();
