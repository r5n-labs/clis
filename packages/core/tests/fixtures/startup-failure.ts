import { Cancel, Exit, renderFailure, UsageError } from "../../index";

const STARTUP_EXIT_CODE = 4;

const failures: Record<string, unknown> = {
  cancel: new Cancel(),
  error: new Error("config unreadable"),
  usage: new UsageError("Choose one source", "Pass --file or --stdin", {
    cause: new Error("both given"),
    tag: "Conflict",
  }),
  exit: new Exit("Home not found", "Pass --home <path>", STARTUP_EXIT_CODE, { cause: new Error("ENOENT") }),
};

const [kind = "error", mode = "text"] = process.argv.slice(2);

process.exit(renderFailure(failures[kind], { json: mode === "json" }));
