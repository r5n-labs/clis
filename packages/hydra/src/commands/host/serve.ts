import { args, Exit, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import {
  accountUid,
  distinctAccountUids,
  HostDaemonError,
  LeaseFileError,
  LiveReadingError,
  macosLiveSource,
  startHostDaemon,
} from "../../host";
import { budgetPath, readBudgetOrExit } from "./budget-file";

const serveArgs = args({
  budget: { description: "Read the host budget from this file", displayDefault: budgetPath(undefined), type: "string" },
});

type ServeCtx = Ctx<typeof serveArgs>;

const STOP_SIGNALS = ["SIGINT", "SIGTERM"] as const;

export class HostServeCommand extends BaseCommand {
  name = "serve";
  description = "Run the host daemon, which grants guest leases to fleets from the host budget and live state";
  args = serveArgs;

  async execute(ctx: ServeCtx) {
    validateKnownArgs(ctx.args, serveArgs, "Run 'hydra host serve --help' for supported options");
    if (process.platform !== "darwin") {
      throw new Exit("hydra host serve reads the host's live state on macOS only", "Run it on a macOS host");
    }
    const budget = readBudgetOrExit(budgetPath(ctx.args.budget));
    const daemon = await startHostDaemon({
      budget,
      live: macosLiveSource(budget.disk.path),
      log: (line) => process.stdout.write(`${line}\n`),
      uidOf: distinctAccountUids(accountUid),
    }).catch((error: unknown) => {
      throw startFailure(error);
    });
    await stopSignal();
    await daemon.stop();
  }
}

function startFailure(error: unknown): unknown {
  if (error instanceof HostDaemonError) return new Exit(error.message, error.hint);
  if (error instanceof LiveReadingError) return new Exit(error.message, "The daemon grants nothing it cannot measure");
  if (error instanceof LeaseFileError) {
    return new Exit(
      error.message,
      "Restore the file, or move it aside once every fleet's guests are gone; the daemon never starts with fewer leases than it recorded",
    );
  }
  return error;
}

function stopSignal(): Promise<void> {
  return new Promise((resolve) => {
    const stop = () => {
      for (const signal of STOP_SIGNALS) process.off(signal, stop);
      resolve();
    };
    for (const signal of STOP_SIGNALS) process.on(signal, stop);
  });
}
