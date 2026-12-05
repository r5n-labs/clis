export function failureOf<E extends Error>(kind: abstract new (...args: never[]) => E) {
  return async (promise: Promise<unknown>): Promise<E> => {
    const error = await promise.then(
      () => undefined,
      (cause: unknown) => cause,
    );
    if (!(error instanceof kind)) throw new Error(`Expected a ${kind.name}, got ${String(error)}`);
    return error;
  };
}
