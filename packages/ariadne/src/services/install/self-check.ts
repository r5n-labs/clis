import { Exit } from "@r5n/cli-core";
import { AGENTS_FILE, BLOCK_BEGIN } from "../agents-md";
import { gitHooksInstalled } from "../hooks/git";
import { agentHooksInstalled } from "../hooks/install";
import { hookAdapter } from "../hooks/registry";
import { settingsText } from "../hooks/settings-file";
import { CONFIG_PATH, readConfig } from "../store";
import { globalInstallCommand } from "../update/installer";
import { installCommand } from "./commands";
import { INSTALLED_ACTIONS } from "./planner";
import { SIGNING_NAME, signingDescription, signingProblem } from "./signing";
import type { InstallCheck, TargetReport } from "./types";

const AGENT_KINDS: ReadonlySet<string> = new Set(["hooks", "git"]);
const GIT_HOOKS = ".git/hooks";

export async function selfCheck(root: string, rows: readonly TargetReport[]): Promise<InstallCheck[]> {
  const installed = rows.filter((row) => INSTALLED_ACTIONS.has(row.action) && row.kind !== "memory");
  const files = await Promise.all(uniqueFiles(installed).map((row) => checkInstalledFile(root, row)));
  if (!installed.some((row) => AGENT_KINDS.has(row.kind))) return files;
  return [checkAriOnPath(Bun.which("ari")), ...files];
}

export function checkAriOnPath(ari: string | null): InstallCheck {
  return ari === null
    ? failed("ari on PATH", "ari is not on PATH, so agents cannot start it", installHint())
    : passed("ari on PATH", ari);
}

function installHint(): string {
  return `Install ari globally (${globalInstallCommand()}), then run 'ari install' again`;
}

function uniqueFiles(rows: readonly TargetReport[]): TargetReport[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key =
      row.kind === "git" ? "git" : row.kind === "routing" ? "config:.ari/config.json" : `${row.kind}:${row.file}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function checkInstalledFile(root: string, row: TargetReport): Promise<InstallCheck> {
  const name = checkName(row);
  const file = row.kind === "routing" ? CONFIG_PATH : row.kind === "git" ? GIT_HOOKS : (row.file ?? "");
  try {
    const found = await contains(root, row);
    return found === null ? passed(name, describe(row, file)) : failed(name, `${file}: ${found}`, repairHint(row));
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const hint = error instanceof Exit && error.hint !== undefined ? error.hint : `Fix ${file}`;
    return failed(name, error.message, hint);
  }
}

function repairHint(row: TargetReport): string {
  const command = installCommand(row);
  return command === null ? "Run 'ari install' again to repair it" : `Run '${command}' to repair it`;
}

export function checkName(row: Pick<TargetReport, "agent" | "kind" | "file">): string {
  switch (row.kind) {
    case "hooks":
      return `${row.agent} hooks`;
    case "memory":
      return `${row.agent} auto memory`;
    case "git":
      return "git hooks";
    case "config":
      return row.file === AGENTS_FILE ? "AGENTS.md block" : "configuration";
    case "routing":
      return "configuration";
    case "signing":
      return SIGNING_NAME;
  }
}

async function contains(root: string, row: TargetReport): Promise<string | null> {
  const agent = row.agent ?? "";
  switch (row.kind) {
    case "hooks":
      return agentHooksInstalled(root, hookAdapter(agent)) ? null : "has no ari hook entries";
    case "memory":
      return null;
    case "git":
      return (await gitHooksInstalled(root)) ? null : "pre-commit and pre-push do not both run ari";
    case "config":
      if (row.file === AGENTS_FILE)
        return (settingsText(root, AGENTS_FILE) ?? "").includes(BLOCK_BEGIN) ? null : "has no AGENTS.md block";
      readConfig(root);
      return null;
    case "routing":
      readConfig(root);
      return null;
    case "signing":
      return signingProblem(root, row);
  }
}

function describe(row: TargetReport, file: string): string {
  switch (row.kind) {
    case "hooks":
    case "memory":
      return file;
    case "git":
      return "pre-commit and pre-push run ari";
    case "config":
    case "routing":
      return row.file === AGENTS_FILE ? "the AGENTS.md block is in place" : `${CONFIG_PATH} is valid`;
    case "signing":
      return signingDescription(row);
  }
}

function passed(name: string, detail: string): InstallCheck {
  return { detail, hint: null, name, ok: true };
}

function failed(name: string, detail: string, hint: string): InstallCheck {
  return { detail, hint, name, ok: false };
}
