import {
  args,
  type Command,
  type CommandContext,
  type CommandTier,
  createCommandFactory,
  positionals,
  type RetiredCommand,
} from "../../index";

export type GuidedConfig = { runners: number };

const defineCommand = createCommandFactory<GuidedConfig>();

function ran(path: string) {
  return async (ctx: CommandContext<GuidedConfig>) => {
    ctx.output.result({ ran: path, positionals: ctx.positionals }, (data) => `ran ${data.ran}`);
  };
}

const start = defineCommand({
  args: args({
    count: { description: "How many runners to create", type: "number" },
    create: { default: false, description: "Create runners first", type: "boolean" },
  }),
  description: "Start runners",
  json: true,
  name: "start",
  positionals: positionals({ ids: { description: "Runner IDs", variadic: true } }),
  run: ran("guided start"),
});

const supervise = defineCommand({
  description: "Supervise runners",
  json: true,
  name: "supervise",
  run: ran("guided supervise"),
  tier: "internal",
});

const status = defineCommand({ description: "Show runners", json: true, name: "status", run: ran("guided status") });

const merge = defineCommand({ description: "Merge stones", json: true, name: "merge", run: ran("guided stone merge") });

const remove = defineCommand({
  description: "Delete a stone",
  json: true,
  name: "delete",
  run: ran("guided stone delete"),
  tier: "advanced",
});

const repair = defineCommand({
  description: "Repair the stone index",
  json: true,
  name: "repair",
  run: ran("guided stone repair"),
  tier: "internal",
});

const stone = defineCommand({
  description: "List or show stones",
  json: true,
  name: "stone",
  positionals: positionals({ id: { description: "Stone ID" } }),
  run: ran("guided stone"),
  subcommands: [merge, remove, repair],
});

const config = defineCommand({
  description: "Manage the configuration",
  json: true,
  name: "config",
  run: ran("guided config"),
  tier: "advanced",
});

const doctor = defineCommand({
  description: "Check the setup",
  json: true,
  name: "doctor",
  run: ran("guided doctor"),
  tier: "advanced",
});

export const guidedCommands: readonly Command<GuidedConfig>[] = [start, supervise, status, stone, config, doctor];

export const GUIDED_TIERS: Readonly<Record<string, CommandTier>> = {
  "guided config": "advanced",
  "guided doctor": "advanced",
  "guided start": "primary",
  "guided status": "primary",
  "guided stone": "primary",
  "guided stone delete": "advanced",
  "guided stone merge": "primary",
  "guided stone repair": "internal",
  "guided supervise": "internal",
};

export const MIGRATE_HINT = "Install guided 1.x once to migrate the old state.";

export const guidedRetired: readonly RetiredCommand[] = [
  { path: "create", replacement: "guided start --create" },
  { path: "stone list", replacement: "guided stone" },
  { path: "service", replacement: "guided status" },
  { path: "service print", replacement: "guided config" },
  { hint: MIGRATE_HINT, path: "migrate", replacement: "guided start" },
];
