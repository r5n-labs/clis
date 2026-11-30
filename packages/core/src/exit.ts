export const SUCCESS_EXIT_CODE = 0;
export const FAILURE_EXIT_CODE = 1;
export const USAGE_EXIT_CODE = 2;

const EXIT_TAG = "Exit";
const USAGE_ERROR_TAG = "UsageError";

export type ExitOptions = { tag?: string; cause?: unknown };

export class Exit extends Error {
  readonly _tag: string;

  constructor(
    message: string,
    public hint?: string,
    public exitCode = FAILURE_EXIT_CODE,
    options: ExitOptions = {},
  ) {
    super(message, "cause" in options ? { cause: options.cause } : undefined);
    this._tag = options.tag ?? EXIT_TAG;
  }
}

export class UsageError extends Exit {
  constructor(message: string, hint?: string, options: ExitOptions = {}) {
    super(message, hint, USAGE_EXIT_CODE, { ...options, tag: options.tag ?? USAGE_ERROR_TAG });
  }
}
