export type ProcessOptions = {
  cwd?: string;
  env?: Record<string, string | undefined>;
  stdin?: string;
  timeoutMs?: number;
};

export type ProcessResult = { exitCode: number; stderr: string; stdout: string };

export async function runProcess(command: readonly string[], options: ProcessOptions = {}): Promise<ProcessResult> {
  const child = Bun.spawn([...command], {
    cwd: options.cwd,
    env: options.env,
    stderr: "pipe",
    stdin: options.stdin === undefined ? "ignore" : Buffer.from(options.stdin),
    stdout: "pipe",
    timeout: options.timeoutMs,
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exitCode, stderr, stdout };
}

export function runProcessSync(command: readonly string[], options: ProcessOptions = {}): ProcessResult {
  const child = Bun.spawnSync([...command], {
    cwd: options.cwd,
    env: options.env,
    stderr: "pipe",
    stdin: options.stdin === undefined ? "ignore" : Buffer.from(options.stdin),
    stdout: "pipe",
    timeout: options.timeoutMs,
  });
  return { exitCode: child.exitCode ?? -1, stderr: child.stderr.toString(), stdout: child.stdout.toString() };
}
