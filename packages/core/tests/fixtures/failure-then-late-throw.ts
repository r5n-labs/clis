import { args, Cancel, ConfigManager, createCommandFactory, defineCli, Exit } from "../../index";

const LATE_THROW_MS = 30;
const KEEP_ALIVE_MS = 1000;
const SUCCESS_EXIT_CODE = 0;
const OWN_EXIT_CODE = 5;
const LATE_EXIT_CODE = 7;

const failures: Record<string, () => Error> = {
  cancel: () => new Cancel(),
  "exit-five": () => new Exit("own failure", "fix it", OWN_EXIT_CODE),
  "exit-zero": () => new Exit("own failure", "fix it", SUCCESS_EXIT_CODE),
};

const fail = createCommandFactory()({
  args: args({
    hold: { default: false, description: "Keep a timer alive instead of throwing later", type: "boolean" },
    how: { default: "result", description: "cancel, exit-zero, exit-five or result", type: "string" },
  }),
  description: "Fail, or finish, while a timer is pending",
  json: true,
  name: "fail",
  run: async (ctx) => {
    if (ctx.args.hold) setInterval(() => {}, KEEP_ALIVE_MS);
    else
      setTimeout(() => {
        throw new Exit("late failure", "too late", LATE_EXIT_CODE);
      }, LATE_THROW_MS);

    const failure = failures[ctx.args.how];
    if (failure) throw failure();
    ctx.output.result({ finished: true });
  },
});

void defineCli({
  commands: [fail],
  config: new ConfigManager("/nonexistent/config.json", {}),
  name: "failure-then-late-throw",
}).main();
