const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_STEP_MS = 5;

export type UntilOptions = { stepMs?: number; timeoutMs?: number };

export async function until(
  check: () => boolean | Promise<boolean>,
  what: string,
  options: UntilOptions = {},
): Promise<void> {
  const deadline = Date.now() + (options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await Bun.sleep(options.stepMs ?? DEFAULT_STEP_MS);
  }
}
