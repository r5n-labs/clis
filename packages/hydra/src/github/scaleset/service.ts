import type { HttpMethod } from "../client";
import type { ScaleSetAdmin } from "./admin";
import { responseError, type ServiceHttp, type ServiceRequest, type ServiceResponse } from "./http";

export type ServiceCall = {
  bearer?: string;
  body?: unknown;
  expect: readonly number[];
  idempotent?: boolean;
  method: HttpMethod;
  operation: string;
  path: string;
  query?: Record<string, string>;
  signal?: AbortSignal;
};

export type ServiceAnswer = { request: ServiceRequest; response: ServiceResponse };

export type ServiceCaller = {
  call(call: ServiceCall): Promise<ServiceAnswer>;
  readonly admin: ScaleSetAdmin;
  readonly http: ServiceHttp;
};

export const SCALE_SET_ENDPOINT = "_apis/runtime/runnerscalesets";
export const RUNNER_GROUP_ENDPOINT = "_apis/runtime/runnergroups/";
export const RUNNER_ENDPOINT = "_apis/distributedtask/pools/0/agents";

const API_VERSION = "6.0-preview";
const HTTP_UNAUTHORIZED = 401;
const IDEMPOTENT_METHODS: ReadonlySet<HttpMethod> = new Set(["DELETE", "GET", "PUT"]);
const TRAILING_SLASHES = /\/+$/;
const LEADING_SLASHES = /^\/+/;

export function serviceEndpoint(base: URL, path: string, query: Record<string, string> = {}): URL {
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(TRAILING_SLASHES, "")}/${path.replace(LEADING_SLASHES, "")}`;
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  if (!url.searchParams.has("api-version")) url.searchParams.set("api-version", API_VERSION);
  return url;
}

export function createServiceCaller(admin: ScaleSetAdmin, http: ServiceHttp): ServiceCaller {
  return {
    admin,
    async call({ bearer, body, expect, idempotent, method, operation, path, query, signal }) {
      const connection = await admin.connection(signal);
      const token = bearer ?? connection.token;
      const request: ServiceRequest = {
        body,
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        idempotent: idempotent ?? IDEMPOTENT_METHODS.has(method),
        method,
        operation,
        secrets: [connection.token, token],
        signal,
        url: serviceEndpoint(connection.serviceUrl, path, query),
      };
      const response = await http.send(request);
      if (expect.includes(response.status)) return { request, response };
      if (response.status === HTTP_UNAUTHORIZED && bearer === undefined) admin.invalidate(connection.token);
      throw responseError(request, response);
    },
    http,
  };
}
