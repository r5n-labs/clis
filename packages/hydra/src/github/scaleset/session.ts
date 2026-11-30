import { serviceUrlProblem } from "./admin";
import { guardId, guardIndex, guardName } from "./guards";
import { decodeBody, expectStatus, requestFailure, ScaleSetApiError, type ServiceRequest } from "./http";
import { acquiredJobsSchema, parseScaleSetMessage, sessionSchema } from "./schemas";
import { SCALE_SET_ENDPOINT, type ServiceCaller } from "./service";
import type { ScaleSetMessage, ScaleSetSessionInfo, ScaleSetStatistics } from "./types";

export type ScaleSetSession = {
  acquireJobs(requestIds: readonly number[], signal?: AbortSignal): Promise<number[]>;
  close(): Promise<void>;
  deleteMessage(messageId: number): Promise<void>;
  getMessage(lastMessageId: number, maxCapacity: number, signal?: AbortSignal): Promise<ScaleSetMessage | undefined>;
  info(): ScaleSetSessionInfo;
  refresh(): Promise<void>;
  statistics(): ScaleSetStatistics;
};

type SessionState = {
  id: string;
  ownerName: string;
  queueToken: string;
  queueUrl: URL;
  statistics: ScaleSetStatistics;
};

export const MAX_CAPACITY = 2 ** 31 - 1;
export const CAPACITY_HEADER = "X-ScaleSetMaxCapacity";

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;
const HTTP_NO_CONTENT = 204;
const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;
const POLL_ACCEPT = "application/json; api-version=6.0-preview";

export async function openScaleSetSession(
  service: ServiceCaller,
  scaleSetId: number,
  ownerName: string,
  signal?: AbortSignal,
): Promise<ScaleSetSession> {
  guardId(scaleSetId, "The scale set id");
  guardName(ownerName, "The session owner name");
  const sessionsPath = `${SCALE_SET_ENDPOINT}/${scaleSetId}/sessions`;
  const label = `the message session of scale set ${scaleSetId}`;
  let state = await establish("POST", sessionsPath, `Open ${label}`, { ownerName }, undefined, signal);
  let refreshing: Promise<void> | undefined;

  async function establish(
    method: "PATCH" | "POST",
    path: string,
    operation: string,
    body: unknown,
    previous: ScaleSetStatistics | undefined,
    abort?: AbortSignal,
  ): Promise<SessionState> {
    const { request, response } = await service.call({
      body,
      expect: [HTTP_OK],
      method,
      operation,
      path,
      signal: abort,
    });
    const session = decodeBody(request, response, sessionSchema);
    const guarded: ServiceRequest = { ...request, secrets: [...request.secrets, session.messageQueueAccessToken] };
    const problem = serviceUrlProblem(session.messageQueueUrl, service.admin.apiUrl);
    const statistics = session.statistics ?? previous;
    if (problem || !statistics) {
      await removeSession(session.sessionId).catch(() => undefined);
      throw problem
        ? requestFailure(guarded, response.status, "refused-url", `refused the message queue URL: ${problem}`)
        : requestFailure(guarded, response.status, "response", "the session carries no statistics");
    }
    return {
      id: session.sessionId,
      ownerName: session.ownerName || ownerName,
      queueToken: session.messageQueueAccessToken,
      queueUrl: new URL(session.messageQueueUrl),
      statistics,
    };
  }

  async function removeSession(id: string): Promise<void> {
    await service.call({
      expect: [HTTP_NO_CONTENT, HTTP_NOT_FOUND],
      method: "DELETE",
      operation: `Close ${label}`,
      path: `${sessionsPath}/${encodeURIComponent(id)}`,
    });
  }

  async function refreshFrom(expiredToken: string): Promise<void> {
    if (state.queueToken !== expiredToken) return;
    refreshing ??= establish(
      "PATCH",
      `${sessionsPath}/${encodeURIComponent(state.id)}`,
      `Refresh ${label}`,
      undefined,
      state.statistics,
    )
      .then((next) => {
        state = next;
      })
      .finally(() => {
        refreshing = undefined;
      });
    await refreshing;
  }

  async function withQueueToken<T>(run: (token: string) => Promise<T>): Promise<T> {
    const token = state.queueToken;
    try {
      return await run(token);
    } catch (error) {
      if (!(error instanceof ScaleSetApiError) || error.status !== HTTP_UNAUTHORIZED) throw error;
      await refreshFrom(token);
      return run(state.queueToken);
    }
  }

  function queueRequest(
    method: "DELETE" | "GET",
    url: URL,
    token: string,
    operation: string,
    extra: Partial<ServiceRequest>,
  ): ServiceRequest {
    return {
      headers: { Authorization: `Bearer ${token}` },
      idempotent: true,
      method,
      operation,
      secrets: [token],
      url,
      ...extra,
    };
  }

  return {
    async acquireJobs(requestIds: readonly number[], abort?: AbortSignal): Promise<number[]> {
      for (const requestId of requestIds) guardIndex(requestId, "A runner request id");
      if (requestIds.length === 0) return [];
      return withQueueToken(async (token) => {
        const { request, response } = await service.call({
          bearer: token,
          body: requestIds,
          expect: [HTTP_OK],
          idempotent: true,
          method: "POST",
          operation: `Acquire ${requestIds.length} job(s) for scale set ${scaleSetId}`,
          path: `${SCALE_SET_ENDPOINT}/${scaleSetId}/acquirejobs`,
          signal: abort,
        });
        return decodeBody(request, response, acquiredJobsSchema);
      });
    },

    async close(): Promise<void> {
      await removeSession(state.id);
    },

    async deleteMessage(messageId: number): Promise<void> {
      guardIndex(messageId, "The message id");
      await withQueueToken(async (token) => {
        const url = new URL(state.queueUrl);
        url.pathname = `${url.pathname}/${messageId}`;
        const request = queueRequest("DELETE", url, token, `Acknowledge message ${messageId} of ${label}`, {});
        const response = await service.http.send(request);
        expectStatus(request, response, [HTTP_NO_CONTENT]);
      });
    },

    async getMessage(lastMessageId: number, maxCapacity: number, abort?: AbortSignal) {
      guardIndex(lastMessageId, "The last message id");
      if (!Number.isSafeInteger(maxCapacity) || maxCapacity < 0 || maxCapacity > MAX_CAPACITY) {
        throw new RangeError(`The advertised capacity must be an integer from 0 to ${MAX_CAPACITY}`);
      }
      return withQueueToken(async (token) => {
        const url = new URL(state.queueUrl);
        if (lastMessageId > 0) url.searchParams.set("lastMessageId", String(lastMessageId));
        const request = queueRequest("GET", url, token, `Poll ${label}`, {
          headers: { Accept: POLL_ACCEPT, Authorization: `Bearer ${token}`, [CAPACITY_HEADER]: String(maxCapacity) },
          signal: abort,
          timeoutMs: service.http.pollTimeoutMs,
        });
        const response = await service.http.send(request);
        if (response.status === HTTP_ACCEPTED) return undefined;
        expectStatus(request, response, [HTTP_OK]);
        const parsed = decodeBody(request, response, parseScaleSetMessage);
        if (parsed.kind === "unsupported") {
          throw requestFailure(
            request,
            response.status,
            "unsupported-message",
            `unsupported message type ${JSON.stringify(parsed.messageType)}`,
          );
        }
        return parsed.message;
      });
    },

    info(): ScaleSetSessionInfo {
      return { id: state.id, ownerName: state.ownerName, scaleSetId, statistics: state.statistics };
    },

    async refresh(): Promise<void> {
      await refreshFrom(state.queueToken);
    },

    statistics(): ScaleSetStatistics {
      return state.statistics;
    },
  };
}
