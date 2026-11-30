import { createConnection, type Socket } from "node:net";
import type { NetStatus } from "../net/pf-firewall";
import type { Lease, LeaseRequest } from "./leases";
import type { OfferRequest, PoolOffer } from "./offers";
import {
  encodeLine,
  type HostErrorCode,
  type HostOperation,
  type HostReplies,
  type HostReply,
  type HostStatus,
  type ReleaseReply,
  type ReportReply,
} from "./protocol";

export type HostClientErrorCode = HostErrorCode | "closed" | "timeout" | "unreachable";

export class HostClientError extends Error {
  readonly _tag = "HostClientError";

  constructor(
    readonly socket: string,
    readonly code: HostClientErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "HostClientError";
  }
}

export type HostClient = {
  close(): void;
  lease(request: LeaseRequest): Promise<Lease>;
  netStatus(): Promise<NetStatus>;
  offer(pools: readonly OfferRequest[]): Promise<PoolOffer[]>;
  release(slot: string): Promise<ReleaseReply>;
  report(slots: readonly LeaseRequest[]): Promise<ReportReply>;
  status(): Promise<HostStatus>;
};

type Pending = {
  reject: (error: Error) => void;
  resolve: (payload: Record<string, unknown>) => void;
  timer?: ReturnType<typeof setTimeout>;
};

const DEFAULT_TIMEOUT_MS = 10_000;

export async function connectHost(path: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<HostClient> {
  const socket = await open(path);
  const pending = new Map<number, Pending>();
  let nextId = 1;
  let buffer = "";

  const settle = (reply: HostReply) => {
    if (reply.id === null) return;
    const entry = pending.get(reply.id);
    if (!entry) return;
    pending.delete(reply.id);
    clearTimeout(entry.timer);
    if (!reply.ok) {
      entry.reject(new HostClientError(path, reply.error.code, reply.error.message));
      return;
    }
    const { id: _id, ok: _ok, ...payload } = reply;
    entry.resolve(payload);
  };

  socket.setEncoding("utf8");
  socket.on("data", (chunk: string) => {
    buffer += chunk;
    for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      try {
        settle(JSON.parse(line) as HostReply);
      } catch {
        socket.destroy();
      }
    }
  });
  socket.on("error", () => socket.destroy());
  socket.on("close", () => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new HostClientError(path, "closed", `The host daemon closed ${path}`));
    }
    pending.clear();
  });

  const call = <Op extends HostOperation>(op: Op, fields: Record<string, unknown>, wait: boolean) =>
    new Promise<HostReplies[Op]>((resolve, reject) => {
      if (socket.destroyed) {
        reject(new HostClientError(path, "closed", `The connection to ${path} is closed`));
        return;
      }
      const id = nextId++;
      const timer = wait
        ? undefined
        : setTimeout(() => {
            pending.delete(id);
            reject(new HostClientError(path, "timeout", `The host daemon did not answer ${op} within ${timeoutMs} ms`));
          }, timeoutMs);
      pending.set(id, { reject, resolve: (payload) => resolve(payload as HostReplies[Op]), timer });
      socket.write(encodeLine({ ...fields, id, op }));
    });

  return {
    close: () => socket.end(),
    lease: async (request) => (await call("lease", request, true)).lease,
    netStatus: async () => (await call("net.status", {}, false)).net,
    offer: async (pools) => (await call("offer", { pools }, false)).offers,
    release: (slot) => call("release", { slot }, false),
    report: (slots) => call("report", { slots }, false),
    status: async () => (await call("status", {}, false)).status,
  };
}

function open(path: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(path);
    socket.once("connect", () => {
      socket.off("error", reject);
      resolve(socket);
    });
    socket.once("error", (error) =>
      reject(new HostClientError(path, "unreachable", `Cannot reach the host daemon on ${path} (${error.message})`)),
    );
  });
}
