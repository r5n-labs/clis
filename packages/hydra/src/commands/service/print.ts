import { args, type ConfigManager, Exit, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { homeOf } from "../../home";
import {
  AccountLookupError,
  currentAccount,
  fleetService,
  hostService,
  PlistValueError,
  renderServiceScript,
  type Service,
  ServiceOptionError,
} from "../../service";
import type { HydraConfig } from "../../types";

const printArgs = args({
  budget: { description: "With --host: the host budget file the daemon reads", type: "string" },
  host: {
    default: false,
    description: "Print the root host daemon's LaunchDaemon instead of this fleet's",
    type: "boolean",
  },
  script: {
    default: false,
    description: "Print the root script that installs the staged property list and loads it",
    type: "boolean",
  },
  socket: { description: "For a fleet: the host daemon socket hydra serve asks for leases", type: "string" },
  stage: { description: "With --script: the directory holding the reviewed property list", type: "string" },
});

type PrintCtx = Ctx<typeof printArgs>;

const ROOT_UID = 0;

export class ServicePrintCommand extends BaseCommand {
  name = "print";
  description = "Print this fleet's LaunchDaemon, or with --host the host daemon's, with an explicit environment";
  args = printArgs;

  async execute(ctx: PrintCtx) {
    validateKnownArgs(ctx.args, printArgs, "Run 'hydra service print --help' for supported options");
    if (ctx.args.host && ctx.args.socket !== undefined) throw new Exit("--socket is for a fleet's service, not --host");
    if (!ctx.args.host && ctx.args.budget !== undefined) throw new Exit("--budget goes with --host");
    if (ctx.args.script !== (ctx.args.stage !== undefined)) {
      throw new Exit("--script and --stage go together", "Pass the directory the reviewed property list is staged in");
    }
    try {
      const service = ctx.args.host ? hostService({ budget: ctx.args.budget }) : thisFleet(ctx.config, ctx.args.socket);
      process.stdout.write(
        ctx.args.stage === undefined ? service.plist : renderServiceScript({ service, stage: ctx.args.stage }),
      );
    } catch (error) {
      if (
        error instanceof ServiceOptionError ||
        error instanceof PlistValueError ||
        error instanceof AccountLookupError
      ) {
        throw new Exit(error.message);
      }
      throw error;
    }
  }
}

function thisFleet(config: ConfigManager<HydraConfig>, socket: string | undefined): Service {
  const fleet = config.get("fleet");
  if (!fleet) {
    throw new Exit("config.json names no fleet", "Run hydra service print as the fleet's account, with its home");
  }
  if (process.getuid?.() === ROOT_UID) {
    throw new Exit(
      "A fleet's service never runs as root",
      "Run hydra service print as the fleet's account, or pass --host",
    );
  }
  const account = currentAccount();
  return fleetService({
    account: account.name,
    accountHome: account.home,
    fleet: fleet.id,
    home: homeOf(config),
    socket,
  });
}
