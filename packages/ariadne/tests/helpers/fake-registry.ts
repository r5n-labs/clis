export type RegistryRequest = { method: string; path: string; userAgent: string | null };
export type RegistryReply = { status?: number; body: string };

export type FakeRegistry = {
  url: string;
  requests: RegistryRequest[];
  reply: (reply: RegistryReply) => void;
  hold: () => void;
  release: () => void;
  stop: () => Promise<void>;
};

const LOOPBACK = "127.0.0.1";
const OK_STATUS = 200;

export function distTags(tags: Record<string, string>): RegistryReply {
  return { body: JSON.stringify(tags) };
}

export function fakeRegistry(initial: RegistryReply): FakeRegistry {
  const requests: RegistryRequest[] = [];
  let current = initial;
  let gate: PromiseWithResolvers<void> | null = null;
  const server = Bun.serve({
    fetch: async (request) => {
      requests.push({
        method: request.method,
        path: new URL(request.url).pathname,
        userAgent: request.headers.get("user-agent"),
      });
      if (gate !== null) await gate.promise;
      return new Response(current.body, {
        headers: { "content-type": "application/json" },
        status: current.status ?? OK_STATUS,
      });
    },
    hostname: LOOPBACK,
    port: 0,
  });
  return {
    hold: () => {
      gate = Promise.withResolvers<void>();
    },
    release: () => {
      gate?.resolve();
      gate = null;
    },
    reply: (reply) => {
      current = reply;
    },
    requests,
    stop: async () => {
      gate?.resolve();
      await server.stop(true);
    },
    url: `http://${LOOPBACK}:${server.port}/`,
  };
}

export async function closedPort(): Promise<string> {
  const server = Bun.serve({ fetch: () => new Response(""), hostname: LOOPBACK, port: 0 });
  const url = `http://${LOOPBACK}:${server.port}/`;
  await server.stop(true);
  return url;
}
