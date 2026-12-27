import { createServer } from "node:net";
import { eachCase, failure, input, inputFile, loadSource, outcome, type Query } from "./reference-kit";

type Environment = Record<string, string>;
export type Attempt = { ms: number; status: number; retryAfter?: string; fault?: boolean; body?: string };
type Call = { bytes: number; attempts: Attempt[] };
type Scenario = { width: number; retries: number; wall: number; calls: Call[] };
type Answered = { model: string; env: Environment; questions: Record<string, unknown>; status?: number; body: string };
type Failure = { cause?: unknown };

const VALID_BODY = JSON.stringify({ model: "m", answers: {}, usage: { input_tokens: 1, output_tokens: 1 } });
const FAILED_CALL = { ms: 0, status: 0 };

function failureWithCause(error: unknown): string {
  const { cause } = error as Failure;
  const words = [SyntaxError, TypeError].some((kind) => cause instanceof kind)
    ? `<${(cause as Error).name}>`
    : ((cause as Error | undefined)?.message ?? "");
  return JSON.stringify([...JSON.parse(failure(error)), words]);
}

export async function evaluator(model: string, env: Environment, transport: unknown, options: Record<string, unknown>) {
  globalThis.fetch = transport as typeof fetch;
  const { createEvaluator } = await loadSource("providers/create-evaluator.ts");
  return createEvaluator(model, options, env);
}

export function virtualClock(start: number) {
  let now = start;
  const timers: { at: number; wake: () => void }[] = [];
  const sleep = (ms: number) => new Promise<void>((wake) => void timers.push({ at: now + ms, wake }));
  const settle = () => new Promise<void>((done) => setImmediate(done));
  const drive = async (work: Promise<unknown>) => {
    let running = true;
    const ended = work.finally(() => {
      running = false;
    });
    await settle();
    while (running) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers.shift();
      if (!next) throw new Error("Nothing is left that could go on");
      now = Math.max(now, next.at);
      next.wake();
      await settle();
    }
    await ended;
  };
  return { now: () => now, sleep, drive };
}

async function play({ width, retries, wall, calls }: Scenario): Promise<string> {
  const { RequestScheduler } = await loadSource("providers/RequestScheduler.ts");
  const clock = virtualClock(wall);
  const log: string[] = [];
  const say = (text: string) => log.push(`${clock.now() - wall} ${text}`);
  const tries = calls.map(() => 0);
  const transport = async (_url: string, { body }: { body: string }) => {
    const place = Number(JSON.parse(body).state.path);
    const attempt = calls[place]?.attempts[tries[place]++] ?? calls[place]?.attempts.at(-1) ?? FAILED_CALL;
    say(`send ${place}`);
    await clock.sleep(attempt.ms);
    if (attempt.fault) throw new Error("broken");
    const headers = attempt.retryAfter === undefined ? {} : { "Retry-After": attempt.retryAfter };
    return new Response(attempt.body ?? VALID_BODY, { status: attempt.status, headers });
  };
  const client = await evaluator("jev-1.13.0", { TYPESAFE_API_KEY: "test-key" }, transport, {
    retries,
    scheduler: new RequestScheduler(clock),
    onRetry: (notice: unknown) => say(`retry ${JSON.stringify(notice)}`),
  });
  const { payloadBytes } = await loadSource("providers/systemone/payload.ts");
  const state = (place: number, source: string) => ({ language: "", path: `${place}`, source, related: [] });
  let next = 0;
  const work = async () => {
    while (next < calls.length) {
      const place = next++;
      const padding = (calls[place]?.bytes ?? 0) - payloadBytes("jev-1.13.0", state(place, ""), []);
      try {
        await client.evaluate({ model: "jev-1.13.0", state: state(place, "x".repeat(padding)), questions: {} });
        say(`answer ${place}`);
      } catch (error) {
        say(`fail ${place} ${failure(error)}`);
      }
    }
  };
  await clock.drive(Promise.all(Array.from({ length: Math.min(width, calls.length) }, work)));
  return log.join("\n");
}

async function reachesProxy(url: string, env: Environment): Promise<string> {
  let reached = false;
  const proxy = createServer((socket) => {
    socket.on("error", () => socket.destroy());
    socket.once("data", () => {
      reached = true;
      socket.end("HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    });
  });
  await new Promise<void>((listening) => proxy.listen(0, "127.0.0.1", listening));
  const address = `127.0.0.1:${(proxy.address() as { port: number }).port}`;
  const variables = Object.entries(env).map(([name, value]) => [name, value.replace("<address>", address)]);
  const asked = `await fetch(${JSON.stringify(url)}).catch(() => undefined)`;
  const child = Bun.spawn([process.execPath, "--no-env-file", "--config=/dev/null", "-e", asked], {
    env: { HOME: process.cwd(), ...Object.fromEntries(variables) },
    stderr: "ignore",
    stdout: "ignore",
  });
  await child.exited;
  proxy.close();
  return reached ? "proxy" : "direct";
}

export const modelQueries: Record<string, Query> = {
  "model-endpoints": async () => {
    const { resolveEndpoint } = await loadSource("providers/endpoint.ts");
    return eachCase(
      input(0),
      ([variable, value, standard]: [string, string, string | null]) =>
        resolveEndpoint(variable, value, standard ?? undefined) ?? null,
    );
  },
  "model-clients": async () => {
    const { endpointIdentity, missingCredentials } = await loadSource("providers/create-evaluator.ts");
    const lines: string[] = [];
    for (const { model, env, asked } of input(0) as { model: string; env: Environment; asked: string }[]) {
      lines.push(outcome(() => endpointIdentity(model, env) ?? null));
      lines.push(outcome(() => missingCredentials(model, env)));
      try {
        const { provider } = await evaluator(model, env, undefined, {});
        const { name, credentials } = provider;
        lines.push(JSON.stringify([name, credentials]));
        lines.push(outcome(() => provider.endpoint({ model: asked })));
      } catch (error) {
        lines.push(failure(error));
      }
    }
    return lines.join("\n");
  },
  "model-payloads": async () => {
    const { envelopeBytes, payloadBytes, serialisePayload } = await loadSource("providers/systemone/payload.ts");
    const { fingerprint } = await loadSource("storage/fingerprints.ts");
    return (inputFile(0) as { model: string; state: unknown; questions: Record<string, unknown> }[])
      .flatMap((payload) => [
        serialisePayload(payload),
        payloadBytes(payload.model, payload.state, Object.values(payload.questions)),
        envelopeBytes(payload.model, payload.state),
        fingerprint(payload.state),
      ])
      .join("\n");
  },
  "model-answers": async () => {
    const lines: string[] = [];
    for (const { model, env, questions, status, body } of input(0) as Answered[]) {
      const client = await evaluator(model, env, async () => new Response(body, { status: status ?? 200 }), {
        retries: 0,
      });
      try {
        lines.push(JSON.stringify(await client.evaluate({ model, state: {}, questions })));
      } catch (error) {
        lines.push(failureWithCause(error));
      }
    }
    return lines.join("\n");
  },
  "model-proxies": async () => {
    const lines: string[] = [];
    for (const [url, env] of input(0) as [string, Environment][])
      lines.push(`${await reachesProxy(url, env)} ${url} ${JSON.stringify(env)}`);
    return lines.join("\n");
  },
  "model-retry-after": async () => {
    process.env.TZ = "UTC";
    const { failureHint, httpFailure, retryDelay } = await loadSource("providers/retries.ts");
    const now = input(1);
    return eachCase(input(0), ([status, header]: [number, string | null]) => {
      const headers: Record<string, string> = header === null ? {} : { "Retry-After": header };
      const failed = httpFailure(new Response("", { status, headers }), now, "Clef endpoint");
      const delays = [0, 1, 2, 3, 4, 5, 9].map((attempt) => retryDelay(attempt, failed));
      return [failed.message, failed.retryable, failed.retryAfterMs, failureHint(failed, "CLEF_API_KEY"), delays];
    });
  },
  "model-schedules": async () => {
    const played: string[] = [];
    for (const scenario of inputFile(0) as Scenario[]) played.push(await play(scenario));
    return played.join("\n--\n");
  },
};
