import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";
import { haltIfInterrupted, haltIfSignalled } from "../../src/services/interrupts";

const FIXTURE = join(import.meta.dir, "..", "helpers", "interrupt-fixture.ts");
const SIGINT_EXIT = 130;
const SIGTERM_EXIT = 143;
const SIGNAL_DELAY_SECONDS = 0.1;
const EXECUTABLE_MODE = 0o755;

const scratch = { directory: "" };

beforeEach(() => {
  scratch.directory = mkdtempSync(join(tmpdir(), "ari-interrupts-"));
});

afterEach(() => {
  rmSync(scratch.directory, { force: true, recursive: true });
});

async function fixture(
  mode: "halt" | "control" | "git",
  env: Record<string, string> = {},
): Promise<{ exitCode: number; ranOn: boolean }> {
  const marker = join(scratch.directory, `${mode}.marker`);
  const result = await runProcess([process.execPath, FIXTURE, marker, mode], {
    env: { ...(process.env as Record<string, string>), ...env },
  });
  return { exitCode: result.exitCode, ranOn: existsSync(marker) };
}

function gitThatExitsBeforeTheSignal(): Record<string, string> {
  const bin = join(scratch.directory, "bin");
  mkdirSync(bin);
  const script = [
    "#!/bin/sh",
    "parent=$PPID",
    `(sleep ${SIGNAL_DELAY_SECONDS}; kill -INT "$parent") >/dev/null 2>&1 &`,
    `exit ${SIGINT_EXIT}`,
  ];
  writeFileSync(join(bin, "git"), `${script.join("\n")}\n`);
  chmodSync(join(bin, "git"), EXECUTABLE_MODE);
  return { PATH: `${bin}:${process.env.PATH ?? ""}` };
}

describe("haltIfInterrupted", () => {
  test("returns at once while no signal was handled", async () => {
    await expect(haltIfInterrupted()).resolves.toBeUndefined();
  });

  test("waits for the interrupt handler's exit once a signal was handled", async () => {
    expect(await fixture("halt")).toEqual({ exitCode: SIGTERM_EXIT, ranOn: false });
  });

  test("without it, code after the signal runs on while an asynchronous clean-up settles", async () => {
    expect(await fixture("control")).toEqual({ exitCode: SIGTERM_EXIT, ranOn: true });
  });
});

describe("haltIfSignalled", () => {
  test("returns at once for an exit code that no handled signal gives", async () => {
    await expect(haltIfSignalled(1)).resolves.toBeUndefined();
    await expect(haltIfSignalled(null)).resolves.toBeUndefined();
  });

  test("a run-queue git call whose child exits as SIGINT before ari handles that signal waits for the handler's exit", async () => {
    expect(await fixture("git", gitThatExitsBeforeTheSignal())).toEqual({ exitCode: SIGINT_EXIT, ranOn: false });
  });
});
