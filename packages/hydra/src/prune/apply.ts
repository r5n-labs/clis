import { lstatSync, unlinkSync } from "node:fs";
import { runProcess } from "../drivers/process";
import { deleteImageArgv, type ImageBuilder, type ImageRecord } from "../images/linux-oci";
import { formatFileSize } from "../providers/log-files";
import type { PrunePlan } from "./plan";

export type PruneFailure = { detail: string; item: string };

export type PruneResult = { failed: PruneFailure[]; freedBytes: number; images: string[]; logs: string[] };

export type ImageRemover = (record: ImageRecord) => Promise<void>;

export class PruneError extends Error {
  readonly _tag = "PruneError";

  constructor(
    readonly operation: string,
    readonly target: string,
    detail: string,
    options?: ErrorOptions,
  ) {
    super(`Could not ${operation} ${target}: ${detail}`, options);
    this.name = "PruneError";
  }
}

const MS_PER_SECOND = 1000;
const DELETE_TIMEOUT_MS = 2 * 60 * MS_PER_SECOND;
const STDERR_TAIL_LINES = 5;

export type ImageRemoverOptions = { binaries?: Partial<Record<ImageBuilder, string>>; timeoutMs?: number };

export function imageRemover(options: ImageRemoverOptions = {}): ImageRemover {
  const timeoutMs = options.timeoutMs ?? DELETE_TIMEOUT_MS;
  return async (record) => {
    const [tool, ...rest] = deleteImageArgv(record.builder, record.reference);
    const argv = [options.binaries?.[record.builder] ?? (tool as string), ...rest];
    const result = await runProcess(argv, { timeoutMs }).catch((error: unknown) => {
      throw new PruneError("delete the image", record.reference, `${tool} could not start (${message(error)})`, {
        cause: error,
      });
    });
    if (result.timedOut) {
      throw new PruneError(
        "delete the image",
        record.reference,
        `${tool} did not finish within ${timeoutMs / MS_PER_SECOND} s`,
      );
    }
    if (result.exitCode === 0) return;
    const tail = result.stderr.trim().split("\n").slice(-STDERR_TAIL_LINES).join("\n");
    throw new PruneError(
      "delete the image",
      record.reference,
      `${tool} exited with code ${result.exitCode}${tail ? `: ${tail}` : ""}`,
    );
  };
}

export async function applyPrune(
  plan: PrunePlan,
  removeImage: ImageRemover,
  signal?: AbortSignal,
): Promise<PruneResult> {
  const result: PruneResult = { failed: [], freedBytes: 0, images: [], logs: [] };
  for (const { path, record } of plan.images) {
    if (signal?.aborted) return result;
    try {
      await removeImage(record);
      unlinkRegular(path);
      result.images.push(record.reference);
    } catch (error) {
      result.failed.push({ detail: message(error), item: record.reference });
    }
  }
  for (const log of plan.logs) {
    if (signal?.aborted) return result;
    try {
      unlinkRegular(log.path);
      result.logs.push(log.name);
      result.freedBytes += log.bytes;
    } catch (error) {
      result.failed.push({ detail: message(error), item: log.path });
    }
  }
  return result;
}

export function pruneSummary(result: PruneResult): string {
  const images = counted(result.images.length, "image");
  const logs = counted(result.logs.length, "slot log");
  return `${images} and ${logs}, freeing ${formatFileSize(result.freedBytes)} of logs`;
}

function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function unlinkRegular(path: string): void {
  const stats = lstatSync(path, { throwIfNoEntry: false });
  if (!stats) return;
  if (!stats.isFile()) throw new PruneError("remove", path, "it is no longer a regular file");
  unlinkSync(path);
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
