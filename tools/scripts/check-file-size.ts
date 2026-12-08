import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const MAX_LINES = 1000;

const CHECKED_EXTENSIONS = [".ts", ".tsx"];
const LIST_COMMAND = ["git", "ls-files", "-z"] as const;
const PATH_SEPARATOR = "\0";
const NEWLINE_BYTE = 0x0a;
const SUCCESS_EXIT_CODE = 0;
const FAILURE_EXIT_CODE = 1;

export type OversizedFile = { lines: number; path: string };
export type FileSizeReport = { checked: number; oversized: OversizedFile[] };

export class TrackedFilesError extends Error {
  readonly _tag = "TrackedFilesUnavailable";
}

export function countLines(content: Uint8Array): number {
  let newlines = 0;
  for (const byte of content) if (byte === NEWLINE_BYTE) newlines++;
  const unterminated = content.length > 0 && content[content.length - 1] !== NEWLINE_BYTE;
  return unterminated ? newlines + 1 : newlines;
}

async function listTrackedFiles(cwd: string): Promise<string[]> {
  const command = LIST_COMMAND.join(" ");
  let child: Bun.Subprocess<"ignore", "pipe", "pipe">;
  try {
    child = Bun.spawn([...LIST_COMMAND], { cwd, stderr: "pipe", stdin: "ignore", stdout: "pipe" });
  } catch (cause) {
    throw new TrackedFilesError(`Cannot start '${command}' in ${cwd}`, { cause });
  }
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  if (exitCode !== SUCCESS_EXIT_CODE) {
    throw new TrackedFilesError(`'${command}' failed in ${cwd} with exit code ${exitCode}: ${stderr.trim()}`);
  }
  return stdout.split(PATH_SEPARATOR).filter((path) => path !== "");
}

function isChecked(path: string): boolean {
  return CHECKED_EXTENSIONS.some((extension) => path.endsWith(extension));
}

function isRegularFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

export async function checkFileSizes(cwd: string): Promise<FileSizeReport> {
  const candidates = (await listTrackedFiles(cwd)).filter(isChecked);
  const present = candidates.filter((path) => isRegularFile(join(cwd, path)));
  const oversized = present
    .map((path) => ({ lines: countLines(readFileSync(join(cwd, path))), path }))
    .filter((file) => file.lines > MAX_LINES);
  return { checked: present.length, oversized };
}

function renderOversized(report: FileSizeReport): string {
  const lines = report.oversized.map((file) => `${file.path}: ${file.lines} lines, over the ${MAX_LINES}-line limit`);
  const summary = `${report.oversized.length} of ${report.checked} tracked TypeScript files exceed ${MAX_LINES} lines; split them along module seams.`;
  return [...lines, summary].join("\n");
}

async function main(cwd: string): Promise<number> {
  try {
    const report = await checkFileSizes(cwd);
    if (report.oversized.length > 0) {
      console.error(renderOversized(report));
      return FAILURE_EXIT_CODE;
    }
    console.log(`Checked ${report.checked} tracked TypeScript files; none exceeds ${MAX_LINES} lines.`);
    return SUCCESS_EXIT_CODE;
  } catch (error) {
    const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : "";
    console.error(`${error instanceof Error ? error.message : String(error)}${cause}`);
    return FAILURE_EXIT_CODE;
  }
}

if (import.meta.main) process.exit(await main(process.cwd()));
