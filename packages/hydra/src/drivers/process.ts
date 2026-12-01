export type ProcessOptions = {
  echo?: boolean;
  env?: Record<string, string | undefined>;
  input?: Uint8Array;
  maxOutputChars?: number;
  timeoutMs: number;
};

export type ProcessResult = { exitCode: number; stderr: string; stdout: string; timedOut: boolean };

type Collector = { done: Promise<void>; stop: () => Promise<void>; text: () => string };

const DRAIN_GRACE_MS = 2000;
const KILLED_EXIT_CODE = 1;
const TRIM_FACTOR = 2;

export async function runProcess(argv: readonly string[], options: ProcessOptions): Promise<ProcessResult> {
  const proc = Bun.spawn([...argv], {
    env: options.env,
    stderr: "pipe",
    stdin: options.input ?? "ignore",
    stdout: "pipe",
  });
  let timedOut = false;
  const killer = setTimeout(() => {
    timedOut = true;
    proc.kill("SIGKILL");
  }, options.timeoutMs);
  const abandoned = Promise.withResolvers<undefined>();
  const abandon = setTimeout(abandoned.resolve, options.timeoutMs + DRAIN_GRACE_MS);
  const limit = options.maxOutputChars ?? Number.POSITIVE_INFINITY;
  const stdout = collector(proc.stdout, options.echo ? process.stdout : undefined, limit);
  const stderr = collector(proc.stderr, options.echo ? process.stderr : undefined, limit);
  try {
    const exitCode = await Promise.race([proc.exited, abandoned.promise]);
    if (!(await drainedWithin([stdout, stderr], DRAIN_GRACE_MS))) await Promise.all([stdout.stop(), stderr.stop()]);
    const killed = exitCode === undefined || proc.signalCode !== null;
    return {
      exitCode: killed ? exitCode || KILLED_EXIT_CODE : exitCode,
      stderr: stderr.text(),
      stdout: stdout.text(),
      timedOut,
    };
  } finally {
    clearTimeout(killer);
    clearTimeout(abandon);
  }
}

async function drainedWithin(collectors: readonly Collector[], graceMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), graceMs);
  });
  try {
    return await Promise.race([Promise.all(collectors.map((collector) => collector.done)).then(() => true), expired]);
  } finally {
    clearTimeout(timer);
  }
}

function collector(stream: ReadableStream<Uint8Array>, echo: NodeJS.WriteStream | undefined, limit: number): Collector {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const read = async (): Promise<void> => {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      echo?.write(chunk.value);
      text += decoder.decode(chunk.value, { stream: true });
      if (text.length > TRIM_FACTOR * limit) text = tail(text, limit);
    }
  };
  const done = read()
    .catch(() => undefined)
    .then(() => {
      text += decoder.decode();
    });
  return { done, stop: () => reader.cancel().catch(() => undefined), text: () => tail(text, limit) };
}

function tail(text: string, limit: number): string {
  return text.length > limit ? text.slice(text.length - limit) : text;
}
