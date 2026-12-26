globalThis.fetch = Object.assign(
  (target: Parameters<typeof fetch>[0]): Promise<Response> => {
    throw new Error(`The reference tried to reach ${target instanceof Request ? target.url : target}`);
  },
  { preconnect: () => undefined },
);
