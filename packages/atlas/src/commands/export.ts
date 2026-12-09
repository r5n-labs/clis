import { args, color, Exit, log, UsageError } from "@r5n/cli-core";
import { NOTHING_TO_EXPORT_TAG } from "../constants";
import { defineCommand } from "../define-command";
import { loadAtlasConfig, resolveAtlasEnv } from "../services/config";
import { DotenvUnrepresentableValueError, serializeDotenv } from "../services/dotenv";
import { writePrivateFile } from "../services/file-output";
import type { LoadedAtlasConfig } from "../types";
import { parseProfileOption, resolvePath, resolveWorkingDirectory, validatePathOption } from "../utils";

const PROFILE_USAGE = "Usage: atlas export --profile <name,...>";
const CWD_USAGE = "Usage: atlas export --cwd <dir>";
const OUT_USAGE = "Usage: atlas export --out <path|->";
const STDOUT_TARGET = "-";

type ExportReport = { path: string; profiles: string[]; keys: string[] };

export const exportEnv = defineCommand({
  args: args({
    cwd: { description: "Working directory override", type: "string" },
    force: { alias: "f", default: false, description: "Overwrite an existing file", type: "boolean" },
    out: { alias: "o", description: "Output .env path, or - to print the body to stdout", type: "string" },
    profile: { alias: "p", description: "Comma-separated profiles to apply", type: "string" },
  }),
  description: "Export resolved Atlas env to a dotenv file or stdout",
  examples: [
    "atlas export --profile app:web,env:dev --out .env.local",
    "atlas export --profile env:dev --out -",
    "atlas export --profile env:dev --json",
  ],
  json: true,
  name: "export",
  run: async (ctx) => {
    const toStdout = ctx.args.out === STDOUT_TARGET;
    if (toStdout && ctx.json) {
      throw new UsageError(
        "--out - cannot be combined with --json",
        "Use --out - for the dotenv body, or --json for a summary of the written file",
      );
    }

    validatePathOption(ctx.args.out, "out", OUT_USAGE);
    const cwd = resolveWorkingDirectory(ctx.args.cwd, CWD_USAGE);
    const profiles = parseProfileOption(ctx.args.profile, PROFILE_USAGE);
    const loaded = loadAtlasConfig({ cwd });
    const resolved = resolveAtlasEnv(loaded, { profiles });
    if (resolved.profiles.length === 0) throw nothingToExport(loaded);
    const body = serialiseForExport(resolved.env);

    if (toStdout) {
      process.stdout.write(body);
      return;
    }

    const outputPath = ctx.args.out !== undefined ? resolvePath(ctx.args.out, loaded.cwd) : resolved.exportFile;
    await writePrivateFile(outputPath, body, { existsHint: "Use --force to overwrite it", force: ctx.args.force });

    log.success(`Wrote ${color.green(outputPath)} using ${resolved.profiles.join(", ")}`);
    ctx.output.result<ExportReport>({
      keys: Object.keys(resolved.env).sort(),
      path: outputPath,
      profiles: resolved.profiles,
    });
  },
});

function nothingToExport(loaded: LoadedAtlasConfig): Exit {
  const configPath = loaded.projectPath ?? loaded.globalPath;
  const options = { tag: NOTHING_TO_EXPORT_TAG };
  if (configPath === undefined) {
    return new Exit(
      "Nothing to export: no Atlas config found",
      "Run 'atlas init' to create a config",
      undefined,
      options,
    );
  }
  return new Exit(
    "Nothing to export: no Atlas profile applies",
    `Pass --profile <name>, or set defaults.profiles in ${configPath}`,
    undefined,
    options,
  );
}

function serialiseForExport(env: Record<string, string>): string {
  try {
    return serializeDotenv(env);
  } catch (error) {
    if (!(error instanceof DotenvUnrepresentableValueError)) throw error;
    throw new Exit(
      error.message,
      `Change the value of ${error.key}, or pass it with 'atlas run', which needs no dotenv file`,
      undefined,
      { tag: error._tag },
    );
  }
}
