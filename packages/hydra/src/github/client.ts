import { attemptAsync, Exit } from "@r5n/cli-core";
import type { Cast } from "banditypes";
import { type EtagCache, isEntityTag } from "./etag-cache";

export type HttpMethod = "DELETE" | "GET" | "PATCH" | "POST" | "PUT";

export type TokenSource = { token(): Promise<string> };

export type GitHubRequest<T> = {
  body?: unknown;
  idempotent?: boolean;
  method?: HttpMethod;
  operation: string;
  path: string;
  schema: Cast<T>;
};

export type GitHubPageRequest<T> = {
  cache?: EtagCache<T>;
  item: Cast<T>;
  key?: string;
  operation: string;
  path: string;
};

export type GitHubClient = {
  paginate<T>(request: GitHubPageRequest<T>): Promise<T[]>;
  request<T>(request: GitHubRequest<T>): Promise<T>;
};

export type GitHubClientOptions = { apiUrl: string; auth: TokenSource };

export const DEFAULT_API_URL = "https://api.github.com";
export const API_URL_ENV = "HYDRA_GITHUB_API_URL";

const API_VERSION = "2022-11-28";
const USER_AGENT = "r5n-hydra";
const MAX_ATTEMPTS = 3;
const BASE_RETRY_DELAY_MS = 500;
const MAX_RATE_LIMIT_WAIT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
const MS_PER_SECOND = 1_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 100;
const MAX_DETAIL_LENGTH = 200;
const HTTP_FORBIDDEN = 403;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_NO_CONTENT = 204;
const HTTP_NOT_MODIFIED = 304;
const HTTP_SERVER_ERROR = 500;
const REDACTED = "[redacted]";
const IDEMPOTENT_METHODS: ReadonlySet<HttpMethod> = new Set(["DELETE", "GET", "PUT"]);
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]"]);
const TOKEN_PATTERNS = [/\bgh[opsur]_[A-Za-z0-9]{20,}\b/g, /\bgithub_pat_\w{20,}\b/g, /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g];
const CONTROL_CHARACTERS = /[\p{Cc}\p{Cf}]+/gu;
const NEXT_LINK = /<([^>]+)>;\s*rel="next"/;
const TRAILING_SLASHES = /\/+$/;
const LEADING_SLASHES = /^\/+/;
const WHITESPACE = /\s+/g;

export class GitHubApiError extends Error {
  readonly _tag = "GitHubApiError";

  constructor(
    readonly operation: string,
    readonly method: HttpMethod,
    readonly path: string,
    readonly status: number | undefined,
    detail: string,
  ) {
    const outcome = status === undefined ? "got no response" : `returned ${status}`;
    super(`${operation} failed: ${method} ${path} ${outcome}${detail ? ` (${detail})` : ""}`);
    this.name = "GitHubApiError";
  }
}

export function resolveApiUrl(env: Record<string, string | undefined>): string {
  const value = env[API_URL_ENV];
  if (!value) return DEFAULT_API_URL;

  const hint = "Use an https URL, or http on 127.0.0.1 or [::1], with no credentials, query or fragment";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Exit(`${API_URL_ENV} is not a URL`, hint);
  }

  const secure = url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname));
  if (!secure || url.username || url.password || url.search || url.hash) {
    throw new Exit(`${API_URL_ENV} is not an API root Hydra may send tokens to`, hint);
  }
  return url.href.replace(TRAILING_SLASHES, "");
}

export function createGitHubClient({ apiUrl, auth }: GitHubClientOptions): GitHubClient {
  const root = new URL(`${apiUrl}/`);

  async function send(
    method: HttpMethod,
    url: URL,
    operation: string,
    body: unknown,
    idempotent: boolean,
    etag?: string,
  ): Promise<Response> {
    const path = displayPath(url);

    for (let attempt = 1; ; attempt++) {
      const token = await auth.token();
      const retry = attempt < MAX_ATTEMPTS;
      let response: Response;
      try {
        response = await fetch(url, {
          body: body === undefined ? undefined : JSON.stringify(body),
          headers: requestHeaders(token, body !== undefined, etag),
          method,
          redirect: "manual",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (error) {
        if (idempotent && retry) {
          await Bun.sleep(backoff(attempt));
          continue;
        }
        throw new GitHubApiError(operation, method, path, undefined, scrub(networkFailure(error), token));
      }

      if (response.ok || (etag !== undefined && response.status === HTTP_NOT_MODIFIED)) return response;

      const wait = rateLimitWait(response);
      if (wait !== undefined && retry && wait <= MAX_RATE_LIMIT_WAIT_MS) {
        await response.body?.cancel();
        await Bun.sleep(wait);
        continue;
      }
      if (wait === undefined && response.status >= HTTP_SERVER_ERROR && idempotent && retry) {
        await response.body?.cancel();
        await Bun.sleep(backoff(attempt));
        continue;
      }

      const detail = [wait === undefined ? "" : rateLimitDetail(response), await errorMessage(response)]
        .filter(Boolean)
        .join("; ");
      throw new GitHubApiError(operation, method, path, response.status, scrub(detail, token));
    }
  }

  async function decode<T>(response: Response, schema: Cast<T>, operation: string, method: HttpMethod, url: URL) {
    const path = displayPath(url);
    let text: string;
    try {
      text = response.status === HTTP_NO_CONTENT ? "" : await response.text();
    } catch (error) {
      throw new GitHubApiError(operation, method, path, response.status, networkFailure(error));
    }
    let data: unknown;
    try {
      data = text === "" ? undefined : JSON.parse(text);
    } catch {
      throw new GitHubApiError(operation, method, path, response.status, "the response is not JSON");
    }
    try {
      return schema(data);
    } catch {
      throw new GitHubApiError(operation, method, path, response.status, "the response has an unexpected shape");
    }
  }

  function displayPath(url: URL): string {
    return url.pathname.slice(root.pathname.length - 1) + url.search;
  }

  function resolve(path: string): URL {
    return new URL(path.replace(LEADING_SLASHES, ""), root);
  }

  function insideRoot(url: URL): boolean {
    return url.origin === root.origin && url.pathname.startsWith(root.pathname);
  }

  return {
    async paginate<T>({ cache, item, key, operation, path }: GitHubPageRequest<T>): Promise<T[]> {
      const items: T[] = [];
      const first = resolve(path);
      if (!first.searchParams.has("per_page")) first.searchParams.set("per_page", String(PAGE_SIZE));
      let next: URL | undefined = first;

      for (let page = 1; next; page++) {
        if (page > MAX_PAGES) {
          throw new GitHubApiError(operation, "GET", path, undefined, `stopped after ${MAX_PAGES} pages`);
        }
        const url: URL = next;
        const cached = cache?.get(url.href);
        const response = await send("GET", url, operation, undefined, true, cached?.etag);
        if (cached && response.status === HTTP_NOT_MODIFIED) {
          await response.body?.cancel();
          items.push(...cached.items);
          next = cached.next === undefined ? undefined : new URL(cached.next);
          continue;
        }
        const link = response.headers.get("link");
        const data = await decode(response, pageSchema(item, key), operation, "GET", url);
        items.push(...data);

        const target = link?.match(NEXT_LINK)?.[1];
        next = target ? new URL(target) : undefined;
        if (next && !insideRoot(next)) {
          throw new GitHubApiError(operation, "GET", path, response.status, "refused a next page outside the API root");
        }
        const etag = response.headers.get("etag");
        if (cache && etag !== null && isEntityTag(etag)) cache.set(url.href, { etag, items: data, next: next?.href });
      }
      return items;
    },

    async request<T>({ body, idempotent, method = "GET", operation, path, schema }: GitHubRequest<T>): Promise<T> {
      const url = resolve(path);
      const response = await send(method, url, operation, body, idempotent ?? IDEMPOTENT_METHODS.has(method));
      return decode(response, schema, operation, method, url);
    },
  };
}

export function lazyGitHubClient(create: () => GitHubClient): GitHubClient {
  let client: GitHubClient | undefined;
  const connected = (): GitHubClient => {
    client ??= create();
    return client;
  };

  return {
    async paginate<T>(request: GitHubPageRequest<T>): Promise<T[]> {
      return connected().paginate(request);
    },
    async request<T>(request: GitHubRequest<T>): Promise<T> {
      return connected().request(request);
    },
  };
}

function pageSchema<T>(item: Cast<T>, key: string | undefined): Cast<T[]> {
  return (data) => {
    const list = key === undefined ? data : (data as Record<string, unknown> | undefined)?.[key];
    if (!Array.isArray(list)) throw new TypeError("not a list");
    return list.map((entry) => item(entry));
  };
}

function requestHeaders(token: string, json: boolean, etag: string | undefined): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "User-Agent": USER_AGENT,
    "X-GitHub-Api-Version": API_VERSION,
    ...(json ? { "Content-Type": "application/json" } : {}),
    ...(etag === undefined ? {} : { "If-None-Match": etag }),
  };
}

function backoff(attempt: number): number {
  return BASE_RETRY_DELAY_MS * 2 ** (attempt - 1);
}

function rateLimitWait(response: Response): number | undefined {
  if (response.status !== HTTP_FORBIDDEN && response.status !== HTTP_TOO_MANY_REQUESTS) return undefined;

  const retryAfter = response.headers.get("retry-after");
  if (retryAfter !== null && retryAfter.trim() !== "" && Number.isFinite(Number(retryAfter))) {
    return Math.max(0, Number(retryAfter) * MS_PER_SECOND);
  }
  if (response.headers.get("x-ratelimit-remaining") === "0") {
    const header = response.headers.get("x-ratelimit-reset")?.trim();
    const reset = header ? Number(header) : Number.NaN;
    return Number.isFinite(reset) ? Math.max(0, reset * MS_PER_SECOND - Date.now()) : Number.POSITIVE_INFINITY;
  }
  return response.status === HTTP_TOO_MANY_REQUESTS ? BASE_RETRY_DELAY_MS : undefined;
}

function rateLimitDetail(response: Response): string {
  const reset = Number(response.headers.get("x-ratelimit-reset"));
  const retryAfter = Number(response.headers.get("retry-after"));
  if (Number.isFinite(retryAfter) && retryAfter > 0) return `rate limited; retry in ${retryAfter} s`;
  if (Number.isFinite(reset) && reset > 0) {
    return `rate limited until ${new Date(reset * MS_PER_SECOND).toISOString()}`;
  }
  return "rate limited";
}

async function errorMessage(response: Response): Promise<string> {
  const data = await attemptAsync(async (): Promise<unknown> => JSON.parse(await response.text()));
  const message = (data as { message?: unknown } | null | undefined)?.message;
  return typeof message === "string" ? message : "";
}

function networkFailure(error: unknown): string {
  if (error instanceof Error && error.name === "TimeoutError") {
    return `timed out after ${REQUEST_TIMEOUT_MS / MS_PER_SECOND} s`;
  }
  return error instanceof Error ? error.message : String(error);
}

function scrub(text: string, token: string): string {
  const withoutToken = token ? text.replaceAll(token, REDACTED) : text;
  return TOKEN_PATTERNS.reduce((result, pattern) => result.replace(pattern, REDACTED), withoutToken)
    .replace(CONTROL_CHARACTERS, " ")
    .replace(WHITESPACE, " ")
    .trim()
    .slice(0, MAX_DETAIL_LENGTH);
}
