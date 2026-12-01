export const DEFAULT_RETRIES = 3;
export const MAX_RETRIES = 10;
const INITIAL_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;
const BACKOFF_FACTOR = 2;
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504, 520, 529]);
const CREDENTIAL_STATUSES = new Set([401, 403]);
const MILLISECONDS_PER_SECOND = 1000;
export const MAX_RETRY_AFTER_MS = 300_000;
const SAVED_WORK = "Completed evaluations are saved. No invalid answers were marked as checked.";

export type RetryNotice = { reason: string; retry: number; retries: number; delayMs: number };

export type FailureDetails = { status?: number; cause?: unknown };

export class RequestFailure extends Error {
  readonly status?: number;

  constructor(
    message: string,
    readonly retryable: boolean,
    readonly retryAfterMs = 0,
    details: FailureDetails = {},
  ) {
    super(message, { cause: details.cause });
    this.status = details.status;
  }
}

export function httpFailure(response: Response, now: number, provider: string): RequestFailure {
  const header = response.headers.get("retry-after");
  const seconds = header?.trim() ? Number(header) : Number.NaN;
  const delay = Number.isFinite(seconds) ? seconds * MILLISECONDS_PER_SECOND : Date.parse(header ?? "") - now;
  const retryAfterMs = Number.isFinite(delay) ? Math.max(0, delay) : 0;
  const status = response.status;
  if (retryAfterMs > MAX_RETRY_AFTER_MS)
    return new RequestFailure(
      `${provider} HTTP ${status} asked to retry after ${Math.ceil(retryAfterMs / MILLISECONDS_PER_SECOND)}s`,
      false,
      retryAfterMs,
      { status },
    );
  return new RequestFailure(`${provider} HTTP ${status}`, RETRYABLE_STATUSES.has(status), retryAfterMs, { status });
}

export function failureHint(failure: RequestFailure, credentials: string): string {
  if (failure.status !== undefined && CREDENTIAL_STATUSES.has(failure.status))
    return `Check ${credentials}; rerunning with the same credentials cannot succeed. ${SAVED_WORK}`;
  if (failure.retryAfterMs > MAX_RETRY_AFTER_MS)
    return `The provider asked to wait ${Math.ceil(failure.retryAfterMs / MILLISECONDS_PER_SECOND)}s before retrying. ${SAVED_WORK} Rerun after that wait to resume.`;
  return `${SAVED_WORK} Rerun to resume.`;
}

export function retryDelay(attempt: number, failure: RequestFailure): number {
  return Math.max(failure.retryAfterMs, Math.min(MAX_DELAY_MS, INITIAL_DELAY_MS * BACKOFF_FACTOR ** attempt));
}
