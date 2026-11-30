import { args, Exit, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import {
  artefactLines,
  HYDRA_PACKAGE,
  HYDRA_VERSION,
  InstallScriptError,
  IntegrityError,
  renderInstallScript,
  type ToolchainPins,
  toolchainPins,
} from "../../toolchain";

const printArgs = args({
  group: {
    description: "With --script: the group that may run softnet, the fleet account's own group",
    type: "string",
  },
  integrity: {
    description: `The npm registry's sha512 integrity of ${HYDRA_PACKAGE}@${HYDRA_VERSION}`,
    type: "string",
  },
  script: {
    default: false,
    description: "Print the install script for root instead of the artefact list",
    type: "boolean",
  },
  stage: { description: "With --script: the directory holding the downloaded artefacts", type: "string" },
});

type PrintCtx = Ctx<typeof printArgs>;

export class ToolchainPrintCommand extends BaseCommand {
  name = "print";
  description = "Print the pinned artefacts to download, or with --script the install script for root";
  args = printArgs;

  async execute(ctx: PrintCtx) {
    validateKnownArgs(ctx.args, printArgs, "Run 'hydra toolchain print --help' for supported options");
    const pins = pinsOrExit(ctx.args.integrity);
    if (!ctx.args.script) {
      if (ctx.args.stage !== undefined || ctx.args.group !== undefined) {
        throw new Exit("--stage and --group go with --script", "Add --script to print the install script");
      }
      process.stdout.write(artefactLines(pins));
      return;
    }
    if (ctx.args.stage === undefined || ctx.args.group === undefined) {
      throw new Exit(
        "--script needs --stage and --group",
        "Pass the directory the artefacts were downloaded to and the fleet account's group",
      );
    }
    process.stdout.write(scriptOrExit(pins, ctx.args.stage, ctx.args.group));
  }
}

function pinsOrExit(integrity: string | undefined): ToolchainPins {
  const hint = `Read it with npm view ${HYDRA_PACKAGE}@${HYDRA_VERSION} dist.integrity`;
  if (integrity === undefined) throw new Exit("hydra toolchain print needs --integrity", hint);
  try {
    return toolchainPins(integrity);
  } catch (error) {
    if (error instanceof IntegrityError) throw new Exit(`--integrity ${error.message}`, hint);
    throw error;
  }
}

function scriptOrExit(pins: ToolchainPins, stage: string, group: string): string {
  try {
    return renderInstallScript({ group, pins, stage });
  } catch (error) {
    if (error instanceof InstallScriptError) throw new Exit(error.message);
    throw error;
  }
}
