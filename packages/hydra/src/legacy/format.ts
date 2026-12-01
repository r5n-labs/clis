import { color } from "@r5n/cli-core";
import type { ProcessState } from "../providers/processes";
import type { LegacyRunner } from "./inventory";
import type { RunnerLayout } from "./layout";

export function processText(state: ProcessState): string {
  const job = "worker" in state && state.worker ? ", running a job" : "";
  switch (state.kind) {
    case "stopped":
      return "stopped";
    case "running":
      return `running, pid ${state.pid}${job}`;
    case "stale":
      return `stale .pid: pid ${state.pid} runs no runner from its directory`;
    case "unproven":
      return `running outside Hydra's record, pid ${state.pids.join(", ")}${job}`;
  }
}

export function processHint(state: ProcessState): string {
  switch (state.kind) {
    case "stale":
      return `delete its .pid file once you have checked that pid ${state.pid} is not this runner`;
    case "unproven":
      return "Hydra signals only a process group it can prove, so stop those processes by hand";
    case "running":
    case "stopped":
      return "run hydra legacy stop first";
  }
}

export function layoutText(runner: LegacyRunner): string {
  const updates = runner.registration && !runner.registration.disableUpdate ? ", updates itself" : "";
  return `${layoutBase(runner.layout)}${updates}`;
}

export function githubText(runner: LegacyRunner, drained: boolean): string {
  if (!runner.scope) return "no GitHub profile";
  if (!runner.github) return runner.registration?.agentId === undefined ? "no runner id" : "not on GitHub";
  const { busy, id, status } = runner.github;
  return `${status}, ${busy ? "busy" : "idle"} · id ${id}${drained ? " · drained" : ""}`;
}

export function inventoryLine(runner: LegacyRunner, drained: boolean): string {
  const line = `  ${runner.name}  ${[processText(runner.process), githubText(runner, drained), layoutText(runner)].join(" · ")}`;
  return runner.refusal ? `${line} · ${color.dim(`left alone: ${runner.refusal}`)}` : line;
}

export function leaveLine(runner: LegacyRunner, reason: string): string {
  return `  ${color.dim("leave")} ${runner.name} · ${reason}`;
}

export function actionLine(verb: string, runner: LegacyRunner, detail = ""): string {
  return `  ${verb} ${runner.name}${detail ? ` · ${detail}` : ""}`;
}

function layoutBase(layout: RunnerLayout): string {
  switch (layout.kind) {
    case "shared":
      return `shared ${layout.version}`;
    case "self-updated":
      return `self-updated ${layout.version}`;
    case "copied":
      return "own copy of the runner";
    case "missing":
      return "no runner binaries";
    case "unknown":
      return "unrecognised externals link";
  }
}
