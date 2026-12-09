import { Exit } from "@r5n/cli-core";
import type { ServiceKind } from "./definition";

export type CommandResult = { exitCode: number; stderr: string; stdout: string };

export type RunCommand = (command: readonly string[]) => Promise<CommandResult>;

export type ServiceTarget = { kind: ServiceKind; label: string; path: string; uid: number };

export const runCommand: RunCommand = async (command) => {
  try {
    const child = Bun.spawn([...command], { stderr: "pipe", stdout: "pipe" });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { exitCode, stderr, stdout };
  } catch (cause) {
    throw new Exit(`Cannot run ${command[0]}`, `Check that ${command[0]} is installed and on PATH`, undefined, {
      cause,
      tag: "ServiceToolMissing",
    });
  }
};

export async function isLoaded(target: ServiceTarget, run: RunCommand = runCommand): Promise<boolean> {
  const result = await run(
    target.kind === "launchd"
      ? ["launchctl", "print", domainTarget(target)]
      : ["systemctl", "--user", "is-active", "--quiet", unitName(target)],
  );
  return result.exitCode === 0;
}

export async function loadService(target: ServiceTarget, run: RunCommand = runCommand): Promise<void> {
  if (target.kind === "launchd") {
    await run(["launchctl", "bootout", domainTarget(target)]);
    await must(run, ["launchctl", "bootstrap", `gui/${target.uid}`, target.path], "Cannot load the service");
    await must(run, ["launchctl", "enable", domainTarget(target)], "Cannot enable the service");
    return;
  }
  await must(run, ["systemctl", "--user", "daemon-reload"], "Cannot reload systemd");
  await must(run, ["systemctl", "--user", "enable", "--now", unitName(target)], "Cannot enable the service");
}

export async function unloadService(target: ServiceTarget, run: RunCommand = runCommand): Promise<void> {
  if (target.kind === "launchd") {
    if (await isLoaded(target, run))
      await must(run, ["launchctl", "bootout", domainTarget(target)], "Cannot unload the service");
    return;
  }
  await must(run, ["systemctl", "--user", "disable", "--now", unitName(target)], "Cannot disable the service");
}

export async function reloadAfterRemoval(target: ServiceTarget, run: RunCommand = runCommand): Promise<void> {
  if (target.kind !== "systemd") return;
  await must(run, ["systemctl", "--user", "daemon-reload"], `Removed ${target.path}, but cannot reload systemd`);
}

function domainTarget(target: ServiceTarget): string {
  return `gui/${target.uid}/${target.label}`;
}

function unitName(target: ServiceTarget): string {
  return `${target.label}.service`;
}

async function must(run: RunCommand, command: readonly string[], failure: string): Promise<void> {
  const result = await run(command);
  if (result.exitCode === 0) return;
  throw new Exit(
    `${failure}: ${command.join(" ")} exited ${result.exitCode}`,
    result.stderr.trim() || "No output",
    undefined,
    { tag: "ServiceCommandFailed" },
  );
}
