const LOOPBACK = "127.0.0.1";
const reach = globalThis.fetch;

const guarded = (...[target, options]: Parameters<typeof fetch>): Promise<Response> => {
  const { hostname, origin } = new URL(target instanceof Request ? target.url : target);
  if (hostname !== LOOPBACK) throw new Error(`The reference tried to reach ${origin}`);
  return reach(target, options);
};

globalThis.fetch = Object.assign(guarded, { preconnect: () => undefined });
