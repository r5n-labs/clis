import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  args,
  Cancel,
  ConfigManager,
  canPrompt,
  color,
  confirm,
  createCommandFactory,
  defineCli,
  Exit,
  log,
  multiselect,
  positionals,
  select,
  spinner,
  text,
} from "../../index";

type DemoConfig = { greeting: string };

const BIG_RESULT_ITEMS = 50_000;
const SPINNER_RUN_MS = 200;
const FLUSH_PAUSE_MS = 100;
const LATE_WRITE_MS = 50;
const WORK_MS = 400;
const CONNECTION_EXIT_CODE = 7;
const RETURNED_EXIT_CODE = 3;
const CHATTER_STEPS = 20;
const CHATTER_REPEATS = 2_000;
const CHATTER_PAUSE_MS = 10;
const OVERRUN_BYTES = 500_000;
const OVERRUN_MS = 1_500;
const CHOICES = [{ value: "one" }, { value: "two" }];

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
    throw new Exit(ctx.args.message, `try ${color.green("again")}`, ctx.args.code, {
      cause: new Error("root cause"),
      tag: ctx.args.tag,
    });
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

const callable = defineCommand({
  description: "Emit a function as the result",
  json: true,
  name: "callable",
  run: async (ctx) => {
    ctx.output.result(() => BIG_RESULT_ITEMS);
  },
});

function connectionLost(): Exit {
  return new Exit("connection lost", "try again", CONNECTION_EXIT_CODE, { cause: new Error("reset") });
}

const detached = defineCommand({
  args: args({
    emit: { default: false, description: "Emit the result first", type: "boolean" },
    reject: { default: false, description: "Reject a promise instead of throwing", type: "boolean" },
    wait: { default: true, description: "Wait for an answer that never comes", type: "boolean" },
  }),
  description: "Fail outside the command's own promise",
  json: true,
  name: "detached",
  run: async (ctx) => {
    if (ctx.args.emit) ctx.output.result({ emitted: true });
    setTimeout(() => {
      const failure = connectionLost();
      if (!ctx.args.reject) throw failure;
      void Promise.reject(failure);
    }, LATE_WRITE_MS);
    if (ctx.args.wait) await new Promise(() => setInterval(() => {}, LATE_WRITE_MS));
  },
});

const settle = defineCommand({
  description: "Finish in the tick in which something else fails",
  json: true,
  name: "settle",
  run: async (ctx) => {
    const { promise, resolve } = Promise.withResolvers<void>();
    setTimeout(() => {
      resolve();
      throw connectionLost();
    }, LATE_WRITE_MS);
    await promise;
    ctx.output.result({ settled: true }, () => "settled");
  },
});

const overrun = defineCommand({
  args: args({ file: { default: "", description: "File to write when the work is done", type: "string" } }),
  description: "Keep working after something else fails",
  name: "overrun",
  run: async (ctx) => {
    process.stdout.write("z".repeat(OVERRUN_BYTES));
    setTimeout(() => {
      throw connectionLost();
    }, LATE_WRITE_MS);
    await Bun.sleep(OVERRUN_MS);
    await Bun.write(ctx.args.file, "finished");
  },
});

const chatter = defineCommand({
  args: args({
    channel: { default: "stderr", description: "Where the progress goes", type: "string" },
    pause: { default: CHATTER_PAUSE_MS, description: "How long to pause after each step", type: "number" },
  }),
  description: "Write progress for a while",
  name: "chatter",
  run: async (ctx) => {
    const progress = spinner();
    const channels: Record<string, (text: string) => void> = {
      log: (text) => log.info(text),
      spinner: (text) => progress.message(text),
      stderr: (text) => process.stderr.write(text),
    };
    if (ctx.args.channel === "spinner") progress.start();
    for (let step = 0; step < CHATTER_STEPS; step += 1) {
      channels[ctx.args.channel]?.(`${step} ${"progress ".repeat(CHATTER_REPEATS)}`);
      await Bun.sleep(ctx.args.pause);
    }
    ctx.output.result("chatter finished", (text) => text);
  },
});

const hangup = defineCommand({
  description: "Close stdout, then fail",
  name: "hangup",
  run: async () => {
    process.stdout.destroy();
    await Bun.sleep(LATE_WRITE_MS);
    return CONNECTION_EXIT_CODE;
  },
});

const work = defineCommand({
  args: args({ pause: { default: WORK_MS, description: "How long to work in milliseconds", type: "number" } }),
  description: "Show progress, then finish",
  json: true,
  name: "work",
  run: async (ctx) => {
    const progress = spinner();
    progress.start("Packing...");
    await Bun.sleep(ctx.args.pause);
    progress.message("Publishing...");
    progress.stop("\x1b[1mPublished\x1b[0m");
    const stdin = process.stdin.isTTY ? "" : await Bun.stdin.text();
    ctx.output.result({ stdin }, (data) => `work finished after ${data.stdin}`);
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

const code = defineCommand({
  args: args({ value: { default: RETURNED_EXIT_CODE, description: "Value to return", type: "number" } }),
  description: "Return an exit code",
  name: "code",
  run: async (ctx) => ctx.args.value,
});

const tinted = defineCommand({
  description: "Emit a coloured result",
  json: true,
  name: "tinted",
  run: async (ctx) => {
    ctx.output.result({ raw: "\x1b[1mraw\x1b[0m", status: color.green("ok") }, (data) => data.status);
  },
});

const late = defineCommand({
  description: "Emit a result and write again after finishing",
  json: true,
  name: "late",
  run: async (ctx) => {
    setTimeout(() => {
      console.log("late log");
      process.stdout.write("late write\n");
    }, LATE_WRITE_MS);
    ctx.output.result({ scheduled: true }, () => "scheduled");
  },
});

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

const questions: Record<string, () => Promise<unknown>> = {
  confirm: () => confirm({ message: "Proceed?" }),
  multiselect: () => multiselect({ message: "Proceed?", options: CHOICES }),
  select: () => select({ message: "Proceed?", options: CHOICES }),
  text: () => text({ message: "Proceed?" }),
};

const ask = defineCommand({
  args: args({ kind: { default: "confirm", description: "Prompt to show", type: "string" } }),
  description: "Ask a question",
  json: true,
  name: "ask",
  prompts: true,
  run: async (ctx) => {
    const answer = await questions[ctx.args.kind]?.();
    ctx.output.result(
      { answer, interactive: ctx.interactive },
      (data) => `interactive=${data.interactive} answer=${data.answer}`,
    );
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
  args: args({
    cwd: { alias: "C", description: "Directory to run in", displayDefault: "the current directory", type: "string" },
  }),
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
    callable,
    detached,
    settle,
    overrun,
    chatter,
    hangup,
    work,
    spin,
    silent,
    code,
    late,
    tinted,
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
