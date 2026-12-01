import { type HostClient, HostClientError } from "../host/client";
import type { Lease, LeaseRequest } from "../host/leases";
import type { OfferRequest, PoolOffer } from "../host/offers";
import type { HostStatus, ReleaseReply, ReportReply } from "../host/protocol";

export type HostLinkOptions = {
  connect(): Promise<HostClient>;
  reported?(reply: ReportReply): void;
  slots(): readonly LeaseRequest[];
};

export type HostLink = {
  close(): void;
  connected(): boolean;
  lease(request: LeaseRequest): Promise<Lease>;
  offer(pools: readonly OfferRequest[]): Promise<PoolOffer[]>;
  release(slot: string): Promise<ReleaseReply>;
  status(): Promise<HostStatus>;
};

const LOST: ReadonlySet<string> = new Set(["closed", "timeout", "unreachable"]);

export function createHostLink(options: HostLinkOptions): HostLink {
  let current: Promise<HostClient> | undefined;
  let live: HostClient | undefined;
  let closed = false;

  const open = async (): Promise<HostClient> => {
    const client = await options.connect();
    try {
      options.reported?.(await client.report(options.slots()));
    } catch (error) {
      client.close();
      throw error;
    }
    live = client;
    return client;
  };

  const client = (): Promise<HostClient> => {
    if (closed) return Promise.reject(new HostClientError("", "closed", "The fleet closed its host daemon link"));
    current ??= open().catch((error: unknown) => {
      current = undefined;
      throw error;
    });
    return current;
  };

  const call = async <T>(run: (host: HostClient) => Promise<T>): Promise<T> => {
    const host = await client();
    try {
      return await run(host);
    } catch (error) {
      if (error instanceof HostClientError && LOST.has(error.code) && live === host) {
        live = undefined;
        current = undefined;
        host.close();
      }
      throw error;
    }
  };

  return {
    close(): void {
      closed = true;
      live?.close();
      live = undefined;
      current = undefined;
    },
    connected: () => live !== undefined,
    lease: (request) => call((host) => host.lease(request)),
    offer: (pools) => call((host) => host.offer(pools)),
    release: (slot) => call((host) => host.release(slot)),
    status: () => call((host) => host.status()),
  };
}
