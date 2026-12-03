import { statfsSync } from "node:fs";
import { availableParallelism, freemem } from "node:os";

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;
const MS_PER_SECOND = 1000;
const CONTROL_CHARACTERS = /[^\P{Cc}\n\t]/gu;

export function stripControl(text: string): string {
  return text.replace(CONTROL_CHARACTERS, "");
}

type NotReadyError = new (reason: "not-ready", operation: string, target: string, detail: string) => Error;

export function waiter(pollMs: number, NotReady: NotReadyError) {
  return async (deadlineMs: number, operation: string, name: string, done: () => Promise<boolean>): Promise<void> => {
    const deadline = Date.now() + deadlineMs;
    while (!(await done())) {
      if (Date.now() >= deadline) {
        throw new NotReady("not-ready", operation, name, `no answer within ${deadlineMs / MS_PER_SECOND} s`);
      }
      await Bun.sleep(pollMs);
    }
  };
}

export function hostResources(path: string): { cpus: number; diskGiB: number; memoryMiB: number } {
  const disk = statfsSync(path);
  return {
    cpus: availableParallelism(),
    diskGiB: Math.floor((disk.bavail * disk.bsize) / GIB),
    memoryMiB: Math.floor(freemem() / MIB),
  };
}
