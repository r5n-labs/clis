export type RecordedRequest = { authorization: string | null; body: string; method: string; path: string };

export type FakeRoute = (request: Request, url: URL) => Response | undefined | Promise<Response | undefined>;

export type FakeGitHub = { requests: RecordedRequest[]; stop(): Promise<void>; url: string };

const LOOPBACK = "127.0.0.1";
const NOT_FOUND = 404;

export function fakeGitHub(route: FakeRoute): FakeGitHub {
  const requests: RecordedRequest[] = [];
  const server = Bun.serve({
    async fetch(request) {
      const url = new URL(request.url);
      requests.push({
        authorization: request.headers.get("authorization"),
        body: await request.clone().text(),
        method: request.method,
        path: url.pathname + url.search,
      });
      return (await route(request, url)) ?? Response.json({ message: "Not Found" }, { status: NOT_FOUND });
    },
    hostname: LOOPBACK,
    port: 0,
  });
  return { requests, stop: () => server.stop(true), url: `http://${LOOPBACK}:${server.port}` };
}
