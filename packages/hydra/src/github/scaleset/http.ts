import type { HttpMethod } from "../client";
import { exceptionSchema } from "./schemas";

export type ScaleSetFailure =
  | "aborted"
  | "bad-request"
  | "conflict"
  | "forbidden"
  | "job-still-running"
  | "network"
  | "not-found"
  | "rate-limited"
  | "redirect"
  | "refused-url"
  | "response"
  | "runner-exists"
  | "runner-not-found"
  | "server"
  | "timeout"
  | "unauthorized"
  | "unexpected-status"
  | "unsupported-message";

export type ServiceHttpOptions = {
  maxRetries?: number;
  pollTimeoutMs?: number;
  requestTimeoutMs?: number;
  retryBaseMs?: number;
  retryMaxMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

export type ServiceRequest = {
  body?: unknown;
  headers: Record<string, string>;
  idempotent: boolean;
  method: HttpMethod;
  operation: string;
  retryStatuses?: readonly number[];
  secrets: readonly string[];
  signal?: AbortSignal;
  timeoutMs?: number;
  url: URL;
};

export type ServiceResponse = { headers: Headers; status: number; text: string };

export type ServiceHttp = { pollTimeoutMs: number; send(request: ServiceRequest): Promise<ServiceResponse> };

type Attempt =
  | { kind: "failed"; detail: string; failure: "network" | "timeout" }
  | { kind: "answered"; response: ServiceResponse };

export const USER_AGENT = "r5n-hydra";
export const REDACTED = "[redacted]";

const DEFAULT_MAX_RETRIES = 4;
const DEFAULT_POLL_TIMEOUT_MS = 2 * 60 * 1_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 60 * 1_000;
const DEFAULT_RETRY_BASE_MS = 1_000;
const DEFAULT_RETRY_MAX_MS = 30 * 1_000;
const MAX_RATE_LIMIT_WAIT_MS = 60 * 1_000;
const MS_PER_SECOND = 1_000;
const JITTER_SHARE = 0.5;
const MAX_DETAIL_LENGTH = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVER_ERROR = 500;
const HTTP_NOT_IMPLEMENTED = 501;
const HTTP_SERVICE_UNAVAILABLE = 503;
const HTTP_REDIRECT_MIN = 300;
const HTTP_REDIRECT_MAX = 399;
const BYTE_ORDER_MARK = "﻿";
const SECRET_PATTERNS = [
  /\bgh[opsur]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_\w{20,}\b/g,
  /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g,
  /\b(RemoteAuth|Bearer)\s+\S+/gi,
  /[A-Za-z0-9+/_-]{64,}={0,2}/g,
];
const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}]+/gu;
const WHITESPACE = /\s+/g;
const EXCEPTION_FAILURES: ReadonlyArray<[string, ScaleSetFailure]> = [
  ["AgentExistsException", "runner-exists"],
  ["AgentNotFoundException", "runner-not-found"],
  ["JobStillRunningException", "job-still-running"],
];

export class ScaleSetApiError extends Error {
  readonly _tag = "ScaleSetApiError";

  constructor(
    readonly operation: string,
    readonly method: HttpMethod,
    readonly path: string,
    readonly status: number | undefined,
    readonly failure: ScaleSetFailure,
    detail: string,
  ) {
    const outcome = status === undefined ? "got no response" : `returned ${status}`;
    super(`${operation} failed: ${method} ${path} ${outcome}${detail ? ` (${detail})` : ""}`);
    this.name = "ScaleSetApiError";
  }
}

export function createServiceHttp(options: ServiceHttpOptions = {}): ServiceHttp {
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const retryBaseMs = options.retryBaseMs ?? DEFAULT_RETRY_BASE_MS;
  const retryMaxMs = options.retryMaxMs ?? DEFAULT_RETRY_MAX_MS;
  const sleep = options.sleep ?? abortableSleep;

  function backoff(attempt: number): number {
    const wait = Math.min(retryBaseMs * 2 ** attempt, retryMaxMs);
    return Math.min(wait + Math.random() * wait * JITTER_SHARE, retryMaxMs);
  }

  function retryWait(request: ServiceRequest, attempt: Attempt, index: number): number | undefined {
    if (index >= maxRetries) return undefined;
    if (attempt.kind === "failed") return request.idempotent ? backoff(index) : undefined;

    const { status } = attempt.response;
    if (status === HTTP_TOO_MANY_REQUESTS || (status === HTTP_SERVICE_UNAVAILABLE && request.idempotent)) {
      const wait = retryAfter(attempt.response.headers) ?? backoff(index);
      return wait <= MAX_RATE_LIMIT_WAIT_MS ? wait : undefined;
    }
    if (request.retryStatuses?.includes(status)) return backoff(index);
    if (status >= HTTP_SERVER_ERROR && status !== HTTP_NOT_IMPLEMENTED && request.idempotent) return backoff(index);
    return undefined;
  }

  async function attemptOnce(request: ServiceRequest): Promise<Attempt> {
    const timeoutMs = request.timeoutMs ?? requestTimeoutMs;
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
    try {
      const response = await fetch(request.url, {
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
        headers: {
          ...request.headers,
          "User-Agent": USER_AGENT,
          ...(request.body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        method: request.method,
        redirect: "manual",
        signal,
      });
      const text = await response.text();
      return {
        kind: "answered",
        response: { headers: response.headers, status: response.status, text: stripByteOrderMark(text) },
      };
    } catch (error) {
      if (request.signal?.aborted) throw requestFailure(request, undefined, "aborted", "stopped by the caller");
      if (timeout.aborted) {
        return { detail: `timed out after ${timeoutMs / MS_PER_SECOND} s`, failure: "timeout", kind: "failed" };
      }
      return { detail: error instanceof Error ? error.message : String(error), failure: "network", kind: "failed" };
    }
  }

  return {
    pollTimeoutMs: options.pollTimeoutMs ?? DEFAULT_POLL_TIMEOUT_MS,
    async send(request: ServiceRequest): Promise<ServiceResponse> {
      for (let index = 0; ; index++) {
        if (request.signal?.aborted) throw requestFailure(request, undefined, "aborted", "stopped by the caller");
        const attempt = await attemptOnce(request);
        const wait = retryWait(request, attempt, index);
        if (wait === undefined) {
          if (attempt.kind === "failed") throw requestFailure(request, undefined, attempt.failure, attempt.detail);
          if (isRedirect(attempt.response.status)) {
            throw requestFailure(request, attempt.response.status, "redirect", "refused to follow a redirect");
          }
          return attempt.response;
        }
        try {
          await sleep(wait, request.signal);
        } catch {
          throw requestFailure(request, undefined, "aborted", "stopped by the caller");
        }
      }
    },
  };
}

export function requestFailure(
  request: ServiceRequest,
  status: number | undefined,
  kind: ScaleSetFailure,
  detail: string,
): ScaleSetApiError {
  return new ScaleSetApiError(
    request.operation,
    request.method,
    request.url.pathname,
    status,
    kind,
    redact(detail, request.secrets),
  );
}

export function responseError(request: ServiceRequest, response: ServiceResponse): ScaleSetApiError {
  const { exception, message } = errorBody(response);
  const mapped = EXCEPTION_FAILURES.find(([name]) => exception.includes(name))?.[1];
  const limited = response.status === HTTP_TOO_MANY_REQUESTS;
  const wait = limited ? retryAfter(response.headers) : undefined;
  const detail = [
    limited ? `rate limited${wait === undefined ? "" : `; retry in ${wait / MS_PER_SECOND} s`}` : "",
    message,
  ]
    .filter(Boolean)
    .join("; ");
  return requestFailure(request, response.status, mapped ?? statusFailure(response.status), detail);
}

export function expectStatus(request: ServiceRequest, response: ServiceResponse, statuses: readonly number[]): void {
  if (!statuses.includes(response.status)) throw responseError(request, response);
}

export function decodeBody<T>(request: ServiceRequest, response: ServiceResponse, schema: (data: unknown) => T): T {
  let data: unknown;
  try {
    data = JSON.parse(response.text);
  } catch {
    throw requestFailure(request, response.status, "response", "the response is not JSON");
  }
  try {
    return schema(data);
  } catch {
    throw requestFailure(request, response.status, "response", "the response has an unexpected shape");
  }
}

export function redact(text: string, secrets: readonly string[]): string {
  const withoutSecrets = secrets.reduce(
    (result, secret) => (secret ? result.replaceAll(secret, REDACTED) : result),
    text,
  );
  return SECRET_PATTERNS.reduce((result, pattern) => result.replace(pattern, REDACTED), withoutSecrets)
    .replace(CONTROL_CHARACTERS, " ")
    .replace(WHITESPACE, " ")
    .trim()
    .slice(0, MAX_DETAIL_LENGTH);
}

function errorBody(response: ServiceResponse): { exception: string; message: string } {
  if (response.text.trim() === "") return { exception: "", message: "" };
  if (response.headers.get("content-type")?.includes("text/plain")) return { exception: "", message: response.text };
  try {
    const body = exceptionSchema(JSON.parse(response.text));
    return { exception: body.typeName, message: body.message };
  } catch {
    return { exception: "", message: "" };
  }
}

function statusFailure(status: number): ScaleSetFailure {
  switch (status) {
    case HTTP_BAD_REQUEST:
      return "bad-request";
    case HTTP_UNAUTHORIZED:
      return "unauthorized";
    case HTTP_FORBIDDEN:
      return "forbidden";
    case HTTP_NOT_FOUND:
      return "not-found";
    case HTTP_CONFLICT:
      return "conflict";
    case HTTP_TOO_MANY_REQUESTS:
      return "rate-limited";
    default:
      return status >= HTTP_SERVER_ERROR ? "server" : "unexpected-status";
  }
}

function isRedirect(status: number): boolean {
  return status >= HTTP_REDIRECT_MIN && status <= HTTP_REDIRECT_MAX;
}

function retryAfter(headers: Headers): number | undefined {
  const value = headers.get("retry-after")?.trim();
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * MS_PER_SECOND);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

function stripByteOrderMark(text: string): string {
  return text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text;
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    const stop = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", stop, { once: true });
  });
}
