import { describeGitHubTarget, type GitHubTarget, parseGitHubUrl } from "../../providers/github-url";
import { DEFAULT_API_URL, type GitHubClient } from "../client";
import {
  decodeBody,
  expectStatus,
  requestFailure,
  ScaleSetApiError,
  type ServiceHttp,
  type ServiceRequest,
} from "./http";
import { adminConnectionSchema, registrationTokenSchema } from "./schemas";

export type AdminConnection = { expiresAt: number; serviceUrl: URL; token: string };

export type ScaleSetAdmin = {
  connection(signal?: AbortSignal): Promise<AdminConnection>;
  invalidate(token: string): void;
  readonly apiUrl: string;
  readonly target: GitHubTarget;
};

export type ScaleSetAdminOptions = {
  apiUrl: string;
  github: GitHubClient;
  http: ServiceHttp;
  now?: () => number;
  url: string;
};

const REFRESH_MARGIN_MS = 60 * 1_000;
const MS_PER_SECOND = 1_000;
const HTTP_SUCCESS_MIN = 200;
const HTTP_SUCCESS_MAX = 299;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const SERVICE_HOST_SUFFIX = ".actions.githubusercontent.com";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]"]);
const TRAILING_SLASHES = /\/+$/;
const SUCCESS_STATUSES = Array.from(
  { length: HTTP_SUCCESS_MAX - HTTP_SUCCESS_MIN + 1 },
  (_, offset) => HTTP_SUCCESS_MIN + offset,
);

export function registrationTokenPath(target: GitHubTarget): string {
  return target.kind === "repo"
    ? `/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/actions/runners/registration-token`
    : `/orgs/${encodeURIComponent(target.org)}/actions/runners/registration-token`;
}

export function serviceUrlProblem(value: string, apiUrl: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "it is not a URL";
  }
  if (url.username || url.password) return "it carries credentials";

  const api = new URL(apiUrl);
  if (api.origin === DEFAULT_API_URL) {
    if (url.protocol !== "https:") return "it is not https";
    return url.hostname.endsWith(SERVICE_HOST_SUFFIX) ? undefined : `its host is not under *${SERVICE_HOST_SUFFIX}`;
  }

  if (url.hostname !== api.hostname) return `its host is not ${api.hostname}, the configured API host`;
  const secure = url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname));
  return secure ? undefined : "it is not https";
}

export function jwtExpiry(token: string): number | undefined {
  const payload = token.split(".")[1];
  if (!payload) return undefined;
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const exp = (claims as { exp?: unknown } | null)?.exp;
    return typeof exp === "number" && Number.isFinite(exp) ? exp * MS_PER_SECOND : undefined;
  } catch {
    return undefined;
  }
}

export function createScaleSetAdmin({
  apiUrl,
  github,
  http,
  now = Date.now,
  url,
}: ScaleSetAdminOptions): ScaleSetAdmin {
  const target = parseGitHubUrl(url);
  const configUrl = url.replace(TRAILING_SLASHES, "");
  const apiRoot = new URL(`${apiUrl.replace(TRAILING_SLASHES, "")}/`);
  const scope = describeGitHubTarget(target);
  let cached: AdminConnection | undefined;
  let pending: Promise<AdminConnection> | undefined;

  async function exchange(signal: AbortSignal | undefined): Promise<AdminConnection> {
    const registration = await github.request({
      idempotent: true,
      method: "POST",
      operation: `Create a runner registration token for ${scope}`,
      path: registrationTokenPath(target),
      schema: registrationTokenSchema,
    });

    const request: ServiceRequest = {
      body: { runner_event: "register", url: configUrl },
      headers: { Accept: "application/json", Authorization: `RemoteAuth ${registration.token}` },
      idempotent: true,
      method: "POST",
      operation: `Exchange the registration token of ${scope} for an Actions service connection`,
      retryStatuses: [HTTP_UNAUTHORIZED, HTTP_FORBIDDEN],
      secrets: [registration.token],
      signal,
      url: new URL("actions/runner-registration", apiRoot),
    };
    const response = await http.send(request);
    expectStatus(request, response, SUCCESS_STATUSES);
    const connection = decodeBody(request, response, adminConnectionSchema);
    const guarded: ServiceRequest = { ...request, secrets: [registration.token, connection.token] };

    const problem = serviceUrlProblem(connection.url, apiUrl);
    if (problem) {
      throw requestFailure(guarded, response.status, "refused-url", `refused the Actions service URL: ${problem}`);
    }
    const expiresAt = jwtExpiry(connection.token);
    if (expiresAt === undefined) {
      throw requestFailure(guarded, response.status, "response", "the admin token carries no expiry");
    }
    return { expiresAt, serviceUrl: new URL(connection.url), token: connection.token };
  }

  return {
    apiUrl,
    async connection(signal?: AbortSignal): Promise<AdminConnection> {
      for (;;) {
        if (cached && cached.expiresAt - REFRESH_MARGIN_MS > now()) return cached;
        pending ??= exchange(signal).finally(() => {
          pending = undefined;
        });
        try {
          cached = await pending;
          return cached;
        } catch (error) {
          if (signal?.aborted || !(error instanceof ScaleSetApiError) || error.failure !== "aborted") throw error;
        }
      }
    },
    invalidate(token: string): void {
      if (cached?.token === token) cached = undefined;
    },
    target,
  };
}
