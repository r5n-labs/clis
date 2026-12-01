import { Cancel, Exit, renderFailure, UsageError } from "../../index";

const STARTUP_EXIT_CODE = 4;

const cyclic = new Error("first");
cyclic.cause = new Error("second", { cause: cyclic });

const payload = { code: "rate_limited", retry: { after: 5 } };
const structured = new Exit("request failed", undefined, STARTUP_EXIT_CODE, {
  cause: Object.assign(new Error(), { message: payload }),
});
Object.assign(structured, { hint: payload, message: payload });

const failures: Record<string, unknown> = {
  cancel: new Cancel(),
  coloured: new Exit("\x1b[31mred\x1b[0m alert", "\x1b[32mgreen\x1b[0m hint", 1, {
    cause: new Error("\x1b[33myellow\x1b[0m cause"),
  }),
  cyclic,
  nameless: new AggregateError([new RangeError()]),
  bare: Object.create(null),
  structured,
  text: "\x1b[31mplain\x1b[0m text",
  error: new Error("config unreadable"),
  usage: new UsageError("Choose one source", "Pass --file or --stdin", {
    cause: new Error("both given"),
    tag: "Conflict",
  }),
  exit: new Exit("Home not found", "Pass --home <path>", STARTUP_EXIT_CODE, { cause: new Error("ENOENT") }),
};

const [kind = "error", mode = "text"] = process.argv.slice(2);

process.exit(renderFailure(failures[kind], { json: mode === "json" }));
