import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { DEFAULT_CONFIG } from "../../src/domain/config";
import { type AgentInvocation, runAgentProcess } from "../../src/services/agent-process";
import { TRUST_ENVIRONMENT_VARIABLE } from "../../src/services/trust/status";

const OVERSIZED_PROMPT_BYTES = 4 * 1024 * 1024;
const MISSING_PROGRAM = "ari-test-agent-that-does-not-exist";

let root: string;
let trusted: string | undefined;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ari-agent-process-"));
  trusted = process.env[TRUST_ENVIRONMENT_VARIABLE];
  process.env[TRUST_ENVIRONMENT_VARIABLE] = "1";
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
  if (trusted === undefined) delete process.env[TRUST_ENVIRONMENT_VARIABLE];
  else process.env[TRUST_ENVIRONMENT_VARIABLE] = trusted;
});

function invocation(program: string): AgentInvocation {
  return { config: { command: [program, "{prompt}"] }, model: null, name: "big", role: "task" };
}

async function startFailure(program: string, prompt: string): Promise<Exit> {
  const failure = await runAgentProcess(invocation(program), prompt, {
    cwd: root,
    stdout: "capture",
    trust: { config: DEFAULT_CONFIG, root },
  }).then(
    () => null,
    (error: unknown) => error,
  );
  if (!(failure instanceof Exit)) throw new Error(`Expected an Exit, got ${String(failure)}`);
  return failure;
}

describe("an agent that cannot start", () => {
  test("says the prompt was too large when it does not fit in the argument list", async () => {
    const failure = await startFailure("/bin/echo", "x".repeat(OVERSIZED_PROMPT_BYTES));

    expect(failure._tag).toBe("PromptTooLarge");
    expect(failure.message).toBe('The prompt for agent "big" is too large to pass as an argument');
    expect(failure.hint).toContain("knowledge.maxBytes");
  });

  test("still points at the agent's command when its program is missing", async () => {
    const failure = await startFailure(MISSING_PROGRAM, "a prompt");

    expect(failure._tag).toBe("AgentStartFailed");
    expect(failure.hint).toContain("agents.big.command");
  });
});
