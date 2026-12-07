import { absolutePathEnvironment, type PathEnvironment, whichAbsolute } from "../absolute-path";
import { minimalEnvironment } from "../agent-process";
import { DETACHED_GIT_ENVIRONMENT } from "../git-environment";
import { onInterrupt } from "../interrupts";
import { signalGroup } from "../process-group";
import { AGENT_PRESETS, type AgentPreset } from "./presets";

export type DetectedBinary = { binary: string; path: string | null; version: string | null };
export type DetectedAgent = {
  preset: string;
  label: string;
  binary: string;
  path: string | null;
  version: string | null;
};

const VERSION_FLAG = "--version";
const VERSION_TIMEOUT_MS = 5000;
const MAX_VERSION_LENGTH = 200;

export async function detectAgents(): Promise<DetectedAgent[]> {
  return Promise.all(AGENT_PRESETS.map(detectAgent));
}

async function detectAgent(preset: AgentPreset): Promise<DetectedAgent> {
  const found = await detectBinary([preset.binary]);
  return { ...found, label: preset.label, preset: preset.name };
}

export async function detectBinary(
  binaries: readonly string[],
  environment?: PathEnvironment,
): Promise<DetectedBinary> {
  for (const binary of binaries) {
    const path = environment === undefined ? Bun.which(binary) : whichAbsolute(binary, environment);
    if (path !== null) return { binary, path, version: await versionOf(path, environment) };
  }
  return { binary: binaries[0] ?? "", path: null, version: null };
}

async function versionOf(path: string, environment?: PathEnvironment): Promise<string | null> {
  let child: Bun.Subprocess<"ignore", "pipe", "ignore">;
  try {
    child = Bun.spawn([path, VERSION_FLAG], {
      detached: true,
      env: {
        ...minimalEnvironment([]),
        ...(environment === undefined ? {} : absolutePathEnvironment(environment)),
        ...DETACHED_GIT_ENVIRONMENT,
      },
      stderr: "ignore",
      stdin: "ignore",
      stdout: "pipe",
    });
  } catch {
    return null;
  }
  const stop = (): void => signalGroup(child.pid, "SIGKILL");
  const release = onInterrupt(stop);
  const timer = setTimeout(stop, VERSION_TIMEOUT_MS);
  const [output, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  clearTimeout(timer);
  stop();
  release();
  const line = output
    .split("\n")
    .map((text) => text.trim())
    .find((text) => text.length > 0);
  return exitCode === 0 && line !== undefined ? line.slice(0, MAX_VERSION_LENGTH) : null;
}
