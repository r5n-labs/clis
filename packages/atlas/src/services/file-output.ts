import { randomUUID } from "node:crypto";
import { type FileHandle, link, lstat, mkdir, open, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { color, Exit, hasErrorCode, log } from "@r5n/cli-core";
import { OUTPUT_EXISTS_TAG, OUTPUT_NOT_FILE_TAG, WRITE_FAILED_TAG } from "../constants";

export type PrivateFileOptions = { force: boolean; existsHint: string; label?: string };

const PRIVATE_FILE_MODE = 0o600;
const DEFAULT_LABEL = "Output file";

export async function writePrivateFile(outputPath: string, body: string, options: PrivateFileOptions): Promise<void> {
  try {
    await mkdir(dirname(outputPath), { recursive: true });
    await assertWritableTarget(outputPath);
    await writeThroughTemporaryFile(outputPath, body, options);
  } catch (error) {
    if (error instanceof Exit) throw error;
    throw new Exit(
      `Failed to write ${outputPath}`,
      `Check that ${dirname(outputPath)} is a writable directory`,
      undefined,
      { cause: error, tag: WRITE_FAILED_TAG },
    );
  }
}

async function assertWritableTarget(outputPath: string): Promise<void> {
  const destination = await lstat(outputPath).catch((error) => {
    if (hasErrorCode(error, "ENOENT")) return null;
    throw error;
  });
  if (!destination || destination.isFile() || destination.isSymbolicLink()) return;

  throw new Exit(
    `Output path is not a regular file: ${outputPath}`,
    "Choose a path that is a regular file or does not exist yet",
    undefined,
    { tag: OUTPUT_NOT_FILE_TAG },
  );
}

async function writeThroughTemporaryFile(outputPath: string, body: string, options: PrivateFileOptions): Promise<void> {
  const tempPath = join(dirname(outputPath), `.${basename(outputPath)}.${randomUUID()}.tmp`);
  let fileHandle: FileHandle | null = null;
  try {
    fileHandle = await open(tempPath, "wx", PRIVATE_FILE_MODE);
    await fileHandle.chmod(PRIVATE_FILE_MODE);
    await fileHandle.writeFile(body, "utf8");
    await fileHandle.sync();
    await fileHandle.close();
    fileHandle = null;
    if (options.force) {
      await rename(tempPath, outputPath);
      return;
    }
    await link(tempPath, outputPath).catch((error) => {
      if (!hasErrorCode(error, "EEXIST")) throw error;
      throw new Exit(`${options.label ?? DEFAULT_LABEL} already exists: ${outputPath}`, options.existsHint, undefined, {
        tag: OUTPUT_EXISTS_TAG,
      });
    });
  } catch (error) {
    await fileHandle?.close().catch(() => undefined);
    await discardTemporaryFile(tempPath);
    throw error;
  }
  await discardTemporaryFile(tempPath);
}

async function discardTemporaryFile(tempPath: string): Promise<void> {
  await rm(tempPath, { force: true }).catch((error) => {
    const reason = error instanceof Error ? error.message : String(error);
    log.warn(
      color.yellow(`Could not remove temporary file ${tempPath} (${reason}); delete it once nothing holds it open`),
      { output: process.stderr },
    );
  });
}
