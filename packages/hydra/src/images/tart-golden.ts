import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { majorVersion } from "../drivers/host";
import { cloneArgs, deleteArgs, runArgs, stopArgs } from "../drivers/tart/commands";
import { softnetBlockList } from "../drivers/tart/softnet";
import { runsVm } from "../drivers/tart/store";
import { DEFAULT_TART_LIMITS, TART_TOOL, type TartLimits, tartEnvironment, tartTool } from "../drivers/tart/tool";
import type { GuestOs } from "../drivers/types";
import { type GoldenRecord, goldenName, hashGolden, variantFor, writeGolden } from "./goldens";
import { ImageBuildError } from "./linux-oci";
import { LINUX_IMAGE_PINS } from "./pins";
import { PROVISIONED_MARKER, renderProvision, tartGuestLayout } from "./tart-guest";

export type GoldenBuild = {
  base: string;
  binary?: string;
  blocks?: readonly string[];
  dns: readonly string[];
  guestOs: GuestOs;
  home: string;
  hostVersion?: string;
  limits?: Partial<GoldenLimits>;
  now?: () => Date;
  secretBearing: boolean;
  store: string;
};

export type GoldenLimits = TartLimits & { bootMs: number; provisionMs: number; pullMs: number };

export const DEFAULT_GOLDEN_LIMITS: GoldenLimits = {
  ...DEFAULT_TART_LIMITS,
  bootMs: 10 * 60_000,
  provisionMs: 60 * 60_000,
  pullMs: 2 * 60 * 60_000,
};

const PINNED_BASE = /^[a-z0-9][a-z0-9.-]*(?::\d+)?\/[a-z0-9._/-]+(?::[A-Za-z0-9._-]+)?@sha256:[0-9a-f]{64}$/;
const LOG_TAIL_CHARS = 2000;
const STOP_POLL_MS = 250;

export function isPinnedBase(reference: string): boolean {
  return PINNED_BASE.test(reference);
}

export function provisionArgs(name: string): string[] {
  return ["exec", "-i", name, "sudo", "-n", "/bin/sh", "-s"];
}

export function provisionScript(build: Pick<GoldenBuild, "dns" | "guestOs" | "secretBearing">): string {
  return renderProvision({ dns: build.dns, layout: tartGuestLayout(build.guestOs, build.secretBearing) });
}

export async function buildTartGolden(build: GoldenBuild): Promise<GoldenRecord> {
  if (!isPinnedBase(build.base)) {
    throw new ImageBuildError(
      "clone",
      build.base,
      "the base image must be a registry reference pinned by its sha256 digest",
    );
  }
  const limits = { ...DEFAULT_GOLDEN_LIMITS, ...build.limits };
  const tool = tartTool(build.binary ?? TART_TOOL, limits, tartEnvironment(build.store));
  const name = goldenName(build.guestOs, variantFor(build.secretBearing));
  const scratch = mkdtempSync(join(tmpdir(), "hydra-golden-"));
  const logPath = join(scratch, "run.log");
  let pid: number | undefined;
  const fail = (operation: string, detail: string) => new ImageBuildError(operation, name, detail);
  const call = async (operation: string, args: readonly string[], timeoutMs: number, input?: string) => {
    const output = await tool.run(operation, name, args, { check: false, echo: input !== undefined, input, timeoutMs });
    if (output.exitCode !== 0)
      throw fail(operation, `tart exited with code ${output.exitCode}\n${output.stderr.trim()}`);
    return output;
  };

  try {
    await call("clone", cloneArgs(build.base, name), limits.pullMs);
    pid = tool.launch(name, runArgs({ blocks: build.blocks ?? softnetBlockList(), name, rosetta: false }), logPath);
    await waitForAgent(tool, name, pid, limits, logPath);
    if (build.guestOs === "macos") await checkGuestVersion(tool, name, build.hostVersion);
    const provisioned = await call("provision", provisionArgs(name), limits.provisionMs, provisionScript(build));
    if (!provisioned.stdout.includes(PROVISIONED_MARKER)) throw fail("provision", "the script did not finish");
    await tool.run("stop", name, stopArgs(name), { check: false, timeoutMs: limits.stopMs });
    await stoppedWithin(pid, name, limits.stopMs);
    pid = undefined;
    const record: GoldenRecord = {
      base: build.base,
      builtAt: (build.now?.() ?? new Date()).toISOString(),
      guestOs: build.guestOs,
      name,
      runner: LINUX_IMAGE_PINS.runner.version,
      sha256: await hashGolden(build.store, name),
      status: "candidate",
      variant: variantFor(build.secretBearing),
    };
    writeGolden(build.home, record);
    return record;
  } catch (error) {
    if (pid !== undefined && (await runsVm(pid, name))) {
      await tool.run("stop", name, stopArgs(name), { check: false, timeoutMs: limits.stopMs }).catch(() => undefined);
      await stoppedWithin(pid, name, limits.stopMs).catch(() => undefined);
    }
    await tool.run("delete", name, deleteArgs(name), { check: false }).catch(() => undefined);
    if (error instanceof ImageBuildError) throw error;
    throw fail("build", error instanceof Error ? error.message : String(error));
  } finally {
    rmSync(scratch, { force: true, recursive: true });
  }
}

async function waitForAgent(
  tool: ReturnType<typeof tartTool>,
  name: string,
  pid: number,
  limits: GoldenLimits,
  logPath: string,
): Promise<void> {
  const deadline = Date.now() + limits.bootMs;
  for (;;) {
    const answer = await tool.run("reach the guest agent of", name, ["exec", name, "true"], { check: false });
    if (answer.exitCode === 0) return;
    if (!(await runsVm(pid, name))) {
      throw new ImageBuildError("boot", name, `the VM stopped before its guest agent answered\n${tail(logPath)}`);
    }
    if (Date.now() >= deadline) throw new ImageBuildError("boot", name, "the guest agent did not answer in time");
    await Bun.sleep(limits.pollMs);
  }
}

async function checkGuestVersion(tool: ReturnType<typeof tartTool>, name: string, host: string | undefined) {
  const output = await tool.run("read the macOS version of", name, ["exec", name, "sw_vers", "-productVersion"]);
  const guest = output.stdout.trim();
  const [guestMajor, hostMajor] = [majorVersion(guest), majorVersion(host)];
  if (guestMajor === undefined || hostMajor === undefined || guestMajor > hostMajor) {
    throw new ImageBuildError(
      "check",
      name,
      `the guest runs macOS ${guest || "(unknown)"}, which must not be newer than the host's ${host ?? "(unknown)"}`,
    );
  }
}

async function stoppedWithin(pid: number, name: string, limitMs: number): Promise<void> {
  const deadline = Date.now() + limitMs;
  while (await runsVm(pid, name)) {
    if (Date.now() >= deadline) {
      process.kill(pid, "SIGKILL");
      return;
    }
    await Bun.sleep(STOP_POLL_MS);
  }
}

function tail(path: string): string {
  try {
    const text = readFileSync(path, "utf8").trim();
    return text.slice(Math.max(0, text.length - LOG_TAIL_CHARS));
  } catch {
    return "";
  }
}
