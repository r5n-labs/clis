import { randomUUID } from "node:crypto";
import type { FakeRoute, RecordedRequest } from "./fake-github";

export type FakeStatistics = {
  totalAcquiredJobs: number;
  totalAssignedJobs: number;
  totalAvailableJobs: number;
  totalBusyRunners: number;
  totalIdleRunners: number;
  totalRegisteredRunners: number;
  totalRunningJobs: number;
};

export type FakeJob = Record<string, unknown> & { messageType: string };

export type FakeScaleSet = {
  disableUpdate: boolean;
  id: number;
  labels: { name: string; type: string }[];
  name: string;
  runnerGroupId: number;
  statistics: FakeStatistics;
};

export type FakeRunner = { busy: boolean; id: number; jitConfig: string; name: string; scaleSetId: number };

export type FakeSession = { id: string; ownerName: string; queueToken: string; scaleSetId: number };

export type FakeScaleSetOptions = {
  adminTokenTtlSeconds?: number;
  holdMs?: number;
  queueUrl?: (url: string, sessionId: string) => string;
  registrationFailures?: number;
  route?: FakeRoute;
  serviceUrl?: (url: string) => string;
};

export type FakeScaleSetService = {
  acks: number[];
  acquireCalls: number[][];
  acquired: Set<number>;
  addGroup(name: string): number;
  capacities: number[];
  enqueue(scaleSetId: number, jobs: FakeJob[], statistics?: Partial<FakeStatistics>): number;
  exchanges: () => number;
  expireAdminTokens(): void;
  expireQueueTokens(): void;
  omitSessionStatistics(): void;
  lastMessageIds: string[];
  requests: RecordedRequest[];
  runners: Map<number, FakeRunner>;
  scaleSets: Map<number, FakeScaleSet>;
  sessions: Map<string, FakeSession>;
  stop(): Promise<void>;
  url: string;
};

type QueuedMessage = { id: number; jobs: FakeJob[]; scaleSetId: number; statistics: FakeStatistics };

export const INSTALLATION_TOKEN = `ghs_${"i".repeat(36)}`;
export const MAX_BODY_JOBS = 50;

const LOOPBACK = "127.0.0.1";
const API_VERSION = "6.0-preview";
const DEFAULT_GROUP_ID = 1;
const DEFAULT_HOLD_MS = 40;
const DEFAULT_TTL_SECONDS = 3_600;
const POLL_STEP_MS = 5;
const MS_PER_SECOND = 1_000;
const FIRST_SCALE_SET_ID = 10;
const FIRST_RUNNER_ID = 100;
const TENANT = "/tenant";

const ZERO_STATISTICS: FakeStatistics = {
  totalAcquiredJobs: 0,
  totalAssignedJobs: 0,
  totalAvailableJobs: 0,
  totalBusyRunners: 0,
  totalIdleRunners: 0,
  totalRegisteredRunners: 0,
  totalRunningJobs: 0,
};

export function fakeJwt(claims: Record<string, unknown>): string {
  const part = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "none", typ: "JWT" })}.${part(claims)}.${randomUUID().replaceAll("-", "")}`;
}

export function exception(status: number, name: string, message: string): Response {
  const typeName = `GitHub.DistributedTask.WebApi.${name}, GitHub.DistributedTask.WebApi`;
  return Response.json({ $id: "1", errorCode: 0, eventId: 3000, message, typeName, typeKey: name }, { status });
}

export function fakeScaleSetService(options: FakeScaleSetOptions = {}): FakeScaleSetService {
  const holdMs = options.holdMs ?? DEFAULT_HOLD_MS;
  const ttl = options.adminTokenTtlSeconds ?? DEFAULT_TTL_SECONDS;
  let registrationFailures = options.registrationFailures ?? 0;
  let exchanges = 0;
  let nextScaleSetId = FIRST_SCALE_SET_ID;
  let nextRunnerId = FIRST_RUNNER_ID;
  let nextGroupId = DEFAULT_GROUP_ID + 1;
  let nextMessageId = 1;
  let sessionStatistics = true;
  const groups = new Map<string, number>([["default", DEFAULT_GROUP_ID]]);
  const registrationTokens = new Set<string>();
  const adminTokens = new Set<string>();
  const queue: QueuedMessage[] = [];
  const state = {
    acks: [] as number[],
    acquireCalls: [] as number[][],
    acquired: new Set<number>(),
    capacities: [] as number[],
    lastMessageIds: [] as string[],
    requests: [] as RecordedRequest[],
    runners: new Map<number, FakeRunner>(),
    scaleSets: new Map<number, FakeScaleSet>(),
    sessions: new Map<string, FakeSession>(),
  };

  const server = Bun.serve({
    async fetch(request) {
      const url = new URL(request.url);
      state.requests.push({
        authorization: request.headers.get("authorization"),
        body: await request.clone().text(),
        method: request.method,
        path: url.pathname + url.search,
      });
      const override = await options.route?.(request, url);
      if (override) return override;
      return (await handle(request, url)) ?? Response.json({ message: "Not Found" }, { status: 404 });
    },
    hostname: LOOPBACK,
    port: 0,
  });
  const base = `http://${LOOPBACK}:${server.port}`;

  function bearer(request: Request): string {
    return request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  }

  function scaleSetBody(set: FakeScaleSet) {
    return {
      createdOn: "2026-01-01T00:00:00Z",
      id: set.id,
      labels: set.labels,
      name: set.name,
      RunnerSetting: set.disableUpdate ? { disableUpdate: true } : {},
      runnerGroupId: set.runnerGroupId,
      runnerGroupName: [...groups].find(([, id]) => id === set.runnerGroupId)?.[0] ?? "",
      statistics: set.statistics,
    };
  }

  function sessionBody(session: FakeSession) {
    const set = state.scaleSets.get(session.scaleSetId);
    return {
      messageQueueAccessToken: session.queueToken,
      messageQueueUrl: options.queueUrl?.(base, session.id) ?? `${base}/queue/${session.id}`,
      ownerName: session.ownerName,
      runnerScaleSet: set ? scaleSetBody(set) : undefined,
      sessionId: session.id,
      ...(sessionStatistics ? { statistics: set?.statistics ?? ZERO_STATISTICS } : {}),
    };
  }

  async function poll(request: Request, session: FakeSession, url: URL): Promise<Response> {
    state.capacities.push(Number(request.headers.get("x-scalesetmaxcapacity")));
    state.lastMessageIds.push(url.searchParams.get("lastMessageId") ?? "");
    const after = Number(url.searchParams.get("lastMessageId") ?? 0);
    const deadline = Date.now() + holdMs;
    for (;;) {
      const next = queue.find(
        (message) =>
          message.scaleSetId === session.scaleSetId && message.id > after && !state.acks.includes(message.id),
      );
      if (next) {
        return Response.json({
          body: JSON.stringify(next.jobs.slice(0, MAX_BODY_JOBS)),
          messageId: next.id,
          messageType: "RunnerScaleSetJobMessages",
          statistics: next.statistics,
        });
      }
      if (Date.now() >= deadline) return new Response(null, { status: 202 });
      await Bun.sleep(POLL_STEP_MS);
    }
  }

  function handleQueue(request: Request, url: URL): Response | Promise<Response> | undefined {
    const [, , sessionId, messageId] = url.pathname.split("/");
    const session = state.sessions.get(sessionId ?? "");
    if (!session) return Response.json({ message: "no such session" }, { status: 404 });
    if (bearer(request) !== session.queueToken) return new Response("expired", { status: 401 });
    if (request.method === "GET" && messageId === undefined) return poll(request, session, url);
    if (request.method === "DELETE" && messageId !== undefined) {
      state.acks.push(Number(messageId));
      return new Response(null, { status: 204 });
    }
    return undefined;
  }

  async function handleService(request: Request, url: URL, path: string): Promise<Response | undefined> {
    if (url.searchParams.get("api-version") !== API_VERSION) return Response.json({ message: "api" }, { status: 400 });
    const token = bearer(request);
    const acquire = path.match(/^\/_apis\/runtime\/runnerscalesets\/(\d+)\/acquirejobs$/);
    if (acquire && request.method === "POST") {
      const scaleSetId = Number(acquire[1]);
      const owner = [...state.sessions.values()].find((session) => session.scaleSetId === scaleSetId);
      if (!owner || owner.queueToken !== token) return new Response("expired", { status: 401 });
      const ids = (await request.json()) as number[];
      state.acquireCalls.push(ids);
      for (const id of ids) state.acquired.add(id);
      return Response.json({ count: ids.length, value: ids });
    }
    if (!adminTokens.has(token)) return Response.json({ message: "bad admin token" }, { status: 401 });

    if (path === "/_apis/runtime/runnergroups/" && request.method === "GET") {
      const name = url.searchParams.get("groupName") ?? "";
      const id = groups.get(name.toLowerCase());
      const value = id === undefined ? [] : [{ id, isDefaultGroup: id === DEFAULT_GROUP_ID, name, size: 0 }];
      return Response.json({ count: value.length, value });
    }

    if (path === "/_apis/runtime/runnerscalesets") {
      if (request.method === "GET") {
        const group = Number(url.searchParams.get("runnerGroupId"));
        const name = url.searchParams.get("name");
        const value = [...state.scaleSets.values()]
          .filter((set) => set.runnerGroupId === group && (name === null || set.name === name))
          .map(scaleSetBody);
        return Response.json({ count: value.length, value });
      }
      if (request.method === "POST") {
        const body = (await request.json()) as Omit<FakeScaleSet, "disableUpdate" | "id" | "statistics"> & {
          RunnerSetting?: { disableUpdate?: boolean };
        };
        const set: FakeScaleSet = {
          disableUpdate: body.RunnerSetting?.disableUpdate ?? false,
          id: nextScaleSetId++,
          labels: body.labels,
          name: body.name,
          runnerGroupId: body.runnerGroupId,
          statistics: { ...ZERO_STATISTICS },
        };
        state.scaleSets.set(set.id, set);
        return Response.json(scaleSetBody(set));
      }
    }

    const scaleSetMatch = path.match(/^\/_apis\/runtime\/runnerscalesets\/(\d+)(\/.*)?$/);
    if (scaleSetMatch) {
      const set = state.scaleSets.get(Number(scaleSetMatch[1]));
      const rest = scaleSetMatch[2] ?? "";
      if (!set) return Response.json({ message: "scale set not found" }, { status: 404 });
      return handleScaleSet(request, set, rest);
    }

    const runnerMatch = path.match(/^\/_apis\/distributedtask\/pools\/0\/agents(?:\/(\d+))?$/);
    if (runnerMatch) return handleRunner(request, url, runnerMatch[1]);
    return undefined;
  }

  async function handleScaleSet(request: Request, set: FakeScaleSet, rest: string): Promise<Response | undefined> {
    if (rest === "" && request.method === "GET") return Response.json(scaleSetBody(set));
    if (rest === "" && request.method === "DELETE") {
      state.scaleSets.delete(set.id);
      return new Response(null, { status: 204 });
    }
    if (rest === "/sessions" && request.method === "POST") {
      if ([...state.sessions.values()].some((session) => session.scaleSetId === set.id)) {
        return exception(409, "TaskAgentSessionConflictException", "The scale set already has a session");
      }
      const body = (await request.json()) as { ownerName: string };
      const session: FakeSession = {
        id: randomUUID(),
        ownerName: body.ownerName,
        queueToken: fakeJwt({ exp: Math.floor(Date.now() / MS_PER_SECOND) + ttl, scope: "queue" }),
        scaleSetId: set.id,
      };
      state.sessions.set(session.id, session);
      return Response.json(sessionBody(session));
    }
    const sessionMatch = rest.match(/^\/sessions\/([\w-]+)$/);
    if (sessionMatch) {
      const session = state.sessions.get(sessionMatch[1] ?? "");
      if (!session) return Response.json({ message: "session not found" }, { status: 404 });
      if (request.method === "PATCH") {
        session.queueToken = fakeJwt({ exp: Math.floor(Date.now() / MS_PER_SECOND) + ttl, scope: "queue" });
        return Response.json(sessionBody(session));
      }
      if (request.method === "DELETE") {
        state.sessions.delete(session.id);
        return new Response(null, { status: 204 });
      }
    }
    if (rest === "/generatejitconfig" && request.method === "POST") {
      const body = (await request.json()) as { name: string; workFolder: string };
      if ([...state.runners.values()].some((runner) => runner.name === body.name)) {
        return exception(409, "AgentExistsException", `A runner named ${body.name} already exists`);
      }
      const runner: FakeRunner = {
        busy: false,
        id: nextRunnerId++,
        jitConfig: Buffer.from(`${body.name}:${randomUUID()}:${"x".repeat(80)}`).toString("base64"),
        name: body.name,
        scaleSetId: set.id,
      };
      state.runners.set(runner.id, runner);
      return Response.json({
        encodedJITConfig: runner.jitConfig,
        runner: { id: runner.id, name: runner.name, runnerScaleSetId: set.id },
      });
    }
    return undefined;
  }

  function handleRunner(request: Request, url: URL, id: string | undefined): Response | undefined {
    const reference = (runner: FakeRunner) => ({
      id: runner.id,
      name: runner.name,
      runnerScaleSetId: runner.scaleSetId,
    });
    if (id === undefined && request.method === "GET") {
      const name = url.searchParams.get("agentName");
      const value = [...state.runners.values()].filter((runner) => runner.name === name).map(reference);
      return Response.json({ count: value.length, value });
    }
    const runner = state.runners.get(Number(id));
    if (!runner) return exception(404, "AgentNotFoundException", `No runner with id ${id}`);
    if (request.method === "GET") return Response.json(reference(runner));
    if (request.method === "DELETE") {
      if (runner.busy) return exception(400, "JobStillRunningException", "The runner is running a job");
      state.runners.delete(runner.id);
      return new Response(null, { status: 204 });
    }
    return undefined;
  }

  async function handle(request: Request, url: URL): Promise<Response | undefined> {
    const path = url.pathname;
    if (path.endsWith("/actions/runners/registration-token") && request.method === "POST") {
      if (request.headers.get("authorization") !== `Bearer ${INSTALLATION_TOKEN}`) {
        return Response.json({ message: "Bad credentials" }, { status: 401 });
      }
      const token = `AAAA${randomUUID().replaceAll("-", "").toUpperCase()}`;
      registrationTokens.add(token);
      return Response.json({ expires_at: new Date(Date.now() + 3_600_000).toISOString(), token }, { status: 201 });
    }
    if (path === "/actions/runner-registration" && request.method === "POST") {
      const token = request.headers.get("authorization")?.replace(/^RemoteAuth /, "") ?? "";
      if (!registrationTokens.has(token)) return Response.json({ message: "bad token" }, { status: 403 });
      if (registrationFailures > 0) {
        registrationFailures--;
        return Response.json({ message: `RemoteAuth ${token} not usable yet` }, { status: 401 });
      }
      exchanges++;
      const admin = fakeJwt({ exp: Math.floor(Date.now() / MS_PER_SECOND) + ttl, scope: "admin" });
      adminTokens.add(admin);
      return Response.json({ token: admin, url: options.serviceUrl?.(base) ?? `${base}${TENANT}/` });
    }
    if (path.startsWith("/queue/")) return handleQueue(request, url);
    if (path.startsWith(`${TENANT}/`)) return handleService(request, url, path.slice(TENANT.length));
    return undefined;
  }

  return {
    ...state,
    addGroup(name: string): number {
      const id = nextGroupId++;
      groups.set(name.toLowerCase(), id);
      return id;
    },
    enqueue(scaleSetId: number, jobs: FakeJob[], statistics: Partial<FakeStatistics> = {}): number {
      const assigned = jobs.filter((job) => job.messageType === "JobAssigned").length;
      const totals = { ...ZERO_STATISTICS, totalAssignedJobs: assigned, ...statistics };
      const id = nextMessageId++;
      queue.push({ id, jobs, scaleSetId, statistics: totals });
      const set = state.scaleSets.get(scaleSetId);
      if (set) set.statistics = totals;
      return id;
    },
    exchanges: () => exchanges,
    omitSessionStatistics(): void {
      sessionStatistics = false;
    },
    expireAdminTokens(): void {
      adminTokens.clear();
    },
    expireQueueTokens(): void {
      for (const session of state.sessions.values()) {
        session.queueToken = fakeJwt({ exp: 0, scope: "queue", stale: randomUUID() });
      }
    },
    stop: () => server.stop(true),
    url: base,
  };
}

export function job(messageType: string, runnerRequestId: number, extra: Record<string, unknown> = {}): FakeJob {
  return {
    eventName: "push",
    jobDisplayName: `build ${runnerRequestId}`,
    jobId: `job-${runnerRequestId}`,
    jobWorkflowRef: "acme/app/.github/workflows/ci.yml@refs/heads/main",
    messageType,
    ownerName: "acme",
    queueTime: "2026-01-01T00:00:00Z",
    repositoryName: "app",
    requestLabels: ["self-hosted", "linux"],
    runnerRequestId,
    workflowRunId: 9000 + runnerRequestId,
    ...extra,
  };
}
