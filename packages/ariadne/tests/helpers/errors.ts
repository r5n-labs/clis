import { Exit } from "@r5n/cli-core";

export function exitFrom(run: () => unknown): Exit {
  try {
    run();
  } catch (error) {
    if (error instanceof Exit) return error;
    throw error;
  }
  throw new Error("Expected an Exit, but nothing was thrown");
}
