import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { args, color, Exit, log, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { loadAtlasConfig, resolveAtlasEnv } from "../services/config";
import { DotenvUnrepresentableValueError, serializeDotenv } from "../services/dotenv";
import { writePrivateFile } from "../services/file-output";
import { parseProfileOption, resolvePath, resolveWorkingDirectory, validatePathOption } from "../utils";

const PROFILE_USAGE = "Usage: atlas export --profile <name,...>";
const CWD_USAGE = "Usage: atlas export --cwd <dir>";
const OUT_USAGE = "Usage: atlas export --out <path>";

export type ExportReport = { path: string; profiles: string[]; keys: string[] };

export const exportEnv = defineCommand({
  args: args({
    cwd: { description: "Working directory override", type: "string" },
    force: { alias: "f", default: false, description: "Overwrite an existing file", type: "boolean" },
    out: { alias: "o", description: "Output .env path", type: "string" },
    profile: { alias: "p", description: "Comma-separated profiles to apply", type: "string" },
    stdout: { default: false, description: "Print to stdout instead of writing a file", type: "boolean" },
  }),
  description: "Export resolved Atlas env to a dotenv file",
  examples: [
    "atlas export --profile app:web,env:dev --out .env.local",
    "atlas export --profile env:dev --stdout",
    "atlas export --profile env:dev --json",
  ],
  json: true,
  name: "export",
  run: async (ctx) => {
    if (ctx.args.stdout && ctx.args.out !== undefined) {
      throw new UsageError(
        "--stdout cannot be combined with --out",
        "Use --stdout to print, or --out <path> to write a file",
      );
    }
    if (ctx.args.stdout && ctx.json) {
      throw new UsageError(
        "--stdout cannot be combined with --json",
        "Use --stdout for the dotenv body, or --json for a summary of the written file",
      );
    }

    validatePathOption(ctx.args.out, "out", OUT_USAGE);
    const cwd = resolveWorkingDirectory(ctx.args.cwd, CWD_USAGE);
    const profiles = parseProfileOption(ctx.args.profile, PROFILE_USAGE);
    const loaded = loadAtlasConfig({ cwd });
    const resolved = resolveAtlasEnv(loaded, { profiles });
    const body = serialiseForExport(resolved.env);

    if (ctx.args.stdout) {
      process.stdout.write(body);
      return;
    }

    const outputPath = ctx.args.out !== undefined ? resolvePath(ctx.args.out, loaded.cwd) : resolved.exportFile;
    await mkdir(dirname(outputPath), { recursive: true });
    await writePrivateFile(outputPath, body, ctx.args.force);

    const applied = resolved.profiles.length > 0 ? resolved.profiles.join(", ") : "no profiles";
    log.success(`Wrote ${color.green(outputPath)} using ${applied}`);
    ctx.output.result<ExportReport>({
      keys: Object.keys(resolved.env).sort(),
      path: outputPath,
      profiles: resolved.profiles,
    });
  },
});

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
