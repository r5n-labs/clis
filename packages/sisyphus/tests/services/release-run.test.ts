import { describe, expect, test } from "bun:test";
import { Exit } from "@r5n/cli-core";
import { runInContext } from "../../src/services/release/run";

const CUSTOM_EXIT_CODE = 3;

describe("runInContext", () => {
  test("keeps an Exit's hint, exit code, tag and cause while adding the operation", async () => {
    const original = new Exit(
      "Packed artifact identity mismatch",
      "Check out abc before publishing",
      CUSTOM_EXIT_CODE,
      { tag: "ArtifactMismatch" },
    );

    const error = await runInContext(
      () => Promise.reject(original),
      "Failed to prepare npm artifact for @fixture/foo",
    ).catch((cause: unknown) => cause);

    if (!(error instanceof Exit)) throw new Error("Expected the Exit to survive the context wrapper");
    expect(error.message).toBe("Failed to prepare npm artifact for @fixture/foo: Packed artifact identity mismatch");
    expect(error.hint).toBe("Check out abc before publishing");
    expect(error.exitCode).toBe(CUSTOM_EXIT_CODE);
    expect(error._tag).toBe("ArtifactMismatch");
    expect(error.cause).toBe(original);
  });

  test("chains other failures as the cause", async () => {
    const original = Object.assign(new Error("Failed with exit code 128"), { stderr: Buffer.from("fatal: bad ref\n") });

    const error = await runInContext(() => Promise.reject(original), "Failed to resolve release commit").catch(
      (cause: unknown) => cause,
    );

    if (!(error instanceof Error)) throw new Error("Expected an Error");
    expect(error).not.toBeInstanceOf(Exit);
    expect(error.message).toBe("Failed to resolve release commit: fatal: bad ref");
    expect(error.cause).toBe(original);
  });
});
