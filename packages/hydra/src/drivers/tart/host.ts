import { existsSync, lstatSync, statSync } from "node:fs";
import { delimiter, join } from "node:path";
import { errorMessage } from "@r5n/cli-core";
import type { HostFinding } from "../types";
import { versionArgs } from "./commands";
import { TartError, type TartTool } from "./tool";

export const TART_VERSION = "2.42.0";
export const SOFTNET_VERSION = "0.26.0";
export const SOFTNET_TOOL = "softnet";

const SETUID = 0o4000;
const WRITABLE_BY_OTHERS = 0o022;
const RUNNABLE_BY_OTHERS = 0o001;
const ROOT_UID = 0;
const VERSION_PATTERN = /\d+\.\d+\.\d+/;

export async function tartVersionFindings(tool: TartTool): Promise<{ answered: boolean; findings: HostFinding[] }> {
  try {
    const output = await tool.run("read the version of", tool.binary, versionArgs());
    const version = output.stdout.match(VERSION_PATTERN)?.[0];
    if (version === TART_VERSION) return { answered: true, findings: [] };
    return {
      answered: true,
      findings: [
        {
          code: "tool-version",
          detail: `${tool.binary} is version ${version ?? "(unknown)"}; Hydra is pinned to ${TART_VERSION}`,
          fix: `Install Tart ${TART_VERSION} from its release archive into a root-owned directory`,
          level: "error",
        },
      ],
    };
  } catch (error) {
    const detail = errorMessage(error);
    const reason = error instanceof TartError ? error.reason : "failed";
    const fix =
      reason === "missing"
        ? `Install Tart ${TART_VERSION} from its release archive into a root-owned directory on PATH`
        : "Run tart --version and fix what it reports";
    return {
      answered: false,
      findings: [{ code: reason === "missing" ? "tool-missing" : "tool-failed", detail, fix, level: "error" }],
    };
  }
}

export function softnetFindings(path: string | undefined): HostFinding[] {
  const found = (path ?? "")
    .split(delimiter)
    .filter(Boolean)
    .map((directory) => join(directory, SOFTNET_TOOL))
    .find((candidate) => existsSync(candidate));
  if (!found) {
    return [
      {
        code: "softnet-missing",
        detail: `${SOFTNET_TOOL} is not on PATH, so Tart cannot isolate its guests' network`,
        fix: `Install softnet ${SOFTNET_VERSION} beside Tart, owned by root with mode 4750 and the fleet's group`,
        level: "error",
      },
    ];
  }
  const stats = statSync(found);
  const findings: HostFinding[] = [];
  if (stats.uid !== ROOT_UID || (stats.mode & SETUID) === 0) {
    findings.push({
      code: "softnet-setuid",
      detail: `${found} is not setuid root, so softnet cannot filter guest traffic without sudo`,
      fix: `Run chown root ${found} and chmod 4750 ${found} as root`,
      level: "error",
    });
  }
  if ((stats.mode & WRITABLE_BY_OTHERS) !== 0) {
    findings.push({
      code: "softnet-writable",
      detail: `${found} is writable by its group or by others`,
      fix: `Run chmod 4750 ${found} as root`,
      level: "error",
    });
  }
  if ((stats.mode & RUNNABLE_BY_OTHERS) !== 0) {
    findings.push({
      code: "softnet-open",
      detail: `Any user can run the setuid ${found}`,
      fix: `Give it the fleet's group and run chmod 4750 ${found} as root`,
      level: "warning",
    });
  }
  return findings;
}

export function storeFindings(store: string): HostFinding[] {
  if (!existsSync(store)) return [];
  const stats = lstatSync(store);
  const problems = [
    stats.isDirectory() ? "" : "is not a directory",
    stats.uid === process.getuid?.() ? "" : "belongs to another user",
    (stats.mode & WRITABLE_BY_OTHERS) === 0 ? "" : "is writable by its group or by others",
  ].filter(Boolean);
  if (problems.length === 0) return [];
  return [
    {
      code: "store",
      detail: `The Tart store ${store} ${problems.join(" and ")}`,
      fix: `Give the store to the fleet's user with mode 0700, or point TART_HOME at one it owns`,
      level: "error",
    },
  ];
}
