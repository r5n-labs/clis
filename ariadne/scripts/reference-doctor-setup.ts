import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { requireInside } from "./own-home";
import type { Act } from "./reference-guard";
import { ownEnvironment } from "./reference-import";
import { inputFile, loadSource, type Query } from "./reference-kit";

type Check = { name: string; status: string; detail: string; hint: string | null };
type Asked = {
  env?: Record<string, string>;
  file?: string;
  most?: number;
  now?: string;
  running?: string;
  several?: boolean;
  text?: string;
};
type Known = Record<string, (asked: Asked) => unknown>;

const PROJECT = "files/project";
const TIMES = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g;
const PARSER_WORDS = /(?<=permission for agents: JSON Parse error: )(?:[^"\\]|\\.)*/g;
const NAMES_START = ": ";
const NAMES_JOINT = "; ";
const COMMANDS_JOINT = " && ";

const dashed = (path: string): string => path.replaceAll(/[^A-Za-z0-9]/g, "-");

const inOrder = (check: Check): unknown => {
  const at = check.detail.indexOf(NAMES_START) + NAMES_START.length;
  return {
    ...check,
    detail: [check.detail.slice(0, at), ...check.detail.slice(at).split(NAMES_JOINT).sort()],
    hint: check.hint?.split(COMMANDS_JOINT).sort() ?? null,
  };
};

async function setupChecks(root: string): Promise<Known> {
  const project = join(root, PROJECT);
  const { checkAgentApprovals } = await loadSource("services/doctor/agent-approvals.ts");
  const { checkAgentBinaries } = await loadSource("services/doctor/agent-binaries.ts");
  const configuration = await loadSource("services/doctor/configuration.ts");
  const { checkExecutable } = await loadSource("services/doctor/executable.ts");
  const { coverageChecks, targetChecks } = await loadSource("services/doctor/integrations.ts");
  const { checkLeftovers } = await loadSource("services/doctor/leftovers.ts");
  const { legacyChecks } = await loadSource("services/doctor/legacy.ts");
  const memory = await loadSource("services/doctor/memory-import.ts");
  const { detectInstallState } = await loadSource("services/install/state.ts");
  const { readConfig } = await loadSource("services/store.ts");
  const trust = await loadSource("services/trust/status.ts");
  return {
    agents: () => checkAgentBinaries(readConfig(project)),
    approvals: () => checkAgentApprovals(),
    configuration: () => {
      const { check, config, skipReason } = configuration.checkConfiguration(project);
      return { check, skipReason, trust: config === null ? null : configuration.checkTrust(project, config) };
    },
    executable: ({ running }) => checkExecutable(running),
    integrations: async () => {
      const state = await detectInstallState(project);
      return {
        coverage: coverageChecks(state),
        legacy: legacyChecks(state.legacy),
        targets: targetChecks(state.targets),
      };
    },
    leftovers: async ({ now = "", several }) => {
      const check = await checkLeftovers(project, Date.parse(now));
      return several === true ? inOrder(check) : check;
    },
    localKnowledge: ({ most }) => memory.checkLocalKnowledge(join(project, ".git/ari/local"), most),
    memoryImport: () => memory.checkMemoryImport(project, process.env),
    remember: ({ env = {}, file = "", text = "" }) => {
      const claude = env.CLAUDE_CONFIG_DIR ?? join(process.env.HOME ?? "", ".claude");
      const path = join(claude, "projects", dashed(project), "memory", file);
      requireInside(root, path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    },
    trust: () => {
      const config = readConfig(project);
      trust.grantTrust(project, config, trust.trustStatus(project, config));
    },
  };
}

export async function doctorSetupActs(root: string): Promise<Record<string, Act>> {
  ownEnvironment();
  const known = await setupChecks(root);
  const { indexDirectoryPrefix } = await loadSource("services/temporary.ts");
  const named = (text: string): string =>
    text
      .replaceAll(TIMES, "<time>")
      .replaceAll(PARSER_WORDS, "<words>")
      .replaceAll(indexDirectoryPrefix(join(root, PROJECT)), "ari-index-<tag>-")
      .replaceAll(dashed(join(root, PROJECT)), "<project>");
  return {
    doctorSetup: async (name: string, asked: Asked = {}) => {
      const check = known[name];
      if (!check) throw new Error(`No check ${name}`);
      const given = Object.entries(asked.env ?? {}).map(([key, value]) => [key, value.replaceAll("<root>", root)]);
      const env = Object.fromEntries(given);
      const before = process.env;
      process.env = ownEnvironment(env);
      try {
        const seen = await check({ ...asked, env });
        return seen === undefined ? undefined : JSON.parse(named(JSON.stringify(seen)));
      } finally {
        process.env = before;
      }
    },
  };
}

export const doctorSetupQueries: Record<string, Query> = {
  "doctor-setups": async () => {
    const { coverageChecks, targetChecks } = await loadSource("services/doctor/integrations.ts");
    const { legacyChecks } = await loadSource("services/doctor/legacy.ts");
    return JSON.parse(inputFile(0))
      .map((state: { legacy: unknown; targets: unknown }) =>
        JSON.stringify([...targetChecks(state.targets), ...coverageChecks(state), ...legacyChecks(state.legacy)]),
      )
      .join("\n");
  },
};
