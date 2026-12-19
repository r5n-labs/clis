import { join } from "node:path";

export type BreakerKind = "runner" | "supervisor";

export type StalledBreaker = { readonly pid: number; kill(): void };

const FIXTURE = join(import.meta.dir, "../fixtures/stalled-breaker.ts");
const STALLED = "stalled";
const KILLED = "SIGKILL";

export async function crashedBreaker(kind: BreakerKind, directory: string): Promise<void> {
  const child = Bun.spawn([process.execPath, FIXTURE, kind, directory, "crash"], { stderr: "pipe", stdout: "ignore" });
  await child.exited;
  if (child.signalCode !== KILLED) {
    throw new Error(
      `The breaker exited with ${child.exitCode} instead of dying: ${await new Response(child.stderr).text()}`,
    );
  }
}

export async function stalledBreaker(kind: BreakerKind, directory: string): Promise<StalledBreaker> {
  const child = Bun.spawn([process.execPath, FIXTURE, kind, directory, "stall"], { stderr: "inherit", stdout: "pipe" });
  const decoder = new TextDecoder();
  let seen = "";
  for await (const chunk of child.stdout) {
    seen += decoder.decode(chunk);
    if (seen.includes(STALLED)) return { kill: () => child.kill(KILLED), pid: child.pid };
  }
  throw new Error(`The breaker exited with ${await child.exited} before it held the guard`);
}
